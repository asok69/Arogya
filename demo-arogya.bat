@echo off
rem Opens a made-up shop for trying and showing Arogya. It uses its own folder, ArogyaDemo.
cd /d "%~dp0"
set "AROGYA_DATA_DIR=%USERPROFILE%\ArogyaDemo"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org and try again. & pause & exit /b 1)
if not exist node_modules\pdfkit (call npm ci --ignore-scripts || (echo Could not install the parts Arogya needs. Check the internet connection. & pause & exit /b 1))
if not exist "%AROGYA_DATA_DIR%\arogya.sqlite" (call npm run seed:dev || (echo Could not make the demo shop. & pause & exit /b 1))
call npm run build || (echo The build failed. & pause & exit /b 1)
echo.
echo ===== DEMO LOGINS =====
type "%AROGYA_DATA_DIR%\demo-logins.txt"
echo =======================
start "" /b cmd /c "timeout /t 3 >nul & start http://localhost:4780"
echo Close this window to stop Arogya.
node dist\server.mjs
pause
