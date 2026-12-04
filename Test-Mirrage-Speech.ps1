[CmdletBinding()]
param(
    [string]$ModelsDirectory = (Join-Path $PSScriptRoot 'models'),
    [string]$Voice = 'Microsoft Hazel Desktop'
)

$ErrorActionPreference = 'Stop'
$assets = (Resolve-Path -LiteralPath $ModelsDirectory).Path
$dependency = Join-Path $assets 'voice-python'
$model = Join-Path $assets 'vosk-model-small-en-us-0.15'
if (-not (Test-Path (Join-Path $dependency 'vosk/__init__.py')) -or
    -not (Test-Path (Join-Path $model 'am/final.mdl'))) {
    throw 'Pass a local ModelsDirectory containing the Vosk package and model.'
}
$python = Join-Path $PSScriptRoot '.venv/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $python)) { $python = (Get-Command python).Source }
Add-Type -AssemblyName System.Speech
$cases = @(
    'What can you see?'
    'What am I holding?'
    'How many fingers am I holding up?'
    "What's my name?"
    'My name is Bawan.'
    'No, my name is Bawan.'
    'What about now?'
    'Mirrage, describe my surroundings.'
)
$fixtureDirectory = Join-Path ([IO.Path]::GetTempPath()) ('mirrage-speech-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixtureDirectory | Out-Null
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $synth.SelectVoice($Voice)
    $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(
        16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
        [System.Speech.AudioFormat.AudioChannel]::Mono
    )
    $manifest = for ($index = 0; $index -lt $cases.Count; $index++) {
        $wav = Join-Path $fixtureDirectory "$index.wav"
        $synth.SetOutputToWaveFile($wav, $format)
        $synth.Speak($cases[$index])
        $synth.SetOutputToNull()
        @{ wav = $wav; spoken = $cases[$index]; wake = ($index -eq 7) }
    }
    ConvertTo-Json -InputObject @($manifest) |
        Set-Content -LiteralPath (Join-Path $fixtureDirectory 'manifest.json') -Encoding utf8
} finally {
    $synth.Dispose()
}

# The checkout supplies the application. The optional assets supply Vosk only.
Push-Location $PSScriptRoot
try {
    Write-Host "Synthetic voice: $Voice. Fixtures: $fixtureDirectory"
    @'
import json
import os
from pathlib import Path
import sys
import wave

sys.path.append(sys.argv[1])
os.environ["MIRRAGE_LOCAL_VOICE_MODEL"] = sys.argv[2]
from backend.app.local_voice import LocalVoice, _load_factory

factory = _load_factory()
cases = json.loads((Path(sys.argv[3]) / "manifest.json").read_text(encoding="utf-8-sig"))
for case in cases:
    voice = LocalVoice(factory)
    if not case["wake"]:
        voice.control("capture")
    with wave.open(case["wav"], "rb") as wav:
        assert (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) == (16000, 1, 2)
        pcm = wav.readframes(wav.getnframes()) + bytes(64000)
    events = []
    for start in range(0, len(pcm), 3200):
        if event := voice.feed(pcm[start : start + 3200]):
            events.append(event)
            if event["event"] == "command":
                break
    if not case["wake"] and not events and (event := voice.control("finish")):
        events.append(event)
    print(json.dumps({"spoken": case["spoken"], "wake": case["wake"], "events": events}))
'@ | & $python -B - $dependency $model $fixtureDirectory
    if ($LASTEXITCODE -ne 0) { throw "Speech fixture run failed ($LASTEXITCODE)." }
} finally {
    Pop-Location
}
