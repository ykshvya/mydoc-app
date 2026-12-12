@echo off
chcp 65001 >nul
title MyDoc server
cd /d "%~dp0"
echo Checking ports 8080 and 8090...
for %%P in (8080 8090) do (
  for /f "tokens=5" %%A in ('netstat -ano ^| findstr /R /C:":%%P .*LISTENING"') do (
    for /f "tokens=1" %%N in ('tasklist /FI "PID eq %%A" /NH') do (
      if /I "%%N"=="python.exe" (
        echo Stopping old MyDoc server, PID %%A
        taskkill /PID %%A /F >nul
      ) else (
        echo Port %%P is used by %%N, PID %%A
      )
    )
  )
)
python start_demo.py
echo.
pause
