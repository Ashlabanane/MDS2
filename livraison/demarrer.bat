@echo off
chcp 65001 >nul
title Le Monde des Saveurs - serveur
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js n'est pas installe. Installez la version LTS depuis https://nodejs.org puis relancez. & pause & exit /b 1)
if not exist ".env" copy ".env.example" ".env" >nul
set "PORT=3000"
set "HOSTNAME=0.0.0.0"
echo.
echo  Le Monde des Saveurs demarre...
echo  Sur ce PC          : http://localhost:3000
echo  Sur le reseau local : http://ADRESSE-DE-CE-PC:3000
echo  Ne fermez pas cette fenetre tant que l'application est utilisee.
echo.
node server.js
pause
