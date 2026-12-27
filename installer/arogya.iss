; Inno Setup 6 script. Build with installer\build.ps1
#ifndef AppVersion
  #error Run installer\build.ps1
#endif
[Setup]
AppId={{6E0A3C1B-8F52-4B57-9D3E-2C7A51B0D9E4}
AppName=Arogya Pharmacy
AppVersion={#AppVersion}
AppPublisher=Arogya
DefaultDirName={autopf}\Arogya
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=output
OutputBaseFilename=Arogya-Setup-{#AppVersion}
SetupIconFile=arogya.ico
UninstallDisplayIcon={app}\arogya.ico
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[InstallDelete]
Type: filesandordirs; Name: "{app}\client"
Type: filesandordirs; Name: "{app}\migrations"
Type: filesandordirs; Name: "{app}\node_modules"

[Files]
Source: "app\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "arogya.ico"; DestDir: "{app}"; Flags: ignoreversion
Source: "setup-task.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "stop-task.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "stop-task.ps1"; Flags: dontcopy

[Icons]
Name: "{autodesktop}\Arogya"; Filename: "{commonpf32}\Microsoft\Edge\Application\msedge.exe"; Parameters: "--app=http://localhost:4780"; IconFilename: "{app}\arogya.ico"
Name: "{autoprograms}\Arogya"; Filename: "{commonpf32}\Microsoft\Edge\Application\msedge.exe"; Parameters: "--app=http://localhost:4780"; IconFilename: "{app}\arogya.ico"

[Run]
Filename: "{commonpf32}\Microsoft\Edge\Application\msedge.exe"; Parameters: "--app=http://localhost:4780"; Description: "Open Arogya"; Flags: postinstall nowait skipifsilent runasoriginaluser skipifdoesntexist

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\stop-task.ps1"" -App ""{app}"" -Remove"; Flags: runhidden waituntilterminated; RunOnceId: "StopArogya"

[Messages]
ConfirmUninstall=This removes the Arogya program. The shop's data in C:\ProgramData\Arogya is kept. Continue?

[Code]
function PowerShell(Args: String): Boolean;
var Code: Integer;
begin
  Result := Exec('powershell.exe', '-NoProfile -ExecutionPolicy Bypass -File ' + Args, '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  ExtractTemporaryFile('stop-task.ps1');
  if not PowerShell('"' + ExpandConstant('{tmp}\stop-task.ps1') + '" -App "' + ExpandConstant('{app}') + '"') then
    Result := 'Arogya is still running. Restart the computer and run this installer again. Nothing was changed.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
    if not PowerShell('"' + ExpandConstant('{app}\setup-task.ps1') + '" -App "' + ExpandConstant('{app}') + '"') then
      RaiseException('Arogya was copied but did not start. The shop data is safe. Look in C:\ProgramData\Arogya\logs\errors.log, or run the previous installer.');
end;
