@echo off
rem ============================================================
rem  One-click packaging
rem
rem    pack.cmd             -> desktop exe (web build + portable + installer)
rem    pack.cmd desktop     -> same as above
rem    pack.cmd android     -> Android APK (web build + cap sync + gradle)
rem    pack.cmd kylin       -> Kylin/Linux offline bundle (unzip + double click)
rem    pack.cmd docker      -> Docker image tar (needs Docker engine running)
rem    pack.cmd full        -> ALL FOUR: desktop + android + kylin + docker
rem    pack.cmd all         -> alias of full
rem
rem  "full" builds the web bundle ONCE, then runs every step; a failed step
rem  does not stop the remaining ones, and the exit code is 1 if any failed.
rem
rem  Desktop build is fully offline: uses the toolchain bundled in build-tools/
rem  Android build needs JDK + Android SDK; candidates are resolved inside
rem  scripts\pack-android.ps1 (JAVA_HOME / ANDROID_HOME can override)
rem ============================================================
setlocal EnableExtensions
cd /d "%~dp0.."

rem Every step is teed to release\logs\<step>.log, so a failure can be traced
rem afterwards instead of scrolling away in the console.
set "LOGDIR=%CD%\release\logs"
if not exist "%LOGDIR%" mkdir "%LOGDIR%" >nul 2>nul

set "MODE=%~1"
if "%MODE%"=="" set "MODE=desktop"
if /i "%MODE%"=="desktop" goto :mode_desktop
if /i "%MODE%"=="android" goto :mode_android
if /i "%MODE%"=="kylin" goto :mode_kylin
if /i "%MODE%"=="docker" goto :mode_docker
if /i "%MODE%"=="full" goto :mode_full
if /i "%MODE%"=="all" goto :mode_full

echo [pack.cmd] unknown option: %MODE%
echo   pack.cmd            -^> desktop exe
echo   pack.cmd android    -^> android apk
echo   pack.cmd kylin      -^> kylin/linux offline bundle
echo   pack.cmd docker     -^> docker image tar
echo   pack.cmd full       -^> desktop + android + kylin + docker
exit /b 1

:mode_desktop
call :build_web
if errorlevel 1 exit /b 1
call :electron
exit /b %ERRORLEVEL%

:mode_android
call :build_web
if errorlevel 1 exit /b 1
call :android
exit /b %ERRORLEVEL%

:mode_kylin
call :build_web
if errorlevel 1 exit /b 1
call :kylin
exit /b %ERRORLEVEL%

:mode_docker
call :build_web
if errorlevel 1 exit /b 1
call :docker
exit /b %ERRORLEVEL%

:mode_full
call :build_web
if errorlevel 1 exit /b 1
set "FULL_FAIL="
call :electron
if errorlevel 1 set "FULL_FAIL=%FULL_FAIL% desktop"
call :android
if errorlevel 1 set "FULL_FAIL=%FULL_FAIL% android"
call :kylin
if errorlevel 1 set "FULL_FAIL=%FULL_FAIL% kylin"
call :docker
if errorlevel 1 set "FULL_FAIL=%FULL_FAIL% docker"
echo.
if defined FULL_FAIL (
  echo [pack.cmd] full packaging finished, FAILED steps:%FULL_FAIL%
  exit /b 1
)
echo [pack.cmd] full packaging OK: desktop + android + kylin + docker
exit /b 0

:build_web
echo.
echo [pack.cmd] [1] web build (vue-tsc + vite) ...
node "%~dp0pack-log.mjs" "%LOGDIR%\web.log" npm run build
if errorlevel 1 echo [pack.cmd] web build FAILED, log: "%LOGDIR%\web.log"
exit /b %ERRORLEVEL%

