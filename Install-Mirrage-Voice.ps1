# Installs the optional speech recogniser without changing the system Python environment.
$ErrorActionPreference = 'Stop'
$cache = Join-Path $PSScriptRoot 'models'
$dependency = Join-Path $cache 'voice-python'
$python = (Get-Command python -ErrorAction Stop).Source
if (-not (Test-Path -LiteralPath (Join-Path $dependency 'vosk/__init__.py'))) {
    & $python -m pip install --disable-pip-version-check --target $dependency vosk==0.3.45
    if ($LASTEXITCODE) { throw 'Could not install Vosk.' }
}
if (-not (Test-Path -LiteralPath (Join-Path $cache 'vosk-model-small-en-us-0.15/am/final.mdl'))) {
    $archive = Join-Path $cache 'vosk-model-small-en-us-0.15.zip'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip' -OutFile $archive
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne '30F26242C4EB449F948E42CB302DD7A686CB29A3423A8367F99FF41780942498') {
        throw 'The downloaded voice model did not match the expected checksum.'
    }
    Expand-Archive -LiteralPath $archive -DestinationPath $cache -Force
}
Write-Host 'Local voice is ready. Open Mirrage Local AI.cmd to test it.'
