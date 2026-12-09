@echo off
rem Close a year (from 1 January of the next year):   close-year.bat 2569
chcp 65001 >nul
cd /d "%~dp0"
if "%~1"=="" ( echo ใส่ปี พ.ศ. เช่น close-year.bat 2569 & pause & exit /b 1 )
if exist "G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS" set "AMNATPOS_ARCHIVE_DIR=G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS\archive"
if exist config.bat call config.bat
pocketbase.exe close-year %~1
pause
