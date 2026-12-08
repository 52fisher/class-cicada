@echo off
chcp 936 >nul
title 班知了 - 一键打包
setlocal EnableExtensions
cd /d "%~dp0"

rem ============================================================
rem  一键打包：双击运行，输入数字选择；也可带参数直接执行，如 一键打包.bat 5
rem    1 桌面版exe  2 安卓APK  3 麒麟版  4 Docker镜像  5 全量（四合一）  6 环境检查  0 退出
rem ============================================================

rem ---- 定位 Node.js（where 优先，失败再探测常见安装路径）----
set "NODE_EXE="
where node >nul 2>nul
if not errorlevel 1 set "NODE_EXE=node"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LocalAppData%\Programs\nodejs\node.exe" set "NODE_EXE=%LocalAppData%\Programs\nodejs\node.exe"
if not defined NODE_EXE if exist "%SystemDrive%\Program Files\nodejs\node.exe" set "NODE_EXE=%SystemDrive%\Program Files\nodejs\node.exe"

if not defined NODE_EXE goto no_node

rem 使用绝对路径的 node 时，把其目录注册进 PATH，保证子进程也能调用
if not "%NODE_EXE%"=="node" (
  for %%i in ("%NODE_EXE%") do set "NODE_DIR=%%~dpi"
  if defined NODE_DIR set "PATH=%NODE_DIR%;%PATH%"
)

rem ---- 带参数直通，跳过菜单 ----
if not "%~1"=="" (
  set "SEL=%~1"
  goto dispatch
)

:menu
cls
echo.
echo ============================================================
echo    班知了   一键打包
echo ============================================================
echo.
echo   1. 桌面版       便携版 exe + 安装版 exe   约 4-5 分钟
echo   2. 安卓版       APK 安装包               约 2 分钟
echo   3. 麒麟版       Linux 离线包（解压双击用） 约 1 分钟
echo   4. Docker 镜像  导出 tar（需 Docker 运行中）
echo   5. 全量打包     桌面 + 安卓 + 麒麟 + Docker   约 8-12 分钟
echo   6. 环境检查     只检查，不打包
echo   0. 退出
echo.
echo ============================================================
echo   输出位置：exe/麒麟包/Docker -> release\   安卓 APK -> release\android\
echo ============================================================
echo.
set "SEL="
set /p "SEL=请输入数字后按回车："
if not defined SEL goto menu
if "%SEL%"=="" goto menu

:dispatch
if "%SEL%"=="1" goto do_desktop
if "%SEL%"=="2" goto do_android
if "%SEL%"=="3" goto do_kylin
if "%SEL%"=="4" goto do_docker
if "%SEL%"=="5" goto do_all
if "%SEL%"=="6" goto do_check
if "%SEL%"=="0" goto bye
echo.
echo   [提示] 无效的编号：%SEL%
timeout /t 2 >nul
goto menu

:do_desktop
echo.
echo   正在打包 桌面版（web build + electron-builder）...
call "%~dp0scripts\pack.cmd" desktop
if errorlevel 1 goto fail
goto ok

:do_android
echo.
echo   正在打包 安卓版（web build + cap sync + gradle）...
call "%~dp0scripts\pack.cmd" android
if errorlevel 1 goto fail
goto ok

:do_kylin
echo.
echo   正在打包 麒麟版（web build + 组装 Linux 离线包）...
call "%~dp0scripts\pack.cmd" kylin
if errorlevel 1 goto fail
goto ok

:do_docker
echo.
echo   正在打包 Docker 镜像（web build + docker build + save tar）...
call "%~dp0scripts\pack.cmd" docker
if errorlevel 1 goto fail
goto ok

:do_all
echo.
echo   正在打包 全量（桌面版 + 安卓版 + 麒麟版 + Docker 镜像）...
echo   全量会依次执行四步，某一步失败不会中断后续步骤，最后统一汇总。
call "%~dp0scripts\pack.cmd" full
if errorlevel 1 goto fail
goto ok

:do_check
echo.
echo   正在检查环境 ...
"%NODE_EXE%" "%~dp0scripts\release-build.mjs" --check
if errorlevel 1 goto fail
echo.
echo   ---- 安卓打包所需的两个变量（默认值，未设置也能用）----
echo   JAVA_HOME    = %JAVA_HOME%
echo   ANDROID_HOME = %ANDROID_HOME%
goto ok

:ok
echo.
echo ============================================================
echo   打包完成
echo.
if "%SEL%"=="1" echo   桌面 exe：release\班知了-*-便携版.exe / -安装版.exe
if "%SEL%"=="2" echo   安卓 APK：release\android\班知了-*.apk
if "%SEL%"=="3" echo   麒麟包：release\班知了-*-麒麟版.zip
if "%SEL%"=="3" echo   用法：拷到麒麟解压，双击「启动.sh」（或双击「安装到桌面.sh」建图标）
if "%SEL%"=="4" echo   Docker  ：release\班知了-docker-*.tar
if "%SEL%"=="5" echo   桌面 exe：release\班知了-*-便携版.exe / -安装版.exe
if "%SEL%"=="5" echo   安卓 APK：release\android\班知了-*.apk
if "%SEL%"=="5" echo   麒麟包：release\班知了-*-麒麟版.zip
if "%SEL%"=="5" echo   Docker  ：release\班知了-docker-*.tar
if "%SEL%"=="6" echo   环境检查完成（未打包）
echo ============================================================
echo.
echo   按任意键关闭窗口 ...
pause >nul
if "%SEL%"=="2" (
  start "" "%~dp0release\android"
) else (
  start "" "%~dp0release"
)
exit /b 0

:fail
echo.
echo ============================================================
echo   打包失败，请向上翻看错误信息。
echo   常见原因：旧版程序未关闭 / build-tools 缺失 / Docker 未启动 / 构建上下文过大
echo              / Android SDK 或 JDK 路径不对 / 麒麟包下载 Node 失败
echo ============================================================
echo.
echo   按任意键关闭窗口 ...
pause >nul
exit /b 1

:no_node
echo.
echo   [错误] 未找到 Node.js，请先安装 Node.js 20 以上版本，并加入系统 PATH。
echo   已探测：系统 PATH、Program Files\nodejs、LocalAppData\nodejs
echo.
pause >nul
exit /b 1

:bye
endlocal
exit /b 0
