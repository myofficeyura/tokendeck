import { exec, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR } from './store.js';

const execAsync = promisify(exec);

/** The one installed copy: updates replace it in place, so the shortcuts to it stay valid. */
const APP_DIR = path.join(DATA_DIR, 'app');
const PACKAGE_DIR = path.join(APP_DIR, 'node_modules', 'tokendeck');
const APP_BIN = path.join(PACKAGE_DIR, 'bin', 'tokendeck.js');

let installing: Promise<void> | null = null;

/** Puts the newest version from GitHub into APP_DIR. Two at once would break the folder, so they share one run. */
export function installLatest(): Promise<void> {
  installing ??= runInstall().finally(() => {
    installing = null;
  });
  return installing;
}

async function runInstall(): Promise<void> {
  // Without a package.json here npm would install into the nearest parent folder that has one
  const manifest = path.join(APP_DIR, 'package.json');
  fs.mkdirSync(APP_DIR, { recursive: true });
  if (!fs.existsSync(manifest)) fs.writeFileSync(manifest, '{"private":true}');

  try {
    // npm 12 refuses packages from GitHub without the flag; older versions ignore it
    await execAsync('npm install --allow-git=all --no-audit --no-fund github:myofficeyura/tokendeck', {
      cwd: APP_DIR,
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (err) {
    const { stderr = '', message } = err as Error & { stderr?: string };
    const reason = stderr.split('\n').filter((line) => /^npm (error|ERR!)/.test(line)).slice(0, 3).join(' ');
    throw new Error(`Download failed: ${reason || message}`);
  }
  if (!fs.existsSync(path.join(PACKAGE_DIR, 'dist', 'server', 'index.js'))) {
    throw new Error('Download failed: npm did not build tokendeck. Is ignore-scripts on in your npm settings?');
  }
}

/** Starts a copy that outlives this process and has no window; its messages go to ~/.tokendeck/tokendeck.log. */
export function startInBackground(args: string[], script = APP_BIN): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const log = fs.openSync(path.join(DATA_DIR, 'tokendeck.log'), 'a');
  spawn(process.execPath, [script, ...args], {
    cwd: DATA_DIR,
    detached: true,
    stdio: ['ignore', log, log],
    windowsHide: true,
  }).unref();
}

const REPLACE_OLD_SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
trap { [Console]::Error.WriteLine("  $_"); exit 1 }

# This installer and the terminal it runs in must survive
$all = Get-CimInstance Win32_Process
$keep = @()
$id = $PID
while ($id -and $keep -notcontains $id) {
  $keep += $id
  $id = ($all | Where-Object ProcessId -eq $id).ParentProcessId
}

$onPort = @()
try {
  if ((Invoke-RestMethod 'http://127.0.0.1:3847/api/health' -TimeoutSec 5).localOnly) {
    $onPort = @((Get-NetTCPConnection -LocalPort 3847 -State Listen).OwningProcess)
  }
} catch {}

$old = @($all | Where-Object {
  if ($keep -contains $_.ProcessId) { return $false }
  if ($onPort -contains $_.ProcessId) { return $true }
  if ($_.Name -notmatch '^(node|powershell|pwsh|wscript|cmd|pythonw?)\\.exe$') { return $false }
  $command = [string]$_.CommandLine
  # The tray icon is an encoded PowerShell command
  if ($command -match '-EncodedCommand\\s+(\\S+)') {
    try { $command = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($Matches[1])) } catch {}
    return $command -match 'NotifyIcon' -and $command -match 'tokendeck'
  }
  $command -match 'tokendeck(\\.js|[^\\s"]*\\.(ps1|vbs|cmd|bat|pyw?))'
})
if ($old) {
  # A tray icon ends together with its server, so some may be gone already
  foreach ($process in $old) { try { Stop-Process -Id $process.ProcessId -Force } catch {} }
  Wait-Process -Id $old.ProcessId -Timeout 10 -ErrorAction SilentlyContinue
  # Windows still lists an ended process while the program that started it holds on to it
  if (Get-Process -Id $old.ProcessId -ErrorAction SilentlyContinue | Where-Object { -not $_.HasExited }) {
    throw 'An older tokendeck does not stop. End its node.exe in Task Manager, then run this again.'
  }
  '  Stopped the older tokendeck'
}

Add-Type -AssemblyName Microsoft.VisualBasic
$shell = New-Object -ComObject WScript.Shell
# The desktop always gets an icon; the other places only when an old one was there
$places = @('Desktop')

foreach ($place in 'Desktop', 'Startup', 'Programs') {
  $files = Get-ChildItem ([Environment]::GetFolderPath($place)) -File |
    Where-Object { $_.Extension -in '.lnk', '.url', '.bat', '.cmd', '.vbs', '.ps1' }
  foreach ($file in $files) {
    $text = $file.BaseName -replace ' ', ''
    if ($file.Extension -eq '.lnk') {
      $link = $shell.CreateShortcut($file.FullName)
      $text += " $($link.TargetPath) $($link.Arguments) $($link.WorkingDirectory)"
    } elseif ($place -eq 'Startup') {
      $text += Get-Content $file.FullName -Raw
    }
    if ($text -notmatch 'tokendeck') { continue }
    [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($file.FullName, 'OnlyErrorDialogs', 'SendToRecycleBin')
    "  Moved to the Recycle Bin: $($file.FullName)"
    $places += $place
  }
}

$run = Get-Item 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -ErrorAction SilentlyContinue
foreach ($name in @(if ($run) { $run.GetValueNames() })) {
  if ("$name $($run.GetValue($name))" -notmatch 'tokendeck') { continue }
  Remove-ItemProperty $run.PSPath $name
  "  Removed autostart entry: $name"
  $places += 'Startup'
}
foreach ($task in Get-ScheduledTask) {
  $actions = $task.Actions | ForEach-Object { "$($_.Execute) $($_.Arguments) $($_.WorkingDirectory)" }
  if ("$($task.TaskName) $actions" -notmatch 'tokendeck') { continue }
  $task | Unregister-ScheduledTask -Confirm:$false
  "  Removed scheduled task: $($task.TaskName)"
  $places += 'Startup'
}

foreach ($place in $places | Select-Object -Unique) {
  $link = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath($place)) 'tokendeck.lnk'))
  $link.TargetPath = $env:TOKENDECK_NODE
  $link.Arguments = '"' + $env:TOKENDECK_BIN + '" --tray --background'
  if ($place -eq 'Startup') { $link.Arguments += ' --no-open' }
  $link.WorkingDirectory = $env:TOKENDECK_HOME
  $link.IconLocation = $env:TOKENDECK_ICON
  $link.WindowStyle = 7
  $link.Save()
  "  Added $($link.FullName)"
}
`;

/** Windows only: stops every running tokendeck and points the desktop icon and autostart at the installed copy. */
export function replaceOldCopies(): void {
  const script = Buffer.from(REPLACE_OLD_SCRIPT, 'utf16le').toString('base64');
  const { status } = spawnSync('powershell.exe', ['-NoProfile', '-EncodedCommand', script], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: {
      ...process.env,
      TOKENDECK_NODE: process.execPath,
      TOKENDECK_BIN: APP_BIN,
      TOKENDECK_HOME: DATA_DIR,
      TOKENDECK_ICON: path.join(PACKAGE_DIR, 'dist', 'client', 'icon.ico'),
    },
  });
  if (status !== 0) throw new Error('The new version is downloaded, but could not replace the old one (reason above).');
}
