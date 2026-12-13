# MyDoc mobile app setup for Windows PowerShell.
# Run from the mydoc-app folder:  powershell -ExecutionPolicy Bypass -File app\setup.ps1
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

if (-not (Test-Path "mydoc-mobile")) {
  npx create-expo-app@latest mydoc-mobile --template blank-typescript@sdk-58
}
Set-Location mydoc-mobile
npx expo install @react-navigation/native @react-navigation/native-stack @react-navigation/bottom-tabs react-native-screens react-native-safe-area-context expo-secure-store expo-local-authentication expo-screen-capture expo-image-picker expo-crypto expo-web-browser expo-notifications expo-constants expo-status-bar expo-linear-gradient expo-haptics @expo/vector-icons react-native-svg react-dom react-native-web @expo/metro-runtime

Copy-Item -Recurse -Force ..\app\src .\
Copy-Item -Force ..\app\App.tsx .\App.tsx
Copy-Item -Force ..\app\eas.json .\eas.json
node ..\app\patch_app_json.js app.json
Copy-Item -Force ..\app\.env.example .\.env
Write-Host ""
Write-Host "DONE. Now run:  cd mydoc-mobile ; npx expo start" -ForegroundColor Green
