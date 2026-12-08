@echo off
title Discord Suite
cd /d "%~dp0"
if not exist "node_modules" (
  echo Installation des dependances...
  call npm install
  call node node_modules\electron\install.js
  call node node_modules\esbuild\install.js
)
echo Demarrage de Discord Suite...
call npm run dev
pause
