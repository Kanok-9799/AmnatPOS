@echo off
rem Copy this file to config.bat and change the paths to match this PC.
rem Google Drive for desktop usually shows up as drive G: ("My Drive" or "ไดรฟ์ของฉัน").
set "AMNATPOS_BACKUP_DIR=G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS\backups"
set "AMNATPOS_ARCHIVE_DIR=G:\My Drive\AmnatPOS\02-โปรเจกต์-AmnatPOS\archive"
rem Sign in with Google (Google Cloud Console > APIs & Services > Credentials > OAuth client ID, type Web application)
rem Authorized redirect URI must be the exact address staff open, ending with /  e.g. https://pos.example.com/
rem set "GOOGLE_CLIENT_ID=xxxxxxxx.apps.googleusercontent.com"
rem set "GOOGLE_CLIENT_SECRET=xxxxxxxx"
