# Exercises actual launcher restart without touching the installed Household.
param(
    [ValidateRange(1024,65535)][int]$ApiPort = 8828,
    [ValidateRange(1024,65535)][int]$WebPort = 8829
)
$ErrorActionPreference = 'Stop'
$id = [guid]::NewGuid()
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('mirrage-household-test-' + $id.ToString('N'))
$script = Join-Path $PSScriptRoot 'Start-Mirrage-Test.ps1'
$vault = Join-Path $fixture 'pairing.dpapi'
$database = Join-Path $fixture 'identity.sqlite3'
function Invoke-TestLaunch {
    $output = & powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $script -Household -SmokeOnly -LocalVoice -HouseholdTestId $id -ApiPort $ApiPort -WebPort $WebPort
    if ($LASTEXITCODE) { throw 'Household smoke process failed.' }
    if ($output -match 'mrg_|mhs_') { throw 'Smoke output unexpectedly contained credential text.' }
    $output
}
$first = Invoke-TestLaunch
if (-not ($first -match 'Created a separate local Household profile')) {
    throw 'First smoke process did not create its isolated fixture.'
}
if (-not (Test-Path -LiteralPath $database -PathType Leaf)) {
    throw 'Household test database was not created.'
}
$before = (Get-FileHash -LiteralPath $vault -Algorithm SHA256).Hash
$second = Invoke-TestLaunch
if (-not ($second -match 'Reopened the saved local Household profile, locked')) {
    throw 'Second smoke process did not reopen its isolated fixture.'
}
$after = (Get-FileHash -LiteralPath $vault -Algorithm SHA256).Hash
if ($before -ne $after) { throw 'The pairing vault should not be replaced at restart.' }
Write-Host 'PASS: household restarts retained the same device credentials and entered locked mode.'
