# Description: Verify one group of Atha backend Rust tests on Windows.

[CmdletBinding()]
param([string]$TestTarget)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($TestTarget) -or $TestTarget.StartsWith('-')) {
    throw 'Use -TestTarget to name a backend integration test target.'
}

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$manifestPath = Join-Path $repoRoot 'Cargo.toml'
. (Join-Path $PSScriptRoot 'Import-AthaEnvironment.ps1') -RepoRoot $repoRoot
$cargoPath = $env:ATHA_CARGO

& $cargoPath fmt --manifest-path $manifestPath --all --check
if ($LASTEXITCODE -ne 0) { throw 'Backend formatting check failed.' }

& $cargoPath clippy --manifest-path $manifestPath --package atha-backend --test $TestTarget --locked -- -D warnings
if ($LASTEXITCODE -ne 0) { throw 'Backend clippy check failed.' }

& $cargoPath test --manifest-path $manifestPath --package atha-backend --test $TestTarget --locked
if ($LASTEXITCODE -ne 0) { throw 'Backend test check failed.' }

$previousRustdocFlags = $env:RUSTDOCFLAGS
try {
    $env:RUSTDOCFLAGS = '-D warnings'
    & $cargoPath doc --manifest-path $manifestPath --package atha-backend --no-deps --locked
    $docExitCode = $LASTEXITCODE
} finally {
    $env:RUSTDOCFLAGS = $previousRustdocFlags
}
if ($docExitCode -ne 0) { throw 'Backend documentation check failed.' }
