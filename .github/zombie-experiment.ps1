"--- a stopped process whose starter still holds a handle"
$p = Start-Process node '-e "setInterval(()=>{},1000)"' -PassThru -WindowStyle Hidden; [void]$p.Handle; Start-Sleep 1
$id = $p.Id
powershell -NoProfile -Command "Stop-Process -Id $id -Force; Wait-Process -Id $id -Timeout 10 -ErrorAction SilentlyContinue; `$left = Get-Process -Id $id -ErrorAction SilentlyContinue; 'Get-Process still lists it: ' + [bool]`$left; 'HasExited: ' + `$left.HasExited; 'CIM lists it: ' + [bool](Get-CimInstance Win32_Process -Filter 'ProcessId=$id')"
