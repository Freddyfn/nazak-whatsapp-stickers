@echo off
setlocal
cd /d "%~dp0"
title Nazak - WhatsApp Sticker Bot

if not exist "node_modules" (
  echo Instalando dependencias por primera vez...
  call npm install
  if errorlevel 1 (
    echo Error instalando dependencias.
    pause
    exit /b 1
  )
)

if not exist ".env" (
  echo No existe configuracion .env. Iniciando asistente de configuracion...
  call npm run setup
  if errorlevel 1 (
    echo Error en la configuracion inicial.
    pause
    exit /b 1
  )
)

echo Iniciando Nazak en modo consola...
echo Presiona Ctrl+C para detenerlo.
echo.
call npm start
if errorlevel 1 (
  echo.
  echo El bot se cerro con un error.
  pause
)
