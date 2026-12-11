@echo off
chcp 65001 >nul
title MDS2 - test public
cd /d "%~dp0"

echo === 1/5 Recherche de git ===
set "GIT=git"
where git >nul 2>&1 || (
  for /d %%D in ("%LOCALAPPDATA%\GitHubDesktop\app-*") do if exist "%%D\resources\app\git\cmd\git.exe" set "GIT=%%D\resources\app\git\cmd\git.exe"
)
echo git : %GIT%

echo === 2/5 Restauration de la base locale (data/pglite) depuis le stash ===
if exist "data\pglite\PG_VERSION" (
  echo Base deja presente, rien a faire.
) else (
  "%GIT%" restore --source=stash@{0} --worktree -- data
  if exist "data\pglite\PG_VERSION" (echo Base restauree.) else (echo ATTENTION : base non restauree, l'appli demarrera avec une base vide.)
)
if exist "data\pglite\postmaster.pid" del /q "data\pglite\postmaster.pid"

echo === 3/5 Installation et build ===
call npm install || goto :err
call npm run build || goto :err

echo === 4/5 Demarrage de l'appli sur http://localhost:3000 ===
start "MDS2 serveur (ne pas fermer)" cmd /k "cd /d "%~dp0" && npm start"

echo === 5/5 Cloudflare Tunnel ===
set "CF="
where cloudflared >nul 2>&1 && set "CF=cloudflared"
if not defined CF if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" set "CF=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
if not defined CF if exist "%ProgramFiles%\cloudflared\cloudflared.exe" set "CF=%ProgramFiles%\cloudflared\cloudflared.exe"
if not defined CF if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe" set "CF=%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe"
if not defined CF (
  winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements
  if exist "%ProgramFiles(x86)%\cloudflared\cloudflared.exe" set "CF=%ProgramFiles(x86)%\cloudflared\cloudflared.exe"
  if exist "%ProgramFiles%\cloudflared\cloudflared.exe" set "CF=%ProgramFiles%\cloudflared\cloudflared.exe"
  if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe" set "CF=%LOCALAPPDATA%\Microsoft\WinGet\Links\cloudflared.exe"
)
if not defined CF (echo cloudflared introuvable apres installation. & goto :err)

echo Attente du demarrage de l'appli...
timeout /t 10 /nobreak >nul
echo.
echo ==================================================================
echo  L'adresse publique https://....trycloudflare.com va s'afficher.
echo  Fermer cette fenetre = couper l'acces public.
echo ==================================================================
"%CF%" tunnel --url http://localhost:3000
goto :eof

:err
echo.
echo *** Une etape a echoue, voir le message ci-dessus. ***
pause
