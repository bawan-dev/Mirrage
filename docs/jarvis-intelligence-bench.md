# Jarvis intelligence bench

The model tests are opt-in. They submit prompts and fixtures to the local Ollama
instance, bypass physical sensors and use temporary identities. The scorecards
test selected concepts. They do not certify every statement in a model answer.

## Routing and public photos

The photo corpus uses [Pexels-licensed photographs](https://www.pexels.com/license/).
The checked-in fixtures are source references, questions and expected concepts.
Cache photos locally for evaluation. Inspect them at the input resolution before
adding labels. The source photos and their license are independent of Mirrage.

| Fixture | Photographer and source | Coverage |
| --- | --- | --- |
| 21302329 | [Jennifer Krug](https://www.pexels.com/photo/sofa-with-pillows-under-graphics-21302329/) | Several pillows, furniture |
| 4765366 | [I'm Zion](https://www.pexels.com/photo/a-smartphone-on-a-notebook-4765366/) | Edge of frame, phone, cup colour |
| 9029751 | [Junjira Konsang](https://www.pexels.com/photo/smartphone-on-a-white-table-near-a-cup-of-coffee-and-a-laptop-9029751/) | Relative position, multiple desk items |
| 375888 | [Pexels source](https://www.pexels.com/photo/low-light-photography-of-open-neon-sign-375888/) | Legible text in a dark scene |
| 8473783 | [Cup of Couple](https://www.pexels.com/photo/person-using-mobile-phone-in-front-of-a-laptop-8473783/) | Clothing, action, occluded phone screen, colour follow-up |
| 9017564 | [Pexels source](https://www.pexels.com/photo/hand-peace-sign-9017564/) | Two fingers |
| 5218012 | [Pexels source](https://www.pexels.com/photo/person-in-gloves-showing-two-fingers-gesture-5218012/) | Two fingers with a glove |
| 9017588 | [Kevin Malik](https://www.pexels.com/photo/person-s-hand-doing-stop-hand-sign-9017588/) | Open hand, five fingers |
| 8058729 | [Hanna Pad](https://www.pexels.com/photo/a-persons-palm-on-white-background-8058729/) | Open hand, five fingers |
| 8111273 | [Pavel Danilyuk](https://www.pexels.com/photo/a-group-of-friends-sitting-on-the-couch-while-having-conversation-8111273/) | Multiple people and a cluttered social setting |

With Ollama running, from the checkout:

```powershell
$env:MIRRAGE_EVAL_PHOTOS = Join-Path $env:TEMP 'mirrage-eval-photos'
New-Item -Force -ItemType Directory -Path $env:MIRRAGE_EVAL_PHOTOS | Out-Null
foreach ($id in 21302329,4765366,9029751,375888,8473783,9017564,5218012,9017588,8058729,8111273) {
    $url = "https://images.pexels.com/photos/$id/pexels-photo-${id}.jpeg?w=960"
    curl.exe -fSLsS $url -o (Join-Path $env:MIRRAGE_EVAL_PHOTOS "$id.jpg")
    if ($LASTEXITCODE) { throw "Could not cache Pexels fixture $id" }
}
$env:MIRRAGE_TEST_LOCAL_MODELS = '1'
.\.venv\Scripts\python.exe -B -m pytest -q -s -p no:cacheprovider backend/tests/test_core_routing_bench.py backend/tests/test_core_photo_bench.py backend/tests/test_core_models.py
```

The default maximum side is 480 px. Set `MIRRAGE_EVAL_LONG_SIDE=768` for
an offline comparison. The production worker still uses 480 px. The optional
landmark probe uses the [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/python).
Install `mediapipe==0.10.32` into an isolated evaluation directory, add that
directory to the benchmark process's `PYTHONPATH`, and set
`MIRRAGE_EVAL_HAND_MODEL` to the local
[float16 model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task).
It reports landmarks and joint angles for real photos. It does not count fingers
using a single threshold. A folded thumb can have a nearly straight joint and a
hand holding a phone can be detected despite partial occlusion.

Set `MIRRAGE_EVAL_VISION_MODELS='moondream:1.8b,qwen2.5vl:3b'` to compare both
installed models on the exact same 16 questions. [Qwen2.5-VL 3B](https://ollama.com/library/qwen2.5vl)
is a 3.2 GB download. It scored 14/16 versus 13/16 for Moondream, recovering the
pillow and edge-phone answers while missing both open palms. With Qwen installed,
set `$env:MIRRAGE_CORE_VISION_MODEL = 'qwen2.5vl:3b'` before launching Core for an
authorised test. The route reports the selected model in its observation evidence.
Leave the variable unset to use Moondream.

## Speech comparison

The bench ran on an i9-14900HX with 63.7 GiB RAM and an RTX 5070 Ti Laptop GPU
with 12,227 MiB VRAM. Whisper.cpp ran on four CPU threads. The comparison used
the existing Hazel 16 kHz WAVs plus the upstream
[JFK sample](https://github.com/ggml-org/whisper.cpp/blob/v1.8.3/samples/jfk.wav)
as a natural-speech control. The noise pass adds seeded white noise at 12 dB SNR.
This does not simulate competing talkers, reverberation or browser suppression.

Generate a manifest with `Test-Mirrage-Speech.ps1 -ModelsDirectory <local-models>`.
Use the [whisper.cpp v1.8.3 Windows x64 CPU release](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.8.3)
(3,968,674 bytes) with
[`ggml-tiny.en-q5_1.bin`](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-tiny.en-q5_1.bin)
(32,166,155 bytes, upstream SHA-1 `3fb92ec865cbbc769f08137f22470d6b66e071b6`).
The harness uses the available `psutil` package for sampled process memory.

```powershell
.\.venv\Scripts\python.exe -B -m backend.tests.speech_bench --manifest <manifest.json> --vosk <vosk-model-directory> --whisper <whisper-cli.exe> --model <ggml-tiny.en-q5_1.bin> --natural <jfk.wav>
```

| Metric | Vosk small English 0.15 | Whisper.cpp tiny.en Q5_1 |
| --- | ---: | ---: |
| Clean WER, 56 reference words | 12.5% | 5.4% |
| 12 dB noise WER, same words | 16.1% | 8.9% |
| Clean median processing time | 458 ms warmed recognizer | 519 ms new CLI process |
| Noisy median processing time | 465 ms warmed recognizer | 508 ms new CLI process |
| Correct name across clean and noisy fixtures | 0/4 | 0/4 |
| Wake plus immediate command, clean and noisy | 0/2 accepted by current wake path | 0/2 exact leading wake word in transcripts |

The Whisper process peaked at about 148 MiB sampled RSS. The latency figures
exclude live capture and end-of-speech detection. The Vosk measurements include
decoding the full WAV and separately run its actual wake path. The Whisper wake
column scores the leading word rather than a dedicated detector. Keep the
production recognizer until the next comparator improves names and wake handling.
[Faster-whisper](https://github.com/SYSTRAN/faster-whisper) supports CPU INT8.
Its GPU route currently needs the matching CUDA 12 cuBLAS and cuDNN 9 libraries.
It was reviewed as a candidate, without installing or benchmarking it. A larger
isolated Whisper comparator is `ggml-base.en-q5_1.bin` (57 MiB per the
[upstream model table](https://huggingface.co/ggerganov/whisper.cpp/blob/main/README.md)).
Evaluate transcription separately from wake detection before changing the launcher.

The dedicated wake probe used [Sherpa-ONNX GigaSpeech INT8](https://k2-fsa.github.io/sherpa/onnx/kws/pretrained_models/index.html#gigaspeech-3-3m-2024-01-01),
`sherpa-onnx==1.12.40` and `sentencepiece==0.2.1` in an isolated Windows x64
Python 3.11 directory. It played 100 ms blocks to the spotter and passed the
trailing samples from the last keyword token to Whisper. Run the probe on a
manifest of `{wav, spoken, wake}` records:

```powershell
.\.venv\Scripts\python.exe -B -m backend.tests.wake_bench --manifest <manifest.json> --kws <unpacked-kws-model> --whisper <whisper-cli.exe> --whisper-model <ggml-tiny.en-q5_1.bin>
```

The added Hazel positives were “Hey Mirrage, what is in my hand?” and
“Mirage, what is in my hand?” alongside the existing single-word sample.
Negatives were “Marriage is a big decision,” “I saw a mirage in the desert,”
“Hey, the marriage ceremony starts now,” and an ordinary weather question.
The two-word detector caught the prefixed positive at both thresholds and no
negative clips. Whisper recovered the entire immediate command. The one-word
detector triggered inside the unrelated desert sentence, and lowering the
threshold recovered only one single-word positive. These samples justify a
larger test of the two-word design, without establishing a real false-wake rate.

## Authorised hardware acceptance

Only run the physical steps in an explicitly authorised test. Use the local
`Mirrage Core.cmd`, local Ollama, opted-in sensors, a fictional profile and
ordinary test objects. In the enrolled localhost display use browser DevTools
Network during deliberate test turns. The protected Core status/sight responses
show availability, and `/api/local-core/turn` shows capability, status,
`reason`, frame ID and time when available. Inspect the local Voice socket's
command event for controlled transcripts. Redact request headers and stop
inspecting when the test ends. No diagnostic transcript or image log is needed.

1. With the camera off, ask about the room. Expect an unavailable turn with no frame.
2. Enable the camera using the existing authorised control. Verify its indicator
   and Core status. Check that Core continues to report ready after switching
   views or hiding the display. Ask unexpected visual questions using a pillow,
   phone and cup. Move one object to the edge, obscure it, then remove it.
3. Ask for an object's colour, change the item, then ask the colour again and
   what was shown before. Current replies must use the new frame. Historical
   replies must say they are historical and identify the earlier observation.
4. Compare typed, push-to-talk and wake-plus-request versions of the same phrase.
   Try a short correction and an interruption while speech is playing. Mark
   failures at PCM delivery, wake, transcript, planner, evidence, or speech.
   This procedure does not assume barge-in or wake-plus-request is working.
5. Try a name request locked, then with a verified fictional profile. Check that
   the guest receives no private name and the verified name stays off the speaker.
   Try a spoken correction and confirm it cannot overwrite the profile. Test
   voice memory with a fictional preference. A clear first-use coffee or tea
   preference can save under opt-in. A conflicting value or unclear recognition
   must show a proposal before saving. Verify the original stays until approval,
   then restart and ask for it with a fresh verified session. Private facts
   should be displayed and should stay off the room speaker.
6. Turn off both sensors using the existing controls. Confirm indicator and
   status changes, historical visual context cleared, and a new sight request
   unavailable. Restart Core and verify the persisted camera-off preference.
