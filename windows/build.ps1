# Builds Olaimark for Windows. Run from a PowerShell prompt, with the .NET 10 SDK installed:
#   ./windows/build.ps1            checks, then builds windows/out/<arch>/Olaimark.exe
#   ./windows/build.ps1 -Arch arm64
param([string]$Arch = "x64")
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "▸ Checking encryption and saving on this PC…"
dotnet run --project Olaimark.Check -c Release
if ($LASTEXITCODE -ne 0) { throw "The checks failed, so nothing was built." }

Write-Host "▸ Building Olaimark for $Arch…"
dotnet publish Olaimark/Olaimark.csproj -c Release -r "win-$Arch" --self-contained true `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true `
  -p:DebugType=none -o "out/$Arch"
if ($LASTEXITCODE -ne 0) { throw "The build failed." }
Write-Host "✓ Built windows/out/$Arch/Olaimark.exe"
