#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);

let port = 3847;
let openBrowser = true;
let demo = false;
let lan = false;
let usb = false;
let installHookOnly = false;

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--help' || arg === '-h') {
    console.log(`
tokendeck — 100% local-first live quota dashboard for Claude Code, Antigravity & Codex

Usage:
  tokendeck [options]

Options:
  --port <number>        Port to bind on 127.0.0.1 (default: 3847)
  --demo                 Launch directly in Demo Mode
  --lan                  Enable read-only Wi-Fi access for a second phone
  --usb                  Connect plugged-in Android phone via USB (adb reverse)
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
  } else if (arg === '--install-claude-hook') {
    installHookOnly = true;
  }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverEntry = path.resolve(__dirname, '..', 'dist', 'server', 'index.js');
const hookEntry = path.resolve(__dirname, '..', 'dist', 'server', 'claudeHook.js');

if (!fs.existsSync(serverEntry)) {
  console.error('tokendeck build not found. Run `npm run build` first.');
  process.exit(1);
}

if (installHookOnly) {
  const { installClaudeHook } = await import(new URL(`file://${hookEntry.replace(/\\/g, '/')}`).href);
  const res = installClaudeHook();
  console.log(`\n  ${res.message}`);
  console.log(`  Script:   ${res.scriptPath}`);
  console.log(`  Settings: ${res.settingsPath}\n`);
  process.exit(0);
}

function launchBrowser(targetUrl) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', targetUrl], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [targetUrl], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    } else {
      spawn('xdg-open', [targetUrl], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    }
  } catch {
    // Non-fatal in headless environments
  }
}

const { startServer } = await import(new URL(`file://${serverEntry.replace(/\\/g, '/')}`).href);

try {
  const { server, url, lanUrls, usbMessage } = await startServer({
    port,
    demo,
    serveClient: true,
    lan,
    usb,
  });
  const finalUrl = demo ? `${url}/?demo=true` : url;
  console.log(`\n  tokendeck running at ${finalUrl}`);
  console.log(`  Claude Code · Antigravity · Codex — 100% local-only (127.0.0.1)`);
  if (lanUrls.length > 0) {
    console.log(`  Phone Wi-Fi (read-only): ${lanUrls[0]}`);
  }
  if (usbMessage) {
    console.log(`  Phone USB: ${usbMessage}`);
  }
  console.log('');

  if (openBrowser) {
    launchBrowser(finalUrl);
  }

  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (err) {
  console.error('Failed to start tokendeck:', err instanceof Error ? err.message : err);
  process.exit(1);
}
