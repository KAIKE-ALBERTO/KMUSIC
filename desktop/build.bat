@echo off
chcp 65001 >nul
title KMusic Desktop - Gerar instalador
cd /d "%~dp0"

echo ============================================
echo  KMusic Desktop - build do instalador .exe
echo ============================================
echo.

if not exist node_modules (
  echo [1/2] Instalando dependencias...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :fail
) else (
  echo [1/2] Dependencias ja instaladas.
)

echo [2/2] Gerando instalador NSIS...
call npm run dist
if errorlevel 1 goto :fail

echo.
for /f %%v in ('node -p "require('./package.json').version"') do echo Instalador: ..\installer\output\KMusic-%%v-Setup.exe
goto :end

:fail
echo.
echo [ERRO] Build falhou.
exit /b 1

:end
pause
