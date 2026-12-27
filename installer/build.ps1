# Builds installer\output\Arogya-Setup-<version>.exe on a Windows computer.
# Needs: Node.js LTS, Inno Setup 6 (https://jrsoftware.org/isinfo.php), and config\licence-public-key.pem
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
function Step($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed" } }
if (-not (Test-Path 'config\licence-public-key.pem')) { throw 'Make your licence key first. See docs\INSTALL.md' }
$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 is not installed.' }
npm ci --ignore-scripts; Step 'npm ci'
npm run typecheck; Step 'Type check'
npm test; Step 'Tests'
npm run package; Step 'Packaging'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
& $iscc "/DAppVersion=$version" installer\arogya.iss; Step 'Inno Setup'
Write-Host "Ready: installer\output\Arogya-Setup-$version.exe"
