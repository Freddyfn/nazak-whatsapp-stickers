@echo off
setlocal
cd /d "%~dp0"
title Nazak - Verificacion y Tests

echo Ejecutando verificacion de tipos, compilacion y pruebas...
echo.
call npm run typecheck && call npm run build && call npm test
echo.
if errorlevel 1 (
  echo Algunas pruebas fallaron.
) else (
  echo Todo paso correctamente.
)
pause
