<#
  安卓客户端打包：Gradle assembleRelease → 拷贝为 release\android\班知了-<version>.apk

  前置条件（由 npm run pack:android / scripts\pack.cmd android 保证）：
    1) npm run build 已执行（dist/ 是最新的）
    2) npx cap sync android 已执行（dist 已同步到 android/app/src/main/assets/public）

  环境变量可覆盖：JAVA_HOME、ANDROID_HOME（默认见下方 $DefaultJavaHome / $DefaultSdk）
#>
param(
  [switch]$SkipSignatureCheck
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot

# 本机私有路径不入库：可在 scripts\pack.local.ps1 里定义 $LocalJavaHome / $LocalSdk / $LocalGradle
# （该文件已在 .gitignore 中），或直接用环境变量 JAVA_HOME / ANDROID_HOME / GRADLE_HOME。
$LocalJavaHome = ''
$LocalSdk = ''
$LocalGradle = ''
$localCfg = Join-Path $PSScriptRoot 'pack.local.ps1'
if (Test-Path -LiteralPath $localCfg) { . $localCfg }

if (-not $LocalGradle -and $env:GRADLE_HOME) {
  $LocalGradle = Join-Path $env:GRADLE_HOME 'bin\gradle.bat'
}

# 环境变量可能带引号、尾部反斜杠，甚至指向已删除的旧目录；
# 统一规范化后逐个验证，第一个真正可用的胜出，避免"设了就一定对"的假设。
function Resolve-ToolPath {
  param(
    [string[]]$Candidates,
    [string]$Child,
    [string]$Label
  )
  $tried = New-Object System.Collections.Generic.List[string]
  foreach ($c in $Candidates) {
    if ([string]::IsNullOrWhiteSpace($c)) { continue }
    $p = $c.Trim().Trim('"').TrimEnd('\', '/')
    if (-not $p) { continue }
    if ($tried -contains $p) { continue }
    $tried.Add($p) | Out-Null
    $probe = if ($Child) { Join-Path $p $Child } else { $p }
    if (Test-Path -LiteralPath $probe) { return $p }
  }
  $msg = "未找到 $Label。已尝试：`n  " + ($tried -join "`n  ")
  throw $msg
}

# android\local.properties 里的 sdk.dir（Android Studio 生成）作为候选之一
$localPropsSdk = ''
$propsPath = Join-Path $projectRoot 'android\local.properties'
if (Test-Path -LiteralPath $propsPath) {
  $line = Get-Content -LiteralPath $propsPath -Encoding UTF8 |
    Where-Object { $_ -match '^\s*sdk\.dir\s*=' } | Select-Object -First 1
  if ($line) {
    $localPropsSdk = ($line -replace '^\s*sdk\.dir\s*=\s*', '').Trim() -replace '\\\\', '\' -replace '\\:', ':'
  }
}

$javaHome = Resolve-ToolPath -Label 'JDK（bin\java.exe）' -Child 'bin\java.exe' -Candidates @(
  $env:JAVA_HOME,
  $LocalJavaHome,
  'C:\Program Files\Java\jdk-21'
)
$sdkRoot = Resolve-ToolPath -Label 'Android SDK（platform-tools）' -Child 'platform-tools' -Candidates @(
  $env:ANDROID_HOME,
  $env:ANDROID_SDK_ROOT,
  $localPropsSdk,
  $LocalSdk,
  (Join-Path $env:LOCALAPPDATA 'Android\Sdk'),
  'C:\Android\Sdk'
)

$env:JAVA_HOME = $javaHome
$env:ANDROID_HOME = $sdkRoot
$env:ANDROID_SDK_ROOT = $sdkRoot
$env:PATH = "$javaHome\bin;$sdkRoot\platform-tools;$env:PATH"

$version = (Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
Write-Host "[android] 版本 $version"
Write-Host "[android] JDK = $javaHome"
Write-Host "[android] SDK = $sdkRoot"

$webIndex = Join-Path $projectRoot 'android\app\src\main\assets\public\index.html'
if (-not (Test-Path -LiteralPath $webIndex)) {
  throw 'android/app/src/main/assets/public 为空，请先执行 npx cap sync android'
}

$stampFile = Join-Path $projectRoot 'android\local.properties'
if (-not (Test-Path -LiteralPath $stampFile)) {
  $escaped = $sdkRoot -replace '\\', '\\'
  [System.IO.File]::WriteAllText($stampFile, "sdk.dir=$escaped`n", (New-Object System.Text.UTF8Encoding($false)))
}

Write-Host '[android] gradle assembleRelease ...'
Push-Location -LiteralPath (Join-Path $projectRoot 'android')
try {
  # 本机已解压 Gradle 时直接用（避免每次走 wrapper 下载 130MB 发行版）；
  # 换机器没有该目录则回退 gradlew（wrapper 已指向国内腾讯云镜像）
  $localGradle = if ($LocalGradle) { $LocalGradle } else { '' }
  $gradleExe = if (Test-Path -LiteralPath $localGradle) { $localGradle } else { '.\gradlew.bat' }

  # 项目目录改名/移动后，旧路径启动的 Gradle 进程可能还占着 ~/.gradle 缓存锁，
  # 表现为构建几秒内失败（Timeout waiting to lock / 文件被另一进程占用）。
  # 这种情况停掉残留守护进程后重试一次即可，不让用户手工清缓存。
  $runGradle = {
    $lines = & $gradleExe assembleRelease --no-daemon 2>&1 | Tee-Object -Variable gradleOut
    return @{ Code = $LASTEXITCODE; Text = (($gradleOut | ForEach-Object { "$_" }) -join "`n") }
  }

  $result = & $runGradle
  if ($result.Code -ne 0 -and $result.Text -match 'Timeout waiting to lock|could not be locked|in use by another Gradle instance|being used by another process') {
    Write-Host '[android] Gradle 缓存被残留进程占用，停止旧守护进程后重试一次 ...'
    & $gradleExe --stop 2>&1 | Out-Null
    Start-Sleep -Seconds 2
    $result = & $runGradle
  }
  if ($result.Code -ne 0) { throw "gradle assembleRelease 失败（exit $($result.Code)）" }
} finally {
  Pop-Location
}

$apk = Join-Path $projectRoot 'android\app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Path -LiteralPath $apk)) { throw "未生成 APK：$apk" }

$outDir = Join-Path $projectRoot 'release\android'
if (-not (Test-Path -LiteralPath $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }
$outFile = Join-Path $outDir ("班知了-$version.apk")
Copy-Item -LiteralPath $apk -Destination $outFile -Force

# 用 aapt2 做静态校验（包名 / 版本 / SDK）
$aapt2 = Get-ChildItem -LiteralPath (Join-Path $sdkRoot 'build-tools') -Filter 'aapt2.exe' -Recurse -ErrorAction SilentlyContinue |
  Sort-Object { [version]($_.Directory.Name) } -Descending | Select-Object -First 1
$info = $null
if ($aapt2) {
  $dump = & $aapt2.FullName dump badging $outFile 2>&1
  $pkgLine = $dump | Where-Object { $_ -like 'package:*' } | Select-Object -First 1
  Write-Host "[android] $pkgLine"
}

$size = (Get-Item -LiteralPath $outFile).Length
Write-Host ("[android] 完成：{0}（{1:N1} MB）" -f $outFile, ($size / 1MB))
