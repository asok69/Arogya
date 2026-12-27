# Runs once during installation, as administrator.
# Arogya starts with Windows, before anyone signs in, using a limited system account.
param([Parameter(Mandatory)][string]$App)
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:ProgramData 'Arogya'
New-Item -ItemType Directory -Force $data | Out-Null
# Only administrators and the Arogya account can open the data folder. *S-1-5-19 is Local Service, *S-1-5-32-544 is Administrators, *S-1-5-18 is System.
& icacls $data /inheritance:r /grant '*S-1-5-19:(OI)(CI)M' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' /T /Q | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not protect $data" }
$action = New-ScheduledTaskAction -Execute (Join-Path $App 'node.exe') -Argument 'server.mjs' -WorkingDirectory $App
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$user = New-ScheduledTaskPrincipal -UserId 'LOCALSERVICE' -LogonType ServiceAccount
Register-ScheduledTask -TaskName 'Arogya' -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -Principal $user -Force | Out-Null
Start-ScheduledTask -TaskName 'Arogya'
for ($i = 0; $i -lt 40; $i++) {
  try { Invoke-WebRequest 'http://localhost:4780/api/me' -UseBasicParsing -TimeoutSec 2 | Out-Null; exit 0 } catch { Start-Sleep -Milliseconds 500 }
}
throw "Arogya did not start. See $data\logs\errors.log"
