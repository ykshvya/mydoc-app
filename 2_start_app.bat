@echo off
chcp 65001 >nul
title MyDoc app (Expo)
cd /d "%~dp0mydoc-mobile"
if not exist "node_modules\expo-linear-gradient" (
  echo Installing design libraries...
  call npx.cmd expo install expo-linear-gradient expo-haptics @expo/vector-icons
)
call npx.cmd expo start -c
pause
