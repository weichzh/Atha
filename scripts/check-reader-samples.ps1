[CmdletBinding()]
param(
    [string]$SampleId,
    [string]$Manifest = 'reader/samples.json'
)

$ErrorActionPreference = 'Stop'
if ($SampleId -cnotmatch '^[a-z0-9]+(?:-[a-z0-9]+)*$') {
    throw 'Choose -SampleId from the reader sample manifest.'
}
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$manifestPath = (Resolve-Path -LiteralPath ([IO.Path]::GetFullPath($Manifest, $repoRoot))).Path
$samples = @(Get-Content -LiteralPath $manifestPath -Raw -Encoding utf8 |
    ConvertFrom-Json | Where-Object id -CEQ $SampleId)
if ($samples.Count -ne 1) { throw 'SampleId must identify exactly one entry in the reader sample manifest.' }
if (-not $IsWindows) { throw 'The reader sample check requires Windows.' }

. (Join-Path $PSScriptRoot 'Import-AthaEnvironment.ps1') -RepoRoot $repoRoot
$cargoPath = $env:ATHA_CARGO
$hostPath = Join-Path $repoRoot 'target/debug/atha-reader-host.exe'

function Invoke-Checked {
    param(
        [string]$FilePath,
        [string[]]$Arguments
    )

    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$FilePath failed with exit code $LASTEXITCODE."
    }
}

function Invoke-ReaderHost {
    param(
        [string]$BookRoot,
        [object]$Sample,
        [ValidateSet('write', 'read')]
        [string]$StateProbe
    )

    $startInfo = [Diagnostics.ProcessStartInfo]::new($hostPath)
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $source = if ($Sample.manifest) {
        @('--manifest', [string]$Sample.manifest)
    }
    else {
        @('--entry', [string]$Sample.entry)
    }
    $probeArguments = if ($StateProbe) { @('--state-probe', $StateProbe) } else { @() }
    foreach ($argument in @('--book-root', $BookRoot) + $source + @('--verify-sample') + $probeArguments) {
        [void]$startInfo.ArgumentList.Add($argument)
    }
    $process = [Diagnostics.Process]::Start($startInfo)
    if (-not $process.WaitForExit(60000)) {
        $process.Kill($true)
        $process.WaitForExit()
        throw 'Reader host timed out.'
    }
    if ($process.ExitCode -ne 0) {
        throw "Reader host failed with exit code $($process.ExitCode)."
    }
}

Push-Location $repoRoot
try {
    Invoke-Checked $cargoPath @('build', '--manifest-path', 'Cargo.toml', '--package', 'atha-reader-host', '--locked')

    foreach ($sample in $samples) {
        Write-Host "Validating $($sample.id)..."
        if ($sample.source) {
            $sourcePath = (Resolve-Path (Join-Path $repoRoot $sample.source)).Path
            $outputName = Split-Path ([string]$sample.root) -Leaf
            $exportArguments = @('scripts/export_reader_sample.py', '--epub', $sourcePath, '--output', $outputName)
            foreach ($entry in @($sample.exportEntries)) {
                $exportArguments += @('--entry', [string]$entry)
            }
            Invoke-Checked 'python3' $exportArguments
        }
        $bookRoot = (Resolve-Path (Join-Path $repoRoot $sample.root)).Path
        $expectedSections = if ($sample.expectedSections) { [int]$sample.expectedSections } else { 1 }
        if ($sample.manifest) {
            $bookManifest = Get-Content -LiteralPath (Join-Path $bookRoot $sample.manifest) -Raw -Encoding utf8 | ConvertFrom-Json
            if ($bookManifest.contentVersion -ne $sample.contentVersion -or @($bookManifest.sections).Count -ne $expectedSections) {
                throw "$($sample.id) manifest does not match the configured source."
            }
            $manifestEntries = @($bookManifest.sections | ForEach-Object { [string]$_.href })
            if (($manifestEntries -join [char]0) -ne (@($sample.exportEntries) -join [char]0)) {
                throw "$($sample.id) manifest section order changed."
            }
            for ($sectionIndex = 0; $sectionIndex -lt $manifestEntries.Count; $sectionIndex++) {
                $sectionSource = Get-Content -LiteralPath (Join-Path $bookRoot ($manifestEntries[$sectionIndex] -replace '/', [IO.Path]::DirectorySeparatorChar)) -Raw -Encoding utf8
                if (-not $sectionSource.Contains([string]$sample.sectionContains[$sectionIndex])) {
                    throw "$($sample.id) section $sectionIndex has unexpected content."
                }
            }
        }
        $entryPath = Join-Path $bookRoot ($sample.entry -replace '/', [IO.Path]::DirectorySeparatorChar)
        $source = Get-Content -LiteralPath $entryPath -Raw -Encoding utf8
        if (-not $source.Contains([string]$sample.contains)) {
            throw "$($sample.id) is missing its expected boundary text."
        }
        foreach ($excluded in @($sample.excludes)) {
            if ($source.Contains([string]$excluded)) {
                throw "$($sample.id) contains excluded boundary text: $excluded"
            }
        }
        $formulaSelectorCount = [regex]::Matches($source, 'math-(?:inline|display)').Count
        if ($sample.requireFormulas -and $formulaSelectorCount -eq 0) {
            throw "$($sample.id) contains no formula selectors."
        }
        if (-not $sample.requireFormulas -and $formulaSelectorCount -ne 0) {
            throw "$($sample.id) unexpectedly contains formula selectors."
        }
        if ($sample.requireCodeBlock -and $source -notmatch '(?s)<pre\b[^>]*>.*?<code\b') {
            throw "$($sample.id) contains no code block."
        }

        Invoke-ReaderHost $bookRoot $sample
        if ($sample.id -eq 'math-history-r1') {
            Write-Host '  Verifying WebView2 state across host processes...'
            Invoke-ReaderHost -BookRoot $bookRoot -Sample $sample -StateProbe write
            Invoke-ReaderHost -BookRoot $bookRoot -Sample $sample -StateProbe read
        }
        [pscustomobject]@{ sample = $sample.id; host = 'pass' } | Format-Table -AutoSize
    }
}
finally {
    Pop-Location
}
