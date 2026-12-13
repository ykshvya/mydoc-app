@echo off
chcp 65001 >nul
title MyDoc app (Expo)
cd /d "%~dp0mydoc-mobile"
if not exist "node_modules\react-native-svg" (
  echo Installing design libraries...
  call npx.cmd expo install expo-linear-gradient expo-haptics @expo/vector-icons react-native-svg
)
call npx.cmd expo start -c
pause
