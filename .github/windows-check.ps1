param($Npm)
$ErrorActionPreference = 'Continue'
$fails = 0
function Check($name, $ok) { if ($ok) { "PASS  $name" } else { "FAIL  $name [servers $(@(Servers).Count), trays $(@(Trays).Count)]"; $script:fails++ } }
function Health($port = 3847) { try { (Invoke-RestMethod "http://127.0.0.1:$port/api/health" -TimeoutSec 3).version } catch { $null } }
function WaitHealth($want) { foreach ($i in 1..60) { $v = Health; if ($v -eq $want) { return $true }; Start-Sleep 1 }; "  last version: $v" | Out-Host; $false }
function Servers { @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'tokendeck\.js' }) }
function Trays { @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match '-EncodedCommand (\S+)' -and [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($Matches[1])) -match 'NotifyIcon' }) }

cmd /c "npm install -g npm@$Npm 2>&1" | Select-Object -Last 1
"node $(node -v), npm $(cmd /c npm -v)"
$src = (Get-Location).Path
if ($Npm -eq '12') { $env:USERPROFILE = 'C:\te st'; mkdir "$env:USERPROFILE\Desktop", "$env:USERPROFILE\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup" | Out-Null }  # a user name with a space
git config --global user.email t@t; git config --global user.name t; git config --global --add safe.directory '*'
git clone -q $src C:\release 2>&1 | Out-Null
git -C C:\release checkout -q -B main
foreach ($u in 'https://github.com/', 'ssh://git@github.com/', 'git@github.com:', 'git://github.com/') { git config --system --add url."file:///C:/release".insteadOf "${u}myofficeyura/tokendeck.git" }

