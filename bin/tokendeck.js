#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);

let port = 3847;
let openBrowser = true;
let demo = false;
let lan = false;
let usb = false;
let tray = false;
let checkUpdateOnly = false;
let installHookOnly = false;
let install = false;
let background = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--help' || arg === '-h') {
    console.log(`
tokendeck — 100% local-first live quota dashboard for Claude Code, Codex & Antigravity

Usage:
  tokendeck [options]

Options:
  --port <number>        Port to bind on 127.0.0.1 (default: 3847)
  --demo                 Launch directly in Demo Mode
  --lan                  Enable read-only Wi-Fi access for a second phone
  --usb                  Connect plugged-in Android phone over USB (adb reverse)
  --tray                 Launch native Windows system tray indicator
  --install              Windows: install to ~/.tokendeck/app with a desktop icon, replacing older copies
  --background           Keep running without a terminal window
  --check-update         Check GitHub for a newer version and exit
  --no-open              Do not open the browser automatically
  --install-claude-hook  Install the official Claude Code statusLine hook and exit
  -h, --help             Show this help message
`);
    process.exit(0);
  } else if (arg === '--port' && args[i + 1]) {
    const parsed = Number.parseInt(args[++i], 10);
    if (Number.isFinite(parsed) && parsed > 0 && parsed < 65536) {
      port = parsed;
    }
  } else if (arg.startsWith('--port=')) {
    const parsed = Number.parseInt(arg.slice('--port='.length), 10);
    if (Number.isFinite(parsed) && parsed > 0 && parsed < 65536) {
      port = parsed;
    }
  } else if (arg === '--no-open') {
    openBrowser = false;
  } else if (arg === '--demo') {
    demo = true;
  } else if (arg === '--lan') {
    lan = true;
  } else if (arg === '--usb') {
    usb = true;
  } else if (arg === '--tray') {
    tray = true;
  } else if (arg === '--check-update') {
    checkUpdateOnly = true;
  } else if (arg === '--install-claude-hook') {
    installHookOnly = true;
  } else if (arg === '--install') {
    install = true;
  } else if (arg === '--background') {
    background = true;
  }
}

if (!fs.existsSync(new URL('../dist/server/index.js', import.meta.url))) {
  console.error('tokendeck build not found. Run `npm run build` first.');
  process.exit(1);
}

if (installHookOnly) {
  const { installClaudeHook } = await import('../dist/server/claudeHook.js');
  try {
    const res = installClaudeHook();
    console.log(`\n  ${res.message}`);
    console.log(`  Script:   ${res.scriptPath}`);
    console.log(`  Settings: ${res.settingsPath}\n`);
    process.exit(0);
  } catch (err) {
    console.error(`\n  ${err instanceof Error ? err.message : err}\n`);
    process.exit(1);
  }
}

const { installLatest, replaceOldCopies, startInBackground } = await import('../dist/server/desktop.js');

if (install) {
  if (process.platform !== 'win32') {
    console.error('\n  --install is Windows-only right now.\n');
    process.exit(1);
  }
  try {
    console.log('\n  Downloading the newest tokendeck (1-2 minutes)...');
    await installLatest();
    replaceOldCopies();
    startInBackground(['--tray']);
    console.log('\n  Done. tokendeck is in the tray and on your desktop.\n');
    process.exit(0);
  } catch (err) {
    console.error(`\n  ${err instanceof Error ? err.message : err}\n`);
    process.exit(1);
  }
}

if (background) {
  startInBackground(args.filter((arg) => arg !== '--background'), fileURLToPath(import.meta.url));
  process.exit(0);
}

function launchBrowser(targetUrl) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', targetUrl]]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [targetUrl]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' })
    // Without a browser opener (servers, containers) the printed URL is enough
    .on('error', () => {})
    .unref();
}

const { startServer, checkForUpdates } = await import('../dist/server/index.js');

if (checkUpdateOnly) {
  const res = await checkForUpdates();
  if (res.updateAvailable) {
    console.log(`\n  Update available: v${res.currentVersion} -> v${res.latestVersion}`);
    console.log('  Open Settings > Data & Updates in tokendeck to download it.\n');
  } else if (res.error) {
    console.log(`\n  Could not check updates: ${res.error}\n`);
  } else {
    console.log(`\n  You are up to date (v${res.currentVersion}).\n`);
  }
  process.exit(0);
}

try {
  const { server, url, lanUrls, usbMessage } = await startServer({
    port,
    demo,
    serveClient: true,
    lan,
    usb,
    onUpdated: () =>
      stop(() => {
        startInBackground(openBrowser ? [...args, '--no-open'] : args);
        process.exit(0);
      }),
  });
  const finalUrl = demo ? `${url}/?demo=true` : url;
  console.log(`\n  tokendeck running at ${finalUrl}`);
  console.log(`  Claude Code · Codex · Antigravity — 100% local-only (127.0.0.1)`);
  if (lanUrls.length > 0) {
    console.log(`  Phone Wi-Fi (read-only): ${lanUrls[0]}`);
  }
  if (usbMessage) {
    console.log(`  Phone USB: ${usbMessage}`);
  }

  let closeTray = async () => {};
  const stop = (then) => {
    server.close(() => closeTray().then(then));
    server.closeAllConnections();
  };
  const shutdown = () => stop(() => process.exit(0));

  if (tray) {
    const { launchSystemTray } = await import('../dist/server/tray.js');
    const trayIcon = launchSystemTray(port, shutdown);
    console.log(`  Tray: ${trayIcon.message}`);
    closeTray = trayIcon.close;
  }
  console.log('');

  if (openBrowser) {
    launchBrowser(finalUrl);
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (err) {
  const url = `http://localhost:${port}`;
  const isRunning =
    err?.code === 'EADDRINUSE' &&
    (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(3000) })
      .then((res) => res.json())
      .then((health) => health.localOnly === true)
      .catch(() => false));
  if (isRunning) {
    console.log(`\n  tokendeck is already running at ${url}\n`);
    if (openBrowser) launchBrowser(url);
    process.exit(0);
  }
  console.error('Failed to start tokendeck:', err instanceof Error ? err.message : err);
  process.exit(1);
}
