@echo off
setlocal
cd /d "%~dp0"
title Building IDE-beta.exe

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org, then run this file again.
  pause
  exit /b 1
)

where cargo >nul 2>nul
if errorlevel 1 (
  echo Rust is not installed. Get it from https://www.rust-lang.org/tools/install, then run this file again.
  pause
  exit /b 1
)

echo Close IDE-beta.exe if it is open before replacing the Desktop copy.

echo Installing the dependencies for this app version...
call npm ci --no-audit --no-fund
if errorlevel 1 ( echo The install failed. Check your internet connection. & pause & exit /b 1 )

echo Building the app. The first time takes several minutes...
call npm run dist:win
if errorlevel 1 (
  echo The build failed. Send me the last lines above.
  pause
  exit /b 1
)

set "DESK="
for /f "delims=" %%D in ('powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"') do set "DESK=%%D"
if defined DESK copy /y "dist\IDE-beta.exe" "%DESK%\IDE-beta.exe" >nul

echo.
echo Done. IDE-beta.exe is a finished app, no install and no Node.js or Rust needed to run it.
if defined DESK echo A copy is on your Desktop: %DESK%\IDE-beta.exe
echo Build again after changing the app source.
pause
