@echo off
rem Open an old year read only:   start-archive.bat 2569
chcp 65001 >nul
cd /d "%~dp0"
if "%~1"=="" ( echo ใส่ปี พ.ศ. เช่น start-archive.bat 2569 & pause & exit /b 1 )
set "AMNATPOS_ARCHIVE_DIR=%~dp0archive"
if exist "G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS" set "AMNATPOS_ARCHIVE_DIR=G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS\archive"
if exist config.bat call config.bat
set AMNATPOS_ARCHIVE=%~1
if not exist "%AMNATPOS_ARCHIVE_DIR%\%~1\data.db" ( echo ไม่พบไฟล์ปี %~1 ที่ %AMNATPOS_ARCHIVE_DIR%\%~1 & pause & exit /b 1 )
start "" http://127.0.0.1:8091
pocketbase.exe serve --dir "%AMNATPOS_ARCHIVE_DIR%\%~1" --http 127.0.0.1:8091
pause