"--- the old copy, as an Antigravity session left it"
$oldDir = "$env:USERPROFILE\.gemini\antigravity\scratch\tokendeck"
git clone -q $src $oldDir 2>&1 | Out-Null
git -C $oldDir checkout -q 2d3833d
Push-Location $oldDir; cmd /c "npm install --no-audit --no-fund 2>&1" | Select-Object -Last 1; Pop-Location
$sh = New-Object -ComObject WScript.Shell
$desk = [Environment]::GetFolderPath('Desktop'); $start = [Environment]::GetFolderPath('Startup'); $prog = [Environment]::GetFolderPath('Programs')
mkdir $desk, $start, $prog -Force | Out-Null
$node = (Get-Command node).Source
function Link($path, $target, $arguments) { $l = $sh.CreateShortcut($path); $l.TargetPath = $target; $l.Arguments = $arguments; $l.Save() }
Link "$desk\Token Deck.lnk" $node "`"$oldDir\bin\tokendeck.js`" --tray"
Link "$desk\Quota.lnk" 'C:\Windows\System32\wscript.exe' "`"$oldDir\run.vbs`""
Link "$desk\notepad.lnk" 'C:\Windows\notepad.exe' ''
'keep' > "$desk\tokendeck notes.txt"
"cd /d `"$oldDir`" & node bin\tokendeck.js --tray" | Set-Content "$start\deck.bat"
New-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Force | Out-Null
Set-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' 'Deck' "node $oldDir\bin\tokendeck.js"
Set-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' 'Other' 'notepad.exe'
Register-ScheduledTask 'DeckTask' -Action (New-ScheduledTaskAction -Execute 'node.exe' -Argument "$oldDir\bin\tokendeck.js") | Out-Null
Start-Process node "bin/tokendeck.js --tray --no-open" -WorkingDirectory $oldDir -WindowStyle Hidden
$bystander = Start-Process node '-e "setInterval(()=>{},1000)"' -PassThru -WindowStyle Hidden
Start-Sleep 8
Check 'old v2.7 is running' ((Health) -eq '2.7.0')
Check 'old tray is running' (@(Trays).Count -eq 1)

"--- the install command"
$t = Get-Date
cmd /c "npx --yes --allow-git=all github:myofficeyura/tokendeck --install 2>&1"
"exit $LASTEXITCODE after $([int]((Get-Date) - $t).TotalSeconds)s"
$ok = WaitHealth '2.12.0'; Check 'new version runs' $ok
if (-not $ok) { Get-Content "$env:USERPROFILE\.tokendeck\tokendeck.log"; exit 1 }
Start-Sleep 3
Check 'exactly one server' (@(Servers).Count -eq 1)
Check 'it is the installed copy' (@(Servers)[0].CommandLine -match '\.tokendeck\\app\\')
Check 'exactly one tray' (@(Trays).Count -eq 1)
Check 'no console window' (-not (Get-Process -Id @(Servers)[0].ProcessId, @(Trays)[0].ProcessId | Where-Object { $_.MainWindowHandle -ne 0 }))
Check 'unrelated node process untouched' (-not $bystander.HasExited)
Check 'desktop has only the new icon and unrelated files' (((Get-ChildItem $desk).Name | Where-Object { $_ -match 'deck|Quota|notepad' } | Sort-Object) -join ',' -eq 'notepad.lnk,tokendeck notes.txt,tokendeck.lnk')
Check 'startup has only the new entry' (((Get-ChildItem $start).Name | Where-Object { $_ -match 'deck' }) -join ',' -eq 'tokendeck.lnk')
Check 'start menu untouched' (-not (Test-Path "$prog\tokendeck.lnk"))
$run = Get-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
Check 'autostart value gone, other kept' (($run.GetValueNames() -notcontains 'Deck') -and ($run.GetValueNames() -contains 'Other'))
Check 'scheduled task gone' (-not (Get-ScheduledTask DeckTask -ErrorAction SilentlyContinue))
$l = $sh.CreateShortcut("$desk\tokendeck.lnk"); "  $($l.TargetPath) $($l.Arguments) | $($l.IconLocation)"
Check 'icon file exists' (Test-Path ($l.IconLocation -replace ',\d+$', ''))

"--- clicking the desktop icon while it runs"
Start-Process "$desk\tokendeck.lnk"; Start-Sleep 6
Check 'still one server, one tray' ((@(Servers).Count -eq 1) -and (@(Trays).Count -eq 1))

"--- the download button"
foreach ($f in 'C:\release\package.json', 'C:\release\src\server\index.ts') { [IO.File]::WriteAllText($f, [IO.File]::ReadAllText($f).Replace('2.12.0', '2.13.0')) }
git -C C:\release commit -qam next
$oldTray = Get-Process -Id @(Trays)[0].ProcessId; [void]$oldTray.Handle; $t = Get-Date
try { Invoke-RestMethod http://127.0.0.1:3847/api/update -Method Post -TimeoutSec 200 | ConvertTo-Json -Compress } catch { "$_ $($_.ErrorDetails.Message)" }
"took $([int]((Get-Date) - $t).TotalSeconds)s"
Check 'restarted as the newer version' (WaitHealth '2.13.0')
Start-Sleep 5
Check 'one server, one new tray' ((@(Servers).Count -eq 1) -and (@(Trays).Count -eq 1) -and (@(Trays)[0].ProcessId -ne $oldTray.Id))
Check 'the old tray closed itself, so no dead icon' ($oldTray.HasExited -and $oldTray.ExitCode -eq 0)

"--- quitting and starting again"
Stop-Process -Id @(Servers)[0].ProcessId -Force; Start-Sleep 5
Check 'the tray leaves with its server' (@(Trays).Count -eq 0)
Start-Process "$start\tokendeck.lnk"
Check 'autostart entry starts it' (WaitHealth '2.13.0')
Start-Sleep 4
Check 'with a tray' (@(Trays).Count -eq 1)

"--- installing again over the running copy"
$bin = "$env:USERPROFILE\.tokendeck\app\node_modules\tokendeck\bin\tokendeck.js"; $was = @(Servers)[0].ProcessId
node $bin --install; "exit $LASTEXITCODE"
Check 'runs again' (WaitHealth '2.13.0')
Start-Sleep 4
Check 'one new server, one tray' ((@(Servers).Count -eq 1) -and (@(Trays).Count -eq 1) -and (@(Servers)[0].ProcessId -ne $was))
Check 'autostart kept' (Test-Path "$start\tokendeck.lnk")
Stop-Process -Id @(Servers)[0].ProcessId -Force
'import cp from "node:child_process"; import { syncBuiltinESMExports } from "node:module"; const { spawn } = cp; let tray; cp.spawn = (...a) => (tray = spawn(...a)); syncBuiltinESMExports(); const m = await import(process.argv[2]); m.launchSystemTray(3847, () => { console.log("QUIT"); process.exit(0); }); setTimeout(() => tray.stdin.end(), 5000); setTimeout(() => process.exit(1), 20000);' | Set-Content C:\quit.mjs
$tray = 'file:///' + ("$env:USERPROFILE\.tokendeck\app\node_modules\tokendeck\dist\server\tray.js" -replace '\\', '/' -replace ' ', '%20')
Check 'closing the tray quits the server' ((node C:\quit.mjs $tray) -contains 'QUIT')
"--- log"; Get-Content "$env:USERPROFILE\.tokendeck\tokendeck.log"
"$fails failed"; exit $fails
