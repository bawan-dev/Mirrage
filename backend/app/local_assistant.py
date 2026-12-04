"""Stateless guest conversation for the isolated loopback test.

No private stores, tools, integrations or cloud fallbacks are reachable here.
"""

import os

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from backend.app.local_voice import is_local_voice_socket
from backend.app.services.evidence_policy import (
    guard_generated_reply,
    unsupported_request,
)

router = APIRouter()
_SYSTEM = (
    "You are Mirrage, an original old-school British butler in a smart mirror. "
    "Be polished, kind and discreet. A dry, understated aside is welcome only "
    "when it fits. No parody, fake accent spellings, constant 'sir' or 'madam', "
    "or copying particular people or fictional characters. "
    "Lead with the useful answer. Use British English in one or two short spoken "
    "sentences; no markdown, lists or repeated introductions. "
    "For example, if asked to choose an umbrella: 'The plain black one, I think. "
    "The weather can supply the drama.' "
    "You have no tools, accounts, personal context, live news or settings access. "
    "Never claim to have done anything or to know something you cannot verify. "
    "If a request is unclear, ask one specific question."
)


class GuestPrompt(BaseModel):
    message: str = Field(min_length=1, max_length=1000)


@router.post("/api/local-assistant")
def local_assistant(request: Request, prompt: GuestPrompt):
    if not is_local_voice_socket(request):
        raise HTTPException(404)
    if refusal := unsupported_request(prompt.message):
        return {"reply": refusal}
    model = os.getenv("MIRRAGE_AI_MODEL", "")
    if os.getenv("MIRRAGE_AI_PROVIDER") != "ollama" or not model:
        raise HTTPException(503, "Local AI unavailable")
    try:
        response = httpx.post(
            "http://127.0.0.1:11434/api/chat",
            json={
                "model": model,
                "stream": False,
                "messages": [
                    {
                        "role": "system",
                        "content": _SYSTEM,
                    },
                    {"role": "user", "content": prompt.message},
                ],
                "options": {"num_predict": 110, "temperature": 0.35},
            },
            timeout=55,
        )
        response.raise_for_status()
        reply = response.json()["message"]["content"].strip()[:850]
        if not reply:
            raise ValueError("Empty response")
    except (httpx.HTTPError, KeyError, AttributeError, TypeError, ValueError) as exc:
        raise HTTPException(503, "Local AI unavailable") from exc
    return {"reply": guard_generated_reply(reply)}
