$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {}

$Repo = 'dreamsliu/antigravity-higgsfield-studio'
$FallbackUrl = "https://github.com/$Repo/releases/download/v1.0.0/higgsfield-studio-v1.0.0.zip"
$PluginsDir = Join-Path $env:USERPROFILE '.gemini\config\plugins'
$TargetDir = Join-Path $PluginsDir 'higgsfield-studio'
$TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("hf-studio-install-" + [System.Guid]::NewGuid().ToString('N').Substring(0, 8))

try {
  Write-Host 'Installing Higgsfield Studio for Antigravity...' -ForegroundColor Cyan

  $ZipUrl = $null
  try {
    $Release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -TimeoutSec 8 -ErrorAction Stop
    $Asset = $Release.assets | Where-Object { $_.name -like '*.zip' } | Select-Object -First 1
    if ($Asset -and $Asset.browser_download_url) {
      $ZipUrl = $Asset.browser_download_url
    }
  } catch {}
  if (-not $ZipUrl) {
    $ZipUrl = $FallbackUrl
  }

  New-Item -ItemType Directory -Force -Path $TmpDir, $PluginsDir | Out-Null
  $ZipPath = Join-Path $TmpDir 'plugin.zip'
  $ExtractDir = Join-Path $TmpDir 'extract'

  Write-Host "Downloading: $ZipUrl"
  Invoke-WebRequest -Uri $ZipUrl -OutFile $ZipPath -UseBasicParsing

  Expand-Archive -Path $ZipPath -DestinationPath $ExtractDir -Force
  $SrcDir = Join-Path $ExtractDir 'higgsfield-studio'
  if (-not (Test-Path (Join-Path $SrcDir 'plugin.json'))) {
    throw 'Invalid package layout: missing higgsfield-studio/plugin.json'
  }

  # Preserve user data across upgrades
  $SavedData = Join-Path $TmpDir 'preserved_data'
  $ExistingData = Join-Path $TargetDir '.data'
  if (Test-Path $ExistingData) {
    Move-Item -Path $ExistingData -Destination $SavedData -Force
  }
  if (Test-Path $TargetDir) {
    Remove-Item -Path $TargetDir -Recurse -Force
  }
  Move-Item -Path $SrcDir -Destination $TargetDir -Force
  if (Test-Path $SavedData) {
    Move-Item -Path $SavedData -Destination (Join-Path $TargetDir '.data') -Force
  }

  foreach ($req in @('plugin.json', 'mcp_config.json', 'dist\index.html', 'server\bundle.mjs')) {
    if (-not (Test-Path (Join-Path $TargetDir $req))) {
      throw "Missing required file after install: $req"
    }
  }

  $AgyCmd = Get-Command agy -ErrorAction SilentlyContinue
  $AgyBin = if ($AgyCmd) { $AgyCmd.Source } else { Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe' }
  if ($AgyBin -and (Test-Path $AgyBin)) {
    try { & $AgyBin plugin validate $TargetDir --strict } catch {}
  }

  Write-Host ''
  Write-Host "Installed to: $TargetDir" -ForegroundColor Green
  Write-Host 'Next steps:'
  Write-Host '  1. Ensure the official Higgsfield plugin is installed & signed in (Plugins Manager).'
  Write-Host "  2. Restart/refresh Antigravity and open '+' -> 'Higgsfield Studio'."
  Write-Host ''
  Write-Host "安装完成！请确保已在插件市场登录官方 Higgsfield 插件，重启 Antigravity 后在对话右侧 '+' -> 'Higgsfield Studio' 打开即可。" -ForegroundColor Green
}
finally {
  if (Test-Path $TmpDir) {
    Remove-Item -Path $TmpDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
