# Exercise PowerShell preflight and route dispatch on Linux without host, GUI, or private fixtures.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
function Assert-That([bool]$Condition, [string]$Failure) {
    if (-not $Condition) { throw $Failure }
}

function Read-Ast([string]$Name) {
    $errors = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile(
        (Join-Path $root "scripts/$Name.ps1"), [ref]$null, [ref]$errors
    )
    Assert-That (-not $errors) "$Name has PowerShell syntax errors."
    $ast
}
$gate = Read-Ast 'check-reader-gate'
foreach ($name in @('check-reader-samples', 'check-dictionary-source', 'check-fb2-source')) {
    [void](Read-Ast $name)
}

# Run the actual dispatch function with one stub boundary per oracle.
$router = $gate.Find({ param($node)
    $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Invoke-ReaderScenario'
}, $false)
. ([scriptblock]::Create($router.Extent.Text))
$trace = [Collections.Generic.List[string]]::new()
function Invoke-Checked([string]$FilePath, [string[]]$Arguments) { $trace.Add("$FilePath $($Arguments -join ' ')") }
function Initialize-LargeBook { $trace.Add('export'); [pscustomobject]@{ sections = 173 } }
function Build-WindowsReaderHost { $trace.Add('build-host') }
function Test-LargeBookSearch([int]$Port) { $trace.Add("search:$Port") }
function Measure-LargeBookHost { $trace.Add('sample-memory'); [pscustomobject]@{ peak_mib = 64; peak_processes = 2; samples = 5 } }
function Test-CrashRecovery { $trace.Add('recovery') }
$SampleId = 'logic-1-2'
$BasePort = 21321
$largeRoot = 'stub-large'
foreach ($entry in @(
    @('Sample', 'pwsh -NoProfile -File scripts/check-reader-samples.ps1 -SampleId logic-1-2 -BasePort 21321'),
    @('Search', 'export|search:21321'),
    @('Memory', 'export|build-host|sample-memory|sample-memory|sample-memory'),
    @('Recovery', 'export|build-host|recovery'),
    @('Performance', 'export|pwsh -NoProfile -File scripts/check-reader-slice.ps1 -BookRoot stub-large -Entry EPUB/text/ch012.xhtml -BenchmarkOnly')
)) {
    $trace.Clear()
    $Scenario = $entry[0]
    Invoke-ReaderScenario | Out-Null
    Assert-That (($trace -join '|') -ceq $entry[1]) "$Scenario reached the wrong oracle."
}

