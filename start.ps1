<#
  一键启动：游戏检查 -> 停旧桥 -> 构建 -> 同步产物 -> 起桥 -> 控制台 -> 开页面

  用法：
    .\start.ps1              完整流程（含构建）
    .\start.ps1 -SkipBuild   跳过构建（没改桥代码时快很多）
    .\start.ps1 -NoBrowser   不自动打开控制台页面
  也可以直接双击 start.cmd。
#>
param(
  [switch]$SkipBuild,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'

$Root      = Split-Path -Parent $MyInvocation.MyCommand.Path
$BridgeDir = 'D:\makemod\sthes2\tools\GameBridge'
$RunDir    = Join-Path $env:TEMP 'gbrun'
$BridgeUrl = 'http://127.0.0.1:5587'
$UiUrl     = 'http://127.0.0.1:5590/'
$GameNames = @('SlayTheSpire2')

function Say([string]$msg, [string]$color = 'Cyan') { Write-Host "[启动] $msg" -ForegroundColor $color }

# --- 1) 先确认游戏已启动（桥只在自身启动时附加游戏，顺序不能反）---
while (-not (Get-Process -Name $GameNames -ErrorAction SilentlyContinue)) {
  Say '还没检测到游戏进程 SlayTheSpire2。请先打开游戏，进入主菜单后按 Enter 继续（输入 q 退出）' 'Yellow'
  $answer = Read-Host
  if ($answer -eq 'q') { exit 1 }
}
$game = Get-Process -Name $GameNames | Select-Object -First 1
Say "游戏已在运行（PID $($game.Id)）"

# --- 2) 停掉旧桥：游戏重启后桥必须重启，否则 /api/status 永远 found:false ---
$old = Get-Process GameBridge -ErrorAction SilentlyContinue
if ($old) {
  $oldIds = ($old | ForEach-Object { $_.Id }) -join ','
  Say "停止旧桥（PID $oldIds）"
  $old | Stop-Process -Force
  Start-Sleep -Milliseconds 800
}

# --- 3) 构建 ---
if (-not $SkipBuild) {
  Say '构建 GameBridge（dotnet build -c Debug）'
  & dotnet build (Join-Path $BridgeDir 'GameBridge.csproj') -c Debug -v minimal --nologo
  if ($LASTEXITCODE -ne 0) { Say '构建失败，请查看上面的报错' 'Red'; exit 1 }
}

$bin = Join-Path $BridgeDir 'bin\Debug\net10.0-windows'
if (-not (Test-Path $bin)) { Say "找不到构建产物：$bin" 'Red'; exit 1 }

# --- 4) 整目录同步到 %TEMP%\gbrun 再启动（缺 runtimeconfig 会直接崩）---
Say "同步产物到 $RunDir"
if (Test-Path $RunDir) { Remove-Item $RunDir -Recurse -Force }
New-Item -ItemType Directory -Path $RunDir | Out-Null
Copy-Item (Join-Path $bin '*') $RunDir -Recurse -Force

Say '启动桥（serve --lang zhs）'
# 用 Win32_Process.Create 启动，桥不挂在当前终端/脚本进程树下，关掉窗口也不会被带走
$exe = Join-Path $RunDir 'GameBridge.exe'
$spawn = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
  CommandLine      = "`"$exe`" serve --lang zhs"
  CurrentDirectory = $RunDir
}
if ($spawn.ReturnValue -ne 0) { Say "启动桥失败（Win32_Process 返回 $($spawn.ReturnValue)）" 'Red'; exit 1 }
Say "桥进程 PID $($spawn.ProcessId)"

# --- 5) 等桥附加到游戏窗口 ---
$deadline = (Get-Date).AddSeconds(40)
$status   = $null
$attached = $false
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 600
  try { $status = Invoke-RestMethod "$BridgeUrl/api/status" -TimeoutSec 2 } catch { continue }
  if ($status.found -eq $true) { $attached = $true; break }
}
if (-not $attached) {
  Say '桥已启动但没能附加到游戏窗口。请确认游戏已进入主菜单（不是启动器），然后重跑本脚本' 'Red'
  exit 1
}
Say "桥已附加：游戏 PID $($status.pid)，窗口 $($status.hwnd)，客户区 $($status.client.w)x$($status.client.h)"

# --- 6) 控制台（已在跑就复用）---
$uiAlive = $false
try { $null = Invoke-WebRequest $UiUrl -UseBasicParsing -TimeoutSec 2; $uiAlive = $true } catch { }
if ($uiAlive) {
  Say '控制台已在运行，直接复用'
} else {
  Say '启动控制台（node src/server.ts）'
  Start-Process -FilePath (Get-Command node).Source -ArgumentList 'src/server.ts' -WorkingDirectory $Root | Out-Null
  $uiDeadline = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $uiDeadline) {
    Start-Sleep -Milliseconds 500
    try { $null = Invoke-WebRequest $UiUrl -UseBasicParsing -TimeoutSec 2; $uiAlive = $true; break } catch { }
  }
  if (-not $uiAlive) { Say '控制台没起来，请手动在项目目录运行 node src/server.ts' 'Red'; exit 1 }
}

if (-not $NoBrowser) { Start-Process $UiUrl }

Say ''
Say "全部就绪：$UiUrl （页面上点『启动』开始对局）" 'Green'
