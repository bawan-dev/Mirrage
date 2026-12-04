"""Sensor-free comparison of streaming wake detection and Whisper continuation."""

import argparse
import json
import tempfile
import wave
from itertools import product
from pathlib import Path
from time import perf_counter

from backend.tests.speech_bench import load_pcm, whisper_transcript


def run(args):
    import numpy as np
    import sentencepiece
    import sherpa_onnx

    model = args.kws
    processor = sentencepiece.SentencePieceProcessor(
        model_file=str(model / "bpe.model")
    )
    cases = json.loads(args.manifest.read_text(encoding="utf-8-sig"))
    with tempfile.TemporaryDirectory(prefix="mirrage-kws-") as directory:
        words = Path(directory) / "keywords.txt"
        command = Path(directory) / "command.wav"
        for keyword, threshold in product(("MIRAGE", "HEY MIRAGE"), (0.25, 0.12)):
            encoded = " ".join(processor.encode(keyword, out_type=str))
            words.write_text(encoded + " @wake\n", encoding="utf-8")
            files = {
                part: str(next(model.glob(f"{part}*.int8.onnx")))
                for part in ("encoder", "decoder", "joiner")
            }
            detector = sherpa_onnx.KeywordSpotter(
                tokens=str(model / "tokens.txt"),
                keywords_file=str(words),
                keywords_threshold=threshold,
                **files,
            )
            for case in cases:
                raw = load_pcm(Path(case["wav"]))
                samples = np.frombuffer(raw + bytes(16000), dtype=np.int16)
                stream = detector.create_stream()
                start = perf_counter()
                timestamp = None
                matched = False
                for offset in range(0, len(samples), 1600):
                    block = samples[offset : offset + 1600].astype(np.float32) / 32768
                    stream.accept_waveform(16000, block)
                    while detector.is_ready(stream):
                        detector.decode_stream(stream)
                        # The upstream getter consumes the result. Read the
                        # keyword and timestamps from the same result object.
                        event = detector.keyword_spotter.get_result(stream)
                        if event.keyword:
                            matched = True
                            timestamp = (
                                event.timestamps[-1] if event.timestamps else None
                            )
                            break
                    if matched:
                        break
                elapsed = (perf_counter() - start) * 1000
                transcript = None
                if (
                    matched
                    and timestamp is not None
                    and args.whisper
                    and args.whisper_model
                ):
                    # Keep the last token boundary and all subsequent samples.
                    # A downstream continuation can recognise words spoken before
                    # the detector reported its match.
                    tail = raw[max(0, round(timestamp * 16000) * 2) :]
                    with wave.open(str(command), "wb") as wav:
                        wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
                        wav.writeframes(tail)
                    transcript, _ = whisper_transcript(
                        args.whisper, args.whisper_model, command
                    )
                print(
                    json.dumps(
                        {
                            "keyword": keyword,
                            "threshold": threshold,
                            "spoken": case["spoken"],
                            "expected_wake": case["wake"],
                            "detected": matched,
                            "last_token_s": timestamp,
                            "processing_ms": round(elapsed, 1),
                            "continuation": transcript,
                        }
                    )
                )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--kws", type=Path, required=True)
    parser.add_argument("--whisper", type=Path)
    parser.add_argument("--whisper-model", type=Path)
    run(parser.parse_args())
