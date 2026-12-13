[CmdletBinding()]
param(
    [ValidateRange(1, 100)]
    [int]$BenchmarkRuns = 10
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ordinaryP95LimitMs = 468
$ordinaryRssLimitKiB = 51216
$dictionaryP95LimitMs = 2000
$dictionaryRssLimitKiB = 131072

. (Join-Path $PSScriptRoot 'Import-AthaEnvironment.ps1') -RepoRoot $repoRoot
$cargoPath = $env:ATHA_CARGO

function Invoke-Checked {
    param([string]$FilePath, [string[]]$Arguments, [string]$Failure)

    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) { throw $Failure }
}

function Get-Median {
    param([double[]]$Values)

    $sorted = @($Values | Sort-Object)
    $middle = [int][Math]::Floor($sorted.Count / 2)
    if ($sorted.Count % 2) { return $sorted[$middle] }
    ($sorted[$middle - 1] + $sorted[$middle]) / 2
}

function Invoke-ReleaseBenchmark {
    param(
        [string]$Binary,
        [string]$Test,
        [string]$Label,
        [int]$Runs,
        [double]$P95LimitMs,
        [long]$RssLimitKiB
    )

    if (-not $IsLinux) { throw 'Kindle RSS benchmark requires Linux.' }
    Invoke-Checked $Binary @($Test, '--ignored', '--exact') "$Label benchmark warm-up failed."
    $durations = [Collections.Generic.List[double]]::new()
    $rssValues = [Collections.Generic.List[long]]::new()
    for ($index = 1; $index -le $Runs; $index++) {
        $start = [Diagnostics.ProcessStartInfo]::new($Binary)
        $start.UseShellExecute = $false
        foreach ($argument in @($Test, '--ignored', '--exact')) { $start.ArgumentList.Add($argument) }
        $process = [Diagnostics.Process]::new()
        $process.StartInfo = $start
        $watch = [Diagnostics.Stopwatch]::StartNew()
        if (-not $process.Start()) { throw "$Label benchmark run $index did not start." }
        $peakRss = 0L
        do {
            try {
                $process.Refresh()
                $peakRss = [Math]::Max($peakRss, $process.WorkingSet64)
            }
            catch { }
        } while (-not $process.WaitForExit(1))
        $watch.Stop()
        if ($process.ExitCode -ne 0) { throw "$Label benchmark run $index failed." }
        $durations.Add($watch.Elapsed.TotalMilliseconds)
        $rssValues.Add([long][Math]::Ceiling($peakRss / 1KB))
        $process.Dispose()
    }
    $ordered = @($durations | Sort-Object)
    $p95 = $ordered[[Math]::Ceiling($Runs * 0.95) - 1]
    $rssP95 = (@($rssValues | Sort-Object))[[Math]::Ceiling($Runs * 0.95) - 1]
    if ($p95 -gt $P95LimitMs -or $rssP95 -gt $RssLimitKiB) {
        throw "$Label benchmark exceeded its accepted P95 budget: $([Math]::Round($p95, 1)) ms, $rssP95 KiB."
    }
    [pscustomobject]@{
        sample = $Label
        runs = $Runs
        median_ms = [Math]::Round((Get-Median $durations), 1)
        p95_ms = [Math]::Round($p95, 1)
        peak_rss_p95_kib = $rssP95
        failures = 0
    }
}

Push-Location $repoRoot
try {
    Invoke-Checked $cargoPath @('fmt', '--all', '--check') 'Kindle formatting check failed.'
    Invoke-Checked $cargoPath @('test', '--locked', '-p', 'atha-backend', '--test', 'kindle_import') 'Kindle importer tests failed.'
    Invoke-Checked $cargoPath @('test', '--release', '--locked', '-p', 'atha-backend', '--test', 'kindle_import', '--no-run') 'Kindle release test build failed.'
    $testBinary = Get-ChildItem -LiteralPath (Join-Path $repoRoot 'target/release/deps') -File |
        Where-Object { $_.Name -match '^kindle_import-[0-9a-f]+$' } |
        Sort-Object LastWriteTimeUtc |
        Select-Object -Last 1
    if (-not $testBinary) { throw 'Could not locate the Kindle release test binary.' }

    Invoke-ReleaseBenchmark -Binary $testBinary.FullName -Test 'imports_private_kf8_samples' -Label 'ordinary' -Runs $BenchmarkRuns -P95LimitMs $ordinaryP95LimitMs -RssLimitKiB $ordinaryRssLimitKiB | Format-List
    Invoke-ReleaseBenchmark -Binary $testBinary.FullName -Test 'rejects_private_dictionary_before_expansion' -Label 'dictionary' -Runs $BenchmarkRuns -P95LimitMs $dictionaryP95LimitMs -RssLimitKiB $dictionaryRssLimitKiB | Format-List
}
finally {
    Pop-Location
}