:electron
echo.
echo [pack.cmd] desktop packaging (electron-builder) ...
set "ELECTRON_BUILDER_NSIS_DIR=%CD%\build-tools\nsis"
set "ELECTRON_BUILDER_NSIS_RESOURCES_DIR=%CD%\build-tools\nsis-resources"
set "SIGNTOOL_PATH=%CD%\build-tools\winCodeSign\windows-10\x64\signtool.exe"
set "ELECTRON_BUILDER_RCEDIT_PATH=%CD%\build-tools\winCodeSign"
set "ELECTRON_BUILDER_WINDOWS_KITS_PATH=%CD%\build-tools\winCodeSign"
set "ELECTRON_BUILDER_7ZIP_PATH=%CD%\build-tools\7zip\bin\7za.exe"
rem Build into build-out\desktop first, then copy to release, so a running exe
rem in release\win-unpacked cannot lock the build. If the fixed folder cannot be
rem removed (antivirus scan / leftover handle -> EBUSY), fall back to a unique dir.
set "DESKTOP_OUT=%CD%\build-out\desktop"
if exist "%DESKTOP_OUT%" rd /s /q "%DESKTOP_OUT%" >nul 2>nul
if exist "%DESKTOP_OUT%" set "DESKTOP_OUT=%CD%\build-out\desktop-%RANDOM%"
if not exist "%DESKTOP_OUT%" mkdir "%DESKTOP_OUT%"
rem electron 44 起没有 postinstall，首次装依赖后 node_modules\electron\dist 是空的，
rem 而 build.electronDist 指的就是它；先补下运行时，否则 electron-builder 直接报路径不存在
node "%~dp0ensure-electron.mjs"
if errorlevel 1 (
  echo [pack.cmd] electron runtime missing, log: "%LOGDIR%\desktop.log"
  exit /b 1
)
node "%~dp0pack-log.mjs" "%LOGDIR%\desktop.log" npx electron-builder --win --config.directories.output="%DESKTOP_OUT%"
if errorlevel 1 (
  echo [pack.cmd] desktop packaging FAILED, log: "%LOGDIR%\desktop.log"
  exit /b 1
)
if not exist "%CD%\release" mkdir "%CD%\release"
rem ASCII-only patterns so this script works under any console code page
for %%f in ("%DESKTOP_OUT%\*.exe") do (
  echo "%%~nxf" | findstr /i /c:"__uninstaller" >nul
  if errorlevel 1 copy /y "%%~ff" "%CD%\release\" >nul
)
if errorlevel 1 echo [pack.cmd] WARN: exe copy failed (app may be running)
copy /y "%DESKTOP_OUT%\*.blockmap" "%CD%\release\" >nul
rem remove the fallback folder when done (harmless if it cannot be deleted)
if /i not "%DESKTOP_OUT%"=="%CD%\build-out\desktop" rd /s /q "%DESKTOP_OUT%" >nul 2>nul
exit /b 0

:android
echo.
echo [pack.cmd] android packaging (cap sync + gradle assembleRelease) ...
node "%~dp0pack-log.mjs" "%LOGDIR%\android.log" npx cap sync android
if errorlevel 1 (
  echo [pack.cmd] cap sync FAILED, log: "%LOGDIR%\android.log"
  exit /b 1
)
node "%~dp0pack-log.mjs" "%LOGDIR%\android.log" "%~dp0pack-android.cmd"
if errorlevel 1 echo [pack.cmd] android packaging FAILED, log: "%LOGDIR%\android.log"
exit /b %ERRORLEVEL%

:kylin
echo.
echo [pack.cmd] kylin bundle (linux offline zip) ...
set "PSEXE=powershell"
where pwsh >nul 2>nul && set "PSEXE=pwsh"
node "%~dp0pack-log.mjs" "%LOGDIR%\kylin.log" "%PSEXE%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0pack-kylin.ps1"
if errorlevel 1 echo [pack.cmd] kylin packaging FAILED, log: "%LOGDIR%\kylin.log"
exit /b %ERRORLEVEL%

:docker
echo.
echo [pack.cmd] docker image (build + save tar) ...
if not exist "%CD%\dist\index.html" (
  echo [pack.cmd] dist is missing, run web build first
  exit /b 1
)
node "%~dp0release-build.mjs" --docker-only
if errorlevel 1 echo [pack.cmd] docker packaging FAILED
exit /b %ERRORLEVEL%