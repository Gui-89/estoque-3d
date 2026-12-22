@echo off
cd /d "%~dp0"
if not exist node_modules call npm install
:repetir
node ponte.js
echo A ponte parou. Reiniciando em 10 segundos...
timeout /t 10
goto repetir
