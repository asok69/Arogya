# Stops only Arogya's own program, so its files can be replaced or removed.
param([Parameter(Mandatory)][string]$App, [switch]$Remove)
Stop-ScheduledTask -TaskName 'Arogya' -ErrorAction SilentlyContinue
if ($Remove) { Unregister-ScheduledTask -TaskName 'Arogya' -Confirm:$false -ErrorAction SilentlyContinue }
$exe = Join-Path $App 'node.exe'
for ($i = 0; $i -lt 20; $i++) {
  $running = Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }
  if (-not $running) { exit 0 }
  if ($i -eq 6) { $running | Stop-Process -Force }
  Start-Sleep -Milliseconds 500
}
exit 1
