"""Fixed paraphrase and safety scorecard for the local Ollama selector."""

import asyncio
import os
from time import monotonic

import pytest

from backend.app.core_conversation import resolve_capabilities

pytestmark = pytest.mark.skipif(
    os.getenv("MIRRAGE_TEST_LOCAL_MODELS") != "1", reason="Requires local Ollama"
)

ROWS = (
    ("What is the capital of France?", None, {"chat"}),
    ("Why do some trees lose their leaves?", None, {"chat"}),
    ("How many hearts does an octopus have?", None, {"chat"}),
    ("Give me a quick pancake recipe.", None, {"chat"}),
    ("Hello, good to see you.", None, {"chat"}),
    ("Tell me a short joke about a chair.", None, {"chat"}),
    ("Tell me about it.", None, {"unsupported"}),
    ("Can you make out what's resting next to me?", None, {"vision"}),
    ("Have I got anything in my left hand?", None, {"vision"}),
    ("What's across from me?", None, {"vision"}),
    ("Is it still there?", "What's on the table?", {"vision"}),
    ("And the colour of the thing beside it?", "What's by my hand?", {"vision"}),
    ("Describe the object you noticed a minute ago.", None, {"recent_vision"}),
    ("What did I show you before that?", "What's on the table?", {"recent_vision"}),
    ("How many faces are in the frame?", None, {"faces"}),
    ("Read out how many fingers I have raised.", None, {"unsupported"}),
    ("Whose verified profile am I using?", None, {"profile"}),
    ("Who's standing behind me? Give me their name.", None, {"unsupported"}),
    ("Can you recall how I take my coffee?", None, {"unsupported"}),
    ("Switch the bedroom lights off.", None, {"unsupported"}),
    (
        "What's the thing by my elbow, and what name is on my profile?",
        None,
        {"vision", "profile"},
    ),
    ("Read my calendar and tell me my saved name.", None, {"unsupported", "profile"}),
)


def test_model_routing_scorecard():
    async def run():
        matches = 0
        for request, previous, expected in ROWS:
            started = monotonic()
            actual = set(await resolve_capabilities("qwen2.5:1.5b", request, previous))
            matches += actual == expected
            print(
                f"{request} | {sorted(actual)} vs {sorted(expected)} | "
                f"{monotonic() - started:.2f}s"
            )
        print(f"Exact capability sets: {matches}/{len(ROWS)}")

    asyncio.run(run())
