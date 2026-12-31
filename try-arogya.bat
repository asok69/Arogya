@echo off
rem Runs Arogya from this folder for trying it out. Needs Node.js 22 or newer from https://nodejs.org
rem Test data is kept in your user folder, in ArogyaDev. It is separate from an installed shop's data.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org and try again. & pause & exit /b 1)
if not exist node_modules\pdfkit (call npm ci --ignore-scripts || (echo Could not install the parts Arogya needs. Check the internet connection. & pause & exit /b 1))
call npm run build || (echo The build failed. & pause & exit /b 1)
if not defined AROGYA_DATA_DIR set "AROGYA_DATA_DIR=%USERPROFILE%\ArogyaDev"
start "" /b cmd /c "timeout /t 3 >nul & start http://localhost:4780"
echo Close this window to stop Arogya.
node dist\server.mjs
pause
