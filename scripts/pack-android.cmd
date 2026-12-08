@echo off
chcp 65001 >nul
rem Android package wrapper: runs scripts\pack-android.ps1 (release APK -> release\android)
rem Prefer PowerShell 7 (pwsh) when available; Windows PowerShell 5.1 also works
rem because pack-android.ps1 is saved as UTF-8 with BOM.
setlocal
set "PS=powershell"
where pwsh >nul 2>nul && set "PS=pwsh"
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0pack-android.ps1" %*
set "RC=%ERRORLEVEL%"
rem switch back to the Chinese code page for the GBK one-click caller bat
chcp 936 >nul
endlocal & exit /b %RC%
