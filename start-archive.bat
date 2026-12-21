@echo off
rem Open an old year read only:   start-archive.bat 2569        (first branch:  archive\2569\data.db)
rem Branch 2's years:             start-archive.bat 2560 2      (branch 2:      archive-สาขา2\สาขา2-2560\data.db)
rem Staff log in with their current user name and password (copied from pb_data\data.db when it starts).
chcp 65001 >nul
cd /d "%~dp0"
if "%~1"=="" ( echo ใส่ปี พ.ศ. เช่น start-archive.bat 2569 หรือของสาขา 2: start-archive.bat 2560 2 & pause & exit /b 1 )
set "ROOT=%~dp0"
if exist "G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS" set "ROOT=G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS\"
set "AMNATPOS_ARCHIVE_DIR=%ROOT%archive"
if exist config.bat call config.bat
set "YEARDIR=%AMNATPOS_ARCHIVE_DIR%\%~1"
if not "%~2"=="" set "YEARDIR=%AMNATPOS_ARCHIVE_DIR%-สาขา%~2\สาขา%~2-%~1"
set AMNATPOS_ARCHIVE=%~1
set "AMNATPOS_MAIN_DB=%~dp0pb_data\data.db"
if not exist "%YEARDIR%\data.db" ( echo ไม่พบไฟล์ที่ %YEARDIR% & pause & exit /b 1 )
start "" http://127.0.0.1:8091
pocketbase.exe serve --dir "%YEARDIR%" --http 127.0.0.1:8091
pause
