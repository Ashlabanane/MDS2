@echo off
chcp 65001 >nul
title MDS2 - creation du zip client
cd /d "%~dp0"
if not exist ".next\standalone\server.js" (echo Aucun build trouve : lancez d'abord "npm run build". & pause & exit /b 1)

set "PKG=%TEMP%\MDS2-client"
set "OUT=%~dp0..\MDS2-livraison"
if exist "%PKG%" rmdir /s /q "%PKG%"
if not exist "%OUT%" mkdir "%OUT%"

echo === Copie du build (sans base de donnees ni .env) ===
robocopy ".next\standalone" "%PKG%" /E /XD data /XF .env /NFL /NDL /NJH /NJS >nul
if errorlevel 8 goto :err
robocopy ".next\static" "%PKG%\.next\static" /E /NFL /NDL /NJH /NJS >nul
if errorlevel 8 goto :err
robocopy "public" "%PKG%\public" /E /NFL /NDL /NJH /NJS >nul
if errorlevel 8 goto :err
copy /y ".env.example" "%PKG%\.env.example" >nul
copy /y "livraison\demarrer.bat" "%PKG%\demarrer.bat" >nul
copy /y "livraison\LISEZMOI.txt" "%PKG%\LISEZMOI.txt" >nul

echo === Compression ===
if exist "%OUT%\MDS2-client.zip" del /q "%OUT%\MDS2-client.zip"
tar -a -c -f "%OUT%\MDS2-client.zip" -C "%TEMP%" MDS2-client || goto :err
rmdir /s /q "%PKG%"
echo.
echo Zip pret : %OUT%\MDS2-client.zip
pause
goto :eof

:err
echo *** Echec de la creation du zip. ***
pause
