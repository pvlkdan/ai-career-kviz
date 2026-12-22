@echo off
REM Локальный сервер для проверки игры по http://localhost:8000
REM Требуется Python 3 в PATH. Порт можно переопределить: scripts\serve.cmd 8080
set PORT=%1
if "%PORT%"=="" set PORT=8000
cd /d "%~dp0.."
echo Откройте http://localhost:%PORT%/
python -m http.server %PORT%
