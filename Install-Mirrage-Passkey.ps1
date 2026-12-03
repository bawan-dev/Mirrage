# Optional one-time dependency install for Windows Hello in the local voice bench.
$ErrorActionPreference = 'Stop'
$target = Join-Path $PSScriptRoot 'models/voice-python'
$python = (Get-Command python -ErrorAction Stop).Source
$versionFile = Join-Path $target 'webauthn-3.0.1.dist-info/METADATA'
if (-not (Test-Path -LiteralPath $versionFile)) {
    & $python -m pip install --disable-pip-version-check --target $target webauthn==3.0.1
    if ($LASTEXITCODE) { throw 'Could not install the optional WebAuthn verifier.' }
}
$previous = $env:PYTHONPATH
try {
    $env:PYTHONPATH = $target
    & $python -c "import webauthn; assert webauthn.__version__ == '3.0.1'"
    if ($LASTEXITCODE) { throw 'The WebAuthn verifier could not be loaded.' }
} finally { $env:PYTHONPATH = $previous }
Write-Host 'Optional Windows Hello verifier is installed.'
