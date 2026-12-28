import { spawn } from 'node:child_process';

/** The icon removes itself when this process ends. Returns the message to print. */
export function launchSystemTray(port: number, onQuit: () => void): string {
  if (process.platform !== 'win32') {
    return 'Native system tray is Windows-only right now; use the live browser tab % on macOS/Linux.';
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

$server = Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue
$watch = New-Object System.Windows.Forms.Timer
$watch.Interval = 1000
$watch.Add_Tick({ if (-not $server -or $server.HasExited) { Close-Tray } })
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
    // Detached, or Windows kills it together with this process and its dead icon stays in the tray
    { stdio: 'ignore', windowsHide: true, detached: true },
  );
  child.on('error', (err) => console.error(`  Tray failed to start: ${err.message}`));
  // Any other code means the icon crashed, which is no reason to stop the server
  child.on('exit', (code) => {
    if (code === 0) onQuit();
  });

  return 'System tray icon active (hover for live % left, click to open).';
}
