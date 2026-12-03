# Local wake-word bench

Mirrage's OpenWakeWord engine runs on the mirror, with no network calls in
classifier loading or prediction. It is disabled by default. Ambient audio is
processed locally in memory; the app receives detection events, not pre-wake
audio. After a wake event the browser's speech recognition may use its own
services. Do not describe the full conversation as offline.

## Reproduce the non-commercial baseline (no microphone)

This tests the real **Hey Mycroft** classifier, not **Hey Mirrage**. The
[upstream v0.6.0 licence notice](https://github.com/dscripka/openWakeWord/blob/v0.6.0/README.md#license)
licences the included pre-trained models under CC BY-NC-SA 4.0. Treat the
upstream assets as non-commercial bench material; do not bundle or ship them
in the £1,000 product. A product release needs compatible commercial rights
for the classifier, feature extractors, and training inputs.

From the repository root, with Python 3.11 on Windows:

```powershell
$wake = Join-Path $env:TEMP 'mirrage-wake-venv'
python -m venv $wake
$python = Join-Path $wake 'Scripts/python.exe'
& $python -m pip install -r backend/requirements.txt openwakeword==0.6.0 sounddevice==0.5.2

$release = 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1'
$data = 'https://raw.githubusercontent.com/dscripka/openWakeWord/v0.6.0/tests/data'
$assets = @(
    @('embedding_model.onnx', $release, '70D164290C1D095D1D4EE149BC5E00543250A7316B59F31D056CFF7BD3075C1F'),
    @('melspectrogram.onnx', $release, 'BA2B0E0F8B7B875369A2C89CB13360FF53BAC436F2895CCED9F479FA65EB176F'),
    @('hey_mycroft_v0.1.onnx', $release, 'C2A311E8FA1338DE89C31B3B46DC4DFFD4AF2F9A8D6DDEAD48893C2D301B1F18'),
    @('hey_mycroft_test.wav', $data, '8D728CE1DBD54A97C6CDDF0C80ACEC3113285407A967368F4ABE476119C1A8C6'),
    @('alexa_test.wav', $data, '915DBA88A2B936F3BA3EE91AFFCDBE9041FFBE532613D3ACA58D8A15447FBD81')
)
foreach ($asset in $assets) {
    $name, $base, $sha = $asset
    $path = Join-Path $wake $name
    Invoke-WebRequest "$base/$name" -OutFile $path -ErrorAction Stop
    if ((Get-FileHash -LiteralPath $path).Hash -ne $sha) { throw "Unexpected hash: $name" }
}
```

Once those packages and assets are present, run the scorer (no network or
microphone required). Exit 0 means the positive clip crossed the threshold and
the unrelated negative clip did not. This is a smoke check, not an error-rate
benchmark. The Windows bench with ONNX Runtime 1.32.0 produced a positive peak of 1.000000 and negative peak of 0.000000 at a threshold of 0.5.

```powershell
& $python -m backend.app.wake_verify --model "$wake/hey_mycroft_v0.1.onnx" `
    --positive "$wake/hey_mycroft_test.wav" --negative "$wake/alexa_test.wav"
```

To try hands-free operation on a device where the owner has consented to the
microphone, launch the normal backend locally with both `MIRRAGE_WAKE_PHRASE` and `MIRRAGE_WAKE_ENGINE_PHRASE` set to
`Hey Mycroft`, `MIRRAGE_WAKE_ENGINE_ENABLED=true`, and
`MIRRAGE_WAKE_ENGINE_MODEL_PATH` set to the baseline path above. Set
`MIRRAGE_WAKE_ENGINE_SAMPLE_RATE=16000` and
`MIRRAGE_WAKE_ENGINE_FRAME_MS=80`. Use a specific input via
`MIRRAGE_WAKE_ENGINE_MICROPHONE`, or omit it for the system default. Restore
the default disabled configuration after the bench. No device recording is
needed for the fixture test.

## Branded release gate

The repo doesn't contain a trained **Hey Mirrage** classifier. For a
non-commercial research experiment, the [upstream custom training
guide](https://github.com/dscripka/openWakeWord/tree/v0.6.0#training-new-models)
describes synthetic phrase generation without recording someone. A free
notebook run does not establish commercial rights to input data, trained
voices, features or the output. Before a commercial run, clear those rights
and retain a versioned asset manifest, hashes, data provenance and a
reproducible training config. Use independent, consented or licensed test
clips, not the training clips, with accents, near-miss phrases and room
noise. Deploy only a model that passes the in-room latency and false-wake
checks in [wake-engine.md](wake-engine.md).
