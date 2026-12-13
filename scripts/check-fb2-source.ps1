[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$fixturePath = Join-Path $repoRoot '.tmp/fb2-gate.fb2'
$importsRoot = Join-Path $repoRoot '.tmp/fb2-gate-imports'
$expectedFixtureSha256 = '155225e7aa977574c5f75559f58ad121004bf714b91e10caeacd774da5550186'

. (Join-Path $PSScriptRoot 'Import-AthaEnvironment.ps1') -RepoRoot $repoRoot
$cargoPath = $env:ATHA_CARGO

function Invoke-CheckedCargo {
    param([string[]] $Arguments, [string] $Failure)

    & $cargoPath @Arguments
    if ($LASTEXITCODE -ne 0) { throw $Failure }
}

function Invoke-Checked {
    param([string] $FilePath, [string[]] $Arguments, [string] $Failure)

    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) { throw $Failure }
}

Push-Location $repoRoot
try {
    foreach ($path in @($fixturePath, $importsRoot)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
    }
    Invoke-Checked 'node' @('--test', 'reader/web/reader-state.test.mjs') 'Reading statistics tests failed.'
    Invoke-CheckedCargo @('fmt', '--all', '--check') 'FB2 formatting check failed.'
    Invoke-CheckedCargo @('clippy', '--package', 'atha-backend', '--test', 'fb2_import', '--locked', '--', '-D', 'warnings') 'FB2 clippy check failed.'
    Invoke-CheckedCargo @('test', '--package', 'atha-backend', '--test', 'fb2_import', '--locked') 'FB2 Rust tests failed.'
    Invoke-CheckedCargo @(
        'test', '--locked', '-p', 'atha-backend', '--test', 'fb2_import',
        'writes_fb2_gate_fixture', '--', '--ignored', '--exact'
    ) 'FB2 fixture generation failed.'
    $fixtureSha256 = (Get-FileHash -LiteralPath $fixturePath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($fixtureSha256 -ne $expectedFixtureSha256) {
        throw "Unexpected FB2 fixture SHA-256: $fixtureSha256"
    }
    $bookRoots = @(Get-ChildItem -LiteralPath $importsRoot -Directory)
    if ($bookRoots.Count -ne 1) { throw 'FB2 gate must prepare exactly one content root.' }
    $manifest = Get-Content -LiteralPath (Join-Path $bookRoots[0].FullName '.atha-reader.json') -Raw | ConvertFrom-Json
    if ($manifest.schema -ne 1 -or $manifest.contentVersion -ne $bookRoots[0].Name) {
        throw 'Prepared FB2 manifest identity does not match its content root.'
    }
    if ($manifest.sections.Count -ne 4 -or $manifest.resources.Count -ne 1 -or $manifest.toc.Count -ne 3) {
        throw "Unexpected FB2 import shape: sections=$($manifest.sections.Count) resources=$($manifest.resources.Count) toc=$($manifest.toc.Count)."
    }
    $chapter = Get-Content -LiteralPath (Join-Path $bookRoots[0].FullName '.atha-fb2/section-0002.xhtml') -Raw
    foreach ($token in @('正文', 'section-0004.xhtml#note-1', 'images/image-0001.png')) {
        if (-not $chapter.Contains($token, [StringComparison]::Ordinal)) {
            throw 'Prepared FB2 chapter is missing an expected projected token.'
        }
    }

    $sourceEvidence = [pscustomobject]@{
        fixture_sha256 = $fixtureSha256
        content_version = $manifest.contentVersion
        gate_sha256 = (Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant()
        sections = $manifest.sections.Count
        resources = $manifest.resources.Count
        toc_items = $manifest.toc.Count
        evidence = 'local bounded importer'
    }
    $sourceEvidence | Format-List
}
finally {
    Pop-Location
    foreach ($path in @($fixturePath, $importsRoot)) {
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
    }
}
