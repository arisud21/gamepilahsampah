@echo off
cd /d "%~dp0"
title Pilah Sampah online sementara
echo Tunggu alamat https://....trycloudflare.com di bawah, lalu buka alamat itu.
echo Siapa pun yang punya alamatnya bisa ikut selama jendela ini terbuka.
set PROXY=1
start "Server Pilah Sampah" cmd /k node server.js
cloudflared tunnel --url http://localhost:3000
pause
