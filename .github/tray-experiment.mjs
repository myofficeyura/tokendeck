// Runs the same small tray script in different ways and reports how each one ends
import { spawn } from 'node:child_process';
const ps = (body) => Buffer.from(`Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = [System.Drawing.SystemIcons]::Application
$notify.Visible = $true
function Close-Tray { $notify.Visible = $false; $notify.Dispose(); [System.Windows.Forms.Application]::Exit() }
${body}
[System.Windows.Forms.Application]::Run()`, 'utf16le').toString('base64');
const stdinWatch = `$buffer = New-Object byte[] 1
$closed = [Console]::OpenStandardInput().ReadAsync($buffer, 0, 1)
$watch = New-Object System.Windows.Forms.Timer
$watch.Interval = 200
$watch.Add_Tick({ if ($closed.IsCompleted) { Close-Tray } })
$watch.Start()`;
const hidden = ['-NoProfile', '-WindowStyle', 'Hidden', '-Sta'];
const cases = {
  'as before (attached)': [hidden, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }, ''],
  'detached': [hidden, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: true }, ''],
  'detached, no -WindowStyle': [['-NoProfile', '-Sta'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: true }, ''],
  'stdin pipe': [hidden, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }, stdinWatch],
  'stdin pipe, -InputFormat None': [[...hidden, '-InputFormat', 'None'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }, stdinWatch],
};
await Promise.all(Object.entries(cases).map(async ([name, [args, options, body]]) => {
  const start = Date.now();
  const child = spawn('powershell.exe', [...args, '-EncodedCommand', ps(body)], options);
  let out = ''; child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  const ended = new Promise((r) => child.on('exit', (code) => r(`exit ${code} after ${((Date.now() - start) / 1000).toFixed(1)}s`)));
  const early = await Promise.race([ended, new Promise((r) => setTimeout(r, 15000, 'alive at 15s'))]);
  let late = '';
  if (early.startsWith('alive')) {
    const t = Date.now(); child.stdin?.end();
    late = child.stdin ? await Promise.race([ended.then(() => `closed itself ${Date.now() - t}ms after stdin ended, code ${child.exitCode}`), new Promise((r) => setTimeout(r, 5000, 'did NOT react to stdin'))]) : '';
    child.kill();
  }
  console.log(`${name}: ${early}; ${late} ${out.slice(0, 200)}`);
}));
