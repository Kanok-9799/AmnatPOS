@echo off
rem AmnatPOS: start the server on this PC. Other PCs/tablets in the shop open http://<this-PC-IP>:8090
chcp 65001 >nul
cd /d "%~dp0"
set PB_VERSION=0.40.6

if not exist pocketbase.exe (
  echo กำลังดาวน์โหลด PocketBase %PB_VERSION% ...
  powershell -NoProfile -Command "Invoke-WebRequest https://github.com/pocketbase/pocketbase/releases/download/v%PB_VERSION%/pocketbase_%PB_VERSION%_windows_amd64.zip -OutFile pb.zip; Expand-Archive pb.zip -DestinationPath . -Force; Remove-Item pb.zip"
)

rem default: keep backups and yearly files in the Google Drive folder "AmnatPOS\02-โปรเจกต์-AmnatPOS" (never the old-data folder 01-ข้อมูลเก่า-SabuySoft) when Drive for desktop is installed
if exist "G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS" (
  set "AMNATPOS_BACKUP_DIR=G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS\backups"
  set "AMNATPOS_ARCHIVE_DIR=G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS\archive"
)
rem your own settings (copy config.example.bat to config.bat)
if exist config.bat call config.bat

echo สำรองข้อมูลไปที่: %AMNATPOS_BACKUP_DIR%
start "" http://127.0.0.1:8090
pocketbase.exe serve --http 0.0.0.0:8090
pause
