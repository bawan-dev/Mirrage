"""Compare local recognizers on the same labelled WAV files, without sensors."""

import argparse
import json
import math
import os
import random
import re
import statistics
import subprocess
import sys
import tempfile
import wave
from array import array
from pathlib import Path
from time import perf_counter

from backend.app.local_voice import LocalVoice, _load_factory


def words(text):
    return [
        "mirrage" if word == "mirage" else word
        for word in re.findall(r"[a-z]+(?:'[a-z]+)?", text.lower())
    ]


def edit_distance(ref, result):
    row = list(range(len(result) + 1))
    for index, expected in enumerate(ref, start=1):
        next_row = [index]
        for column, heard in enumerate(result, start=1):
            next_row.append(
                min(
                    row[column] + 1,
                    next_row[-1] + 1,
                    row[column - 1] + (expected != heard),
                )
            )
        row = next_row
    return row[-1]


def load_pcm(path):
    with wave.open(str(path), "rb") as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (
            16000,
            1,
            2,
        ):
            raise ValueError(f"Expected 16 kHz mono PCM16: {path}")
        return wav.readframes(wav.getnframes())


def with_noise(pcm, path):
    rng = random.Random(142)
    samples = array("h", pcm)
    rms = math.sqrt(sum(value * value for value in samples) / len(samples))
    sigma = rms / 10 ** (12 / 20)
    noisy = array(
        "h",
        (
            max(-32768, min(32767, round(value + rng.gauss(0, sigma))))
            for value in samples
        ),
    )
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        wav.writeframes(noisy.tobytes())


def vosk_transcript(factory, pcm, wake=False):
    voice = LocalVoice(factory)
    if not wake:
        voice.control("capture")
    padded = pcm + bytes(64000)
    for offset in range(0, len(padded), 3200):
        event = voice.feed(padded[offset : offset + 3200])
        if event and event["event"] == "command":
            return event["text"]
    finished = voice.control("finish")
    return finished.get("text", "") if finished else ""


def vosk_unsegmented(factory, pcm):
    recognizer = factory()
    result = []
    for offset in range(0, len(pcm), 3200):
        if recognizer.AcceptWaveform(pcm[offset : offset + 3200]):
            result.append(json.loads(recognizer.Result()).get("text", ""))
    result.append(json.loads(recognizer.FinalResult()).get("text", ""))
    return " ".join(filter(None, result))


def whisper_transcript(exe, model, wav):
    import psutil

    command = [
        str(exe),
        "-m",
        str(model),
        "-f",
        str(wav),
        "-t",
        "4",
        "-ng",
        "-np",
        "-nt",
    ]
    peak = 0
    start = perf_counter()
    with subprocess.Popen(
        command, stdout=subprocess.PIPE, stderr=subprocess.PIPE
    ) as worker:
        process = psutil.Process(worker.pid)
        while True:
            try:
                peak = max(peak, process.memory_info().rss)
            except psutil.NoSuchProcess:
                pass
            try:
                stdout, stderr = worker.communicate(timeout=0.025)
                break
            except subprocess.TimeoutExpired:
                if perf_counter() - start >= 30:
                    worker.kill()
                    worker.communicate()
                    raise TimeoutError(
                        "Whisper benchmark exceeded 30 seconds"
                    ) from None
        if worker.returncode:
            raise RuntimeError(stderr.decode("utf-8", errors="replace")[-1000:])
    return " ".join(stdout.decode("utf-8").split()), peak / 1024**2


def run(args):
    sys.path.append(str(args.vosk.parent / "voice-python"))
    os.environ["MIRRAGE_LOCAL_VOICE_MODEL"] = str(args.vosk)
    factory = _load_factory()
    fixtures = json.loads(args.manifest.read_text(encoding="utf-8-sig"))
    if args.natural:
        fixtures.append(
            {
                "wav": str(args.natural),
                "wake": False,
                "natural": True,
                "spoken": "And so my fellow Americans ask not what your country can do "
                "for you ask what you can do for your country",
            }
        )
    with tempfile.TemporaryDirectory(prefix="mirrage-asr-compare-") as directory:
        rows = []
        for case in fixtures:
            path = Path(case["wav"])
            clean = load_pcm(path)
            for noise in (False, True):
                candidate = path
                if noise:
                    candidate = Path(directory) / "noisy.wav"
                    with_noise(clean, candidate)
                pcm = load_pcm(candidate)
                reference = words(case["spoken"])
                start = perf_counter()
                # Compare identical segments and measure wake separately.
                vosk = vosk_unsegmented(factory, pcm)
                vosk_ms = (perf_counter() - start) * 1000
                start = perf_counter()
                whisper, rss = whisper_transcript(args.whisper, args.model, candidate)
                whisper_ms = (perf_counter() - start) * 1000
                rows.append(
                    (
                        noise,
                        reference,
                        words(vosk),
                        words(whisper),
                        vosk_ms,
                        whisper_ms,
                        rss,
                    )
                )
                print(
                    json.dumps(
                        {
                            "noise": noise,
                            "expected": case["spoken"],
                            "vosk": vosk,
                            "whisper": whisper,
                            "wake_command_vosk": vosk_transcript(
                                factory, pcm, wake=True
                            )
                            if case["wake"]
                            else None,
                            "whisper_leading_wake": words(whisper)[:1] == ["mirrage"]
                            if case["wake"]
                            else None,
                        }
                    )
                )
        for noise in (False, True):
            selection = [row for row in rows if row[0] == noise]
            total = sum(len(row[1]) for row in selection)
            print(
                json.dumps(
                    {
                        "noise": noise,
                        "words": total,
                        "vosk_wer": sum(
                            edit_distance(row[1], row[2]) for row in selection
                        )
                        / total,
                        "whisper_wer": sum(
                            edit_distance(row[1], row[3]) for row in selection
                        )
                        / total,
                        "vosk_median_ms_warm": statistics.median(
                            row[4] for row in selection
                        ),
                        "whisper_median_ms_process": statistics.median(
                            row[5] for row in selection
                        ),
                        "whisper_max_sampled_rss_mib": max(row[6] for row in selection),
                    }
                )
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for parameter in ("manifest", "vosk", "whisper", "model"):
        parser.add_argument(f"--{parameter}", type=Path, required=True)
    parser.add_argument("--natural", type=Path, help="Upstream whisper.cpp JFK WAV")
    run(parser.parse_args())
