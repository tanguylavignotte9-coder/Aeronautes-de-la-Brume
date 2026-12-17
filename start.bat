@echo off
setlocal enabledelayedexpansion
title Aeronautes de la Brume
cd /d "%~dp0"

set NODE_VERSION=22.12.0
set RUNTIME=%~dp0.runtime
set NODE_DIR=%RUNTIME%\node-v%NODE_VERSION%-win-x64

rem --- 1. Node.js : on utilise celui du systeme, sinon une copie portable locale ---
where node >nul 2>nul
if %errorlevel%==0 (
  echo [OK] Node.js systeme detecte.
) else (
  if not exist "%NODE_DIR%\node.exe" (
    echo [..] Telechargement de Node.js %NODE_VERSION% portable...
    if not exist "%RUNTIME%" mkdir "%RUNTIME%"
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri 'https://nodejs.org/dist/v%NODE_VERSION%/node-v%NODE_VERSION%-win-x64.zip' -OutFile '%RUNTIME%\node.zip'; Expand-Archive -Path '%RUNTIME%\node.zip' -DestinationPath '%RUNTIME%' -Force; Remove-Item '%RUNTIME%\node.zip'"
    if not exist "%NODE_DIR%\node.exe" (
      echo [ERREUR] Impossible de telecharger Node.js.
      pause
      exit /b 1
    )
  )
  set "PATH=%NODE_DIR%;%PATH%"
  echo [OK] Node.js portable pret.
)

rem --- 2. Dependances (dont Electron) ---
if not exist "node_modules\electron\dist\electron.exe" (
  echo [..] Installation des dependances...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [ERREUR] npm install a echoue.
    pause
    exit /b 1
  )
)

rem --- 3. Build + lancement ---
echo [..] Compilation...
call npm run build
if errorlevel 1 (
  echo [ERREUR] La compilation a echoue.
  pause
  exit /b 1
)
echo [OK] Lancement du jeu.
call npx electron .
endlocal
