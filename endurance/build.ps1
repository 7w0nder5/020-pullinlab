param(
  [string]$Compiler = 'D:\C++\x86_64-8.1.0-release-posix-seh-rt_v6-rev0\mingw64\bin\g++.exe'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $PSScriptRoot 'controller_endurance.cpp'
$outDir = Join-Path $root 'out\endurance'
$exe = Join-Path $PSScriptRoot 'controller_endurance.exe'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
if (-not (Test-Path -LiteralPath $Compiler -PathType Leaf)) {
  throw "Compiler not found: $Compiler"
}
$version = (& $Compiler --version | Select-Object -First 1)
& $Compiler '-std=c++17' '-O3' '-DNDEBUG' '-Wall' '-Wextra' '-Wpedantic' '-pthread' $src '-lpsapi' '-o' $exe
if ($LASTEXITCODE -ne 0) { throw "C++ compilation failed with exit code $LASTEXITCODE" }
$sourceSha = (Get-FileHash -Algorithm SHA256 -LiteralPath $src).Hash.ToLowerInvariant()
$exeSha = (Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash.ToLowerInvariant()
$record = [ordered]@{
  schema = 1
  source = 'endurance/controller_endurance.cpp'
  sourceSha256 = $sourceSha
  executable = 'endurance/controller_endurance.exe'
  executableSha256 = $exeSha
  compilerPath = $Compiler
  compilerVersion = $version
  flags = @('-std=c++17','-O3','-DNDEBUG','-Wall','-Wextra','-Wpedantic','-pthread','-lpsapi')
  builtUtc = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
}
$record | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $outDir 'build.json') -Encoding UTF8
$record | ConvertTo-Json -Depth 4
