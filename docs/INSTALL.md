# Installing, licences and updates

For the person who sells and supports Arogya.

## 1. Make your licence key (once only)

```powershell
npm run licence -- keygen --out D:\ArogyaKeys
```

Expected output:

```text
Private key: D:\ArogyaKeys\arogya-private.pem
...
Public key: ...\config\licence-public-key.pem (safe to commit)
```

- **Never share or commit the private key.** Keep a second copy on another drive.
- If you lose it, you cannot issue licences for installers you have already given out.
- Commit `config/licence-public-key.pem`. Installers cannot be built without it.
- After this file exists, your development copy also asks for a licence. Issue one to your own computer.

## 2. Build the installer

On Windows, with Node.js LTS and [Inno Setup 6](https://jrsoftware.org/isinfo.php) installed:

```powershell
powershell -ExecutionPolicy Bypass -File installer\build.ps1
```

The result is `installer\output\Arogya-Setup-1.0.0.exe`.

GitHub can do this too, if you add the optional file `.github/workflows/windows.yml`. Each push then runs "Windows check", which tests Arogya, then installs, updates and uninstalls it on a Windows computer. If the public key is committed, the installer is attached to the result.

## 3. Install at the shop

1. Run the installer as administrator. If Windows shows a warning, select **More info**, then **Run anyway**.
2. Open **Arogya** from the desktop. Create the owner account and write down the recovery code.
3. Open Settings, Licence, and copy the **computer ID**.
4. On your computer, issue the licence:

```powershell
npm run licence -- issue --key D:\ArogyaKeys\arogya-private.pem --shop "Shop name" --computer 1A2B-3C4D-5E6F-7890
```

For a subscription, add `--expires 2027-12-31`. That is the last valid day.

5. Send the `.arogya-licence` file to the shop. They choose it on the same Licence page.

Every licence is recorded in `issued-licences.csv` beside your private key.

**Without a valid licence**, new sales and purchases stop. Viewing, returns, udharo payments, export and backup always work.

## 4. Before real data is entered

- Import the medicine list and check 20 items against the shelf.
- Set the backup folder to a USB drive, make a backup, and **restore it on another computer** as practice.
- Set a backup password and keep it on paper.
- Set the computer's date, time and time zone (Kathmandu).

## 5. Update

1. Raise `version` in `package.json` and build a new installer.
2. Ask the shop to make a backup.
3. Run the new installer over the old one.

Arogya copies the database before each update and keeps the last five copies in `C:\ProgramData\Arogya\backups`. An older version refuses to open data from a newer one.

## 6. Move to another computer

1. On the old computer, make a backup and copy the file to a USB drive.
2. Install Arogya on the new computer. On the first screen, choose **I have a backup from another computer**.
3. Log in, open Settings, Licence, and send the new computer ID.
4. Check `issued-licences.csv`, then issue a licence for the new ID.

The old computer keeps working until its licence ends, because Arogya never uses the internet. Agree with the shop that the old copy will be removed.

## 7. Printing without the print window

Edge normally shows a print window. To print straight to the default printer, close all Edge windows and open Arogya with:

```text
msedge.exe --kiosk-printing --app=http://localhost:4780 --user-data-dir=C:\ArogyaPrint
```

Test this with the shop's printer before changing the shortcut.

## 8. If something goes wrong

| Problem | What to check |
| --- | --- |
| The page does not open | In Task Scheduler, start the task named "Arogya" |
| An error message appears | `C:\ProgramData\Arogya\logs\errors.log`. It has no passwords or customer details |
| The USB backup folder is refused | The drive must be connected and allow the "Local Service" account to write. Drives formatted as exFAT normally do |
| Owner forgot the password | Use the recovery code on the login page. There is no other way in |
