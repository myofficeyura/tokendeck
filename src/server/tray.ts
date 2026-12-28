import { spawn } from 'node:child_process';

interface TrayHandle {
  message: string;
  /** Call before this process ends: a tray that is killed leaves its dead icon behind */
  close: () => Promise<void>;
}

export function launchSystemTray(port: number, onQuit: () => void): TrayHandle {
  if (process.platform !== 'win32') {
    return {
      message: 'Native system tray is Windows-only right now; use the live browser tab % on macOS/Linux.',
      close: async () => {},
    };
  }

  const url = `http://localhost:${port}`;
  const apiUrl = `http://127.0.0.1:${port}/api/dashboard`;

  const psScript = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$bmp = New-Object System.Drawing.Bitmap(16, 16)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::FromArgb(9, 9, 11))
$brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(52, 211, 153))
$g.FillRectangle($brush, 3, 3, 10, 10)
$g.Dispose()
$icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $icon
$notify.Text = 'tokendeck'
$notify.Visible = $true

function Close-Tray {
  $notify.Visible = $false
  $notify.Dispose()
  [System.Windows.Forms.Application]::Exit()
}

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$openItem = $menu.Items.Add('Open tokendeck')
$openItem.Add_Click({ Start-Process '${url}' })
$quitItem = $menu.Items.Add('Quit tokendeck')
$quitItem.Add_Click({ Close-Tray })
$notify.ContextMenuStrip = $menu
$notify.Add_Click({
  param($s, $e)
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    Start-Process '${url}'
  }
})

function Update-Tip {
  try {
    $res = Invoke-RestMethod -Uri '${apiUrl}' -TimeoutSec 2
    $parts = @()
    foreach ($p in $res.providers) {
      if ($p.subQuotas) {
        $minLeft = ($p.subQuotas | Where-Object { $null -ne $_.usedPercent } | ForEach-Object { 100 - $_.usedPercent } | Measure-Object -Minimum).Minimum
        if ($null -ne $minLeft) { $parts += ("AG " + [int]$minLeft + "%") }
      } elseif ($null -ne $p.fiveHour.usedPercent) {
        $short = if ($p.id -eq 'anthropic') { 'CC' } else { 'CX' }
        $left = [Math]::Max(0, 100 - [int]$p.fiveHour.usedPercent)
        $parts += ($short + " " + $left + "%")
      }
    }
    $text = if ($parts.Count -gt 0) { "tokendeck: " + ($parts -join " | ") } else { "tokendeck" }
    if ($text.Length -gt 63) { $text = $text.Substring(0, 63) }
    $notify.Text = $text
  } catch {}
}

Update-Tip
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 30000
$timer.Add_Tick({ Update-Tip })
$timer.Start()

# The server closes this pipe to say that the icon has to go
$pipe = [Console]::OpenStandardInput().ReadAsync((New-Object byte[] 1), 0, 1)
$watch = New-Object System.Windows.Forms.Timer
$watch.Interval = 250
$watch.Add_Tick({ if ($pipe.IsCompleted) { Close-Tray } })
$watch.Start()

[System.Windows.Forms.Application]::Run()
`;

  const child = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-WindowStyle',
      'Hidden',
      '-Sta',
      '-EncodedCommand',
      Buffer.from(psScript, 'utf16le').toString('base64'),
    ],
    { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true },
  );
  child.on('error', (err) => console.error(`  Tray failed to start: ${err.message}`));
  // Any other code means the icon crashed, which is no reason to stop the server
  child.on('exit', (code) => {
    if (code === 0) onQuit();
  });

  child.stdin.on('error', () => {});

  return {
    message: 'System tray icon active (hover for live % left, click to open).',
    close: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.removeAllListeners('exit').on('exit', () => resolve());
        setTimeout(resolve, 3000);
        child.stdin.end();
      }),
  };
}