$fixture = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("atha-cli-" + [guid]::NewGuid()))
$oldPath = $env:PATH
try {
    $paths = @('scripts', 'reader', 'bin') | ForEach-Object {
        [void](New-Item -ItemType Directory -Path (Join-Path $fixture $_))
    }
    foreach ($name in @('check-reader-gate', 'check-reader-samples', 'check-dictionary-source')) {
        Copy-Item -LiteralPath (Join-Path $root "scripts/$name.ps1") -Destination "$fixture/scripts/"
    }
    Copy-Item -LiteralPath (Join-Path $root 'reader/samples.json') -Destination "$fixture/reader/"
    Set-Content -LiteralPath "$fixture/scripts/Import-AthaEnvironment.ps1" -Value "throw 'TOOLCHAIN-SENTINEL'"
    Set-Content -LiteralPath "$fixture/scripts/check-reader-linux.sh" -Value '# stub target'
    Set-Content -LiteralPath "$fixture/bin/bash" -Value @'
#!/bin/sh
printf '%s\n' "$@" >"$ATHA_ROUTE_TRACE"
printf '{"scenario":"dictionary"}\n'
exit "${ATHA_ROUTE_EXIT:-0}"
'@
    & chmod +x "$fixture/bin/bash"
    $env:PATH = "$fixture/bin" + [IO.Path]::PathSeparator + $env:PATH
    $env:ATHA_ROUTE_TRACE = "$fixture/calls"
    $env:POWERSHELL_TELEMETRY_OPTOUT = '1'

    function Check-Rejection([string]$Name, [string]$Message, [string[]]$Arguments = @()) {
        $output = & pwsh -NoProfile -NonInteractive -File "$fixture/scripts/$Name.ps1" @Arguments 2>&1 | Out-String
        Assert-That ($LASTEXITCODE -ne 0 -and $output -match $Message) "Unexpected $Name rejection: $output"
        Assert-That ($output -notmatch 'TOOLCHAIN-SENTINEL|PRIVATE-FIXTURE') "$Name touched the toolchain or exposed a fixture name."
        Assert-That (-not (Test-Path "$fixture/.tmp") -and -not (Test-Path "$fixture/calls")) "$Name performed work before rejecting."
    }

    Check-Rejection 'check-reader-gate' 'Choose -Scenario'
    Check-Rejection 'check-reader-gate' 'ValidateSet|does not belong to the set' @('-Scenario', 'All')
    Check-Rejection 'check-reader-gate' 'Sample requires -SampleId' @('-Scenario', 'Sample')
    Check-Rejection 'check-reader-gate' 'exactly one entry' @('-Scenario', 'Sample', '-SampleId', 'unknown-sample')
    Check-Rejection 'check-reader-gate' 'only valid with Sample' @('-Scenario', 'Memory', '-SampleId', 'logic-1-2')
    Check-Rejection 'check-reader-samples' 'Choose -SampleId'
    Check-Rejection 'check-reader-samples' 'exactly one entry' @('-SampleId', 'unknown-sample')
    Check-Rejection 'check-reader-samples' 'requires Windows' @('-SampleId', 'logic-1-2')
    Check-Rejection 'check-dictionary-source' 'requires -Application' @('-VerifyLinuxGui', '-PrivateFixtures', 'PRIVATE-FIXTURE')
    Check-Rejection 'check-dictionary-source' 'requires PrivateFixtures' @('-VerifyLinuxGui', '-Application', 'stub-app')
    Check-Rejection 'check-dictionary-source' 'requires an explicit physical Device' @('-VerifyAndroid', '-PrivateFixtures', 'PRIVATE-FIXTURE')

    $arguments = @('-VerifyLinuxGui', '-Application', 'candidate app', '-PrivateFixtures', 'private stub', '-CandidateFixtures', 'compiled fixtures')
    $output = & pwsh -NoProfile -NonInteractive -File "$fixture/scripts/check-dictionary-source.ps1" @arguments 2>&1 | Out-String
    Assert-That ($LASTEXITCODE -eq 0 -and ($output | ConvertFrom-Json).scenario -eq 'dictionary') 'Valid Linux dictionary dispatch failed.'
    Assert-That (((Get-Content -LiteralPath "$fixture/calls") -join '|') -like
        '*/check-reader-linux.sh|dictionary|--application|candidate app|--private-fixtures|private stub|--fixtures|compiled fixtures') 'Linux dictionary flags were not forwarded exactly.'
    $env:ATHA_ROUTE_EXIT = '23'
    $output = & pwsh -NoProfile -NonInteractive -File "$fixture/scripts/check-dictionary-source.ps1" @arguments 2>&1 | Out-String
    Assert-That ($LASTEXITCODE -ne 0 -and $output -match 'Dictionary Linux GUI gate failed' -and $output -notmatch 'TOOLCHAIN-SENTINEL') 'Linux GUI failure was swallowed or fell through.'
    $output = & pwsh -NoProfile -NonInteractive -File "$fixture/scripts/check-dictionary-source.ps1" 2>&1 | Out-String
    Assert-That ($LASTEXITCODE -ne 0 -and $output -match 'TOOLCHAIN-SENTINEL') 'Ordinary backend branch unexpectedly required a GUI candidate.'
    $output = & pwsh -NoProfile -NonInteractive -File "$fixture/scripts/check-dictionary-source.ps1" -VerifyAndroid -Device stub -PrivateFixtures dummy 2>&1 | Out-String
    Assert-That ($LASTEXITCODE -ne 0 -and $output -match 'TOOLCHAIN-SENTINEL') 'Android branch unexpectedly required a GUI candidate.'
}
finally {
    $env:PATH = $oldPath
    Remove-Item -LiteralPath $fixture -Recurse -Force
}

Write-Output 'PowerShell AST, five Windows route stubs, CLI rejects, and Linux dictionary forwarding passed.'
