@echo off
setlocal
cd /d "%~dp0"
title Nazak - Panel de Control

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

echo Iniciando Panel de Control de Nazak...
echo Se abrira en tu navegador (http://127.0.0.1:3847).
echo Deja esta ventana abierta mientras uses el panel (Ctrl+C para cerrar todo).
echo.
call npm run panel:open
if errorlevel 1 (
  echo.
  echo El panel se cerro con un error.
  pause
)
