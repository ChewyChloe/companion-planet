# Builds the Windows installer natively on Windows (no Wine), from a copy of the project.
# Usage (Windows PowerShell): .\scripts\package-win.ps1 -Source <project path> [-Dest <build copy>]
param(
  [Parameter(Mandatory = $true)][string]$Source,
  [string]$Dest = (Join-Path $env:LOCALAPPDATA "companion-planet-build")
)
$ErrorActionPreference = "Stop"

function Fail([string]$message) {
  Write-Host "package-win: $message" -ForegroundColor Red
  exit 1
}

if (-not (Test-Path (Join-Path $Source "package.json"))) { Fail "no package.json in $Source" }
New-Item -ItemType Directory -Force -Path $Dest | Out-Null

# Mirror sources. Excluded directories are neither copied nor purged, so node_modules stays warm.
$excludeDirs = @("node_modules", "dist", "release", "artifacts", "test-results", "test-results-electron",
  "test-results-mobile", "test-results-design", "playwright-report", "playwright-report-electron", ".git")
$excludeFiles = @("*.blend", "*.zip", "*.wav", "*.npz", ".env")
Write-Host "package-win: copying $Source -> $Dest"
& robocopy $Source $Dest /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:1 /XD @excludeDirs /XF @excludeFiles | Out-Host
if ($LASTEXITCODE -ge 8) { Fail "robocopy failed with code $LASTEXITCODE" }

Set-Location $Dest
$lockHash = (Get-FileHash (Join-Path $Dest "package-lock.json") -Algorithm SHA256).Hash
$hashFile = Join-Path $Dest ".lock-hash"
$installed = (Test-Path $hashFile) -and (Test-Path (Join-Path $Dest "node_modules")) -and
  ((Get-Content $hashFile -Raw).Trim() -eq $lockHash)
if (-not $installed) {
  Write-Host "package-win: npm ci"
  & npm ci
  if ($LASTEXITCODE -ne 0) { Fail "npm ci failed" }
  Set-Content -Path $hashFile -Value $lockHash -NoNewline
} else {
  Write-Host "package-win: dependencies unchanged, skipping npm ci"
}

if (Test-Path (Join-Path $Dest "release")) { Remove-Item -Recurse -Force (Join-Path $Dest "release") }
& npm run build
if ($LASTEXITCODE -ne 0) { Fail "vite build failed" }
& npx electron-builder --win nsis --x64
if ($LASTEXITCODE -ne 0) { Fail "electron-builder failed" }

$koffi = Join-Path $Dest "release\win-unpacked\resources\app.asar.unpacked\node_modules\@koromix\koffi-win32-x64\win32_x64\koffi.node"
if (-not (Test-Path $koffi)) { Fail "koffi Windows binary missing from the package (app allow-list needs it): $koffi" }
$setup = Get-ChildItem (Join-Path $Dest "release") -Filter "Companion-Planet-Setup-*.exe" | Select-Object -First 1
if (-not $setup) { Fail "installer not produced" }
if ($setup.Length -lt 50MB) { Fail "installer is only $($setup.Length) bytes; the payload is missing" }

$out = Join-Path $Source "release"
New-Item -ItemType Directory -Force -Path $out | Out-Null
Copy-Item $setup.FullName $out -Force
$blockmap = "$($setup.FullName).blockmap"
if (Test-Path $blockmap) { Copy-Item $blockmap $out -Force }
$hash = (Get-FileHash $setup.FullName -Algorithm SHA256).Hash
Write-Host ("package-win: {0} ({1:N0} MB)" -f $setup.Name, ($setup.Length / 1MB))
Write-Host "package-win: SHA-256 $hash"
Write-Host "package-win: unpacked app at $(Join-Path $Dest 'release\win-unpacked')"
exit 0
