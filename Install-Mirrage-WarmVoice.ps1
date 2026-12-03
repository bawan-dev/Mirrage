# Optional, offline British voice for the Windows test only. No system install.
$ErrorActionPreference = 'Stop'
$folder = Join-Path $PSScriptRoot 'models/warm-voice'
$python = (Get-Command python -ErrorAction Stop).Source
$venv = Join-Path $folder '.venv'
$voicePython = Join-Path $venv 'Scripts/python.exe'
$rev = '5512791644e2148e4be301d4c7fc2a4bf51a5057'
$base = "https://huggingface.co/rhasspy/piper-voices/resolve/$rev/en/en_GB/northern_english_male/medium"
$model = 'en_GB-northern_english_male-medium.onnx'
$sha = '57a219ae8e638873db7d18893304be5069c42868f392bb95c3ff17f0690d0689'
$marker = Join-Path $folder 'ready-v1.4.1'
New-Item -ItemType Directory -Force $folder | Out-Null

if (-not (Test-Path -LiteralPath $voicePython)) {
    & $python -m venv $venv
    if ($LASTEXITCODE) { throw 'Could not create the isolated voice environment.' }
}
& $voicePython -m pip install --disable-pip-version-check --only-binary=:all: 'piper-tts==1.4.1'
if ($LASTEXITCODE) { throw 'Could not install the pinned Piper runtime.' }

$ProgressPreference = 'SilentlyContinue'
$chunks = @{ "$model.json" = '1e94f02fd642271570a935c813186aaa95b2ad13'; 'MODEL_CARD' = '492a27e88841f2201eebba52d83c521a521bf1fa' }
foreach ($name in @($model) + @($chunks.Keys)) {
    $file = Join-Path $folder $name
    if (-not (Test-Path -LiteralPath $file)) {
        curl.exe --fail --silent --show-error --location --retry 2 --output "$file.partial" "$base/$name"
        if ($LASTEXITCODE) { throw "Unable to download $name." }
        Move-Item -LiteralPath "$file.partial" -Destination $file
    }
    if ($name -eq $model) {
        $actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
        if ($actual -ne $sha) { throw "Voice file checksum failed: $name." }
    } else {
        $actual = git hash-object --no-filters -- $file
        if ($LASTEXITCODE -or $actual -ne $chunks[$name]) {
            throw "Voice file Git checksum failed: $name."
        }
    }
}
& $voicePython -I (Join-Path $PSScriptRoot 'backend/app/warm_voice.py') --test
if ($LASTEXITCODE) { throw 'Offline voice synthesis test failed; Windows voice is unchanged.' }
Set-Content -LiteralPath $marker 'verified'
Write-Host 'The optional British voice is ready.'
