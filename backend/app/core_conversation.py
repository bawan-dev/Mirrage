"""Local capability selection and evidence-backed replies for Core."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import re
from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, datetime
from time import monotonic
from typing import Literal
from uuid import UUID

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from backend.app.core_memory import (
    LABELS as MEMORY_LABELS,
)
from backend.app.core_memory import (
    CoreMemory,
    MemoryEvidence,
    MemoryProposal,
    active_household_user,
    is_recall,
    memory_candidate,
)
from backend.app.core_sight import Sight, SightSample, SightUnavailable
from backend.app.local_assistant import _SYSTEM as CHAT_SYSTEM
from backend.app.services.evidence_policy import (
    guard_generated_reply,
    unsupported_request,
)
from backend.app.services.identity_models import AuthenticatedPrincipal
from backend.app.voice_receipt import consume

VISION_MODEL = "moondream:1.8b"
VISION_MODELS = frozenset((VISION_MODEL, "qwen2.5vl:3b"))
LOOPBACK = "http://127.0.0.1:11434/api"
Capability = Literal[
    "chat",
    "unsupported",
    "vision",
    "recent_vision",
    "faces",
    "profile",
    "memory",
    "remember",
]
ResultStatus = Literal["answered", "uncertain", "unavailable", "denied", "unsupported"]
_DEICTIC_ONLY = re.compile(
    r"^(?:tell me about|describe|explain|what about|how about) (?:it|this|that)[.!?]*$",
    re.I,
)
_PAST_REFERENCE = re.compile(r"\b(?:ago|earlier|previously|before that)\b", re.I)
_OLDER_REFERENCE = re.compile(r"\bbefore (?:that|it)\b", re.I)
_LOCAL_POSITION = re.compile(
    r"\b(?:behind|beside|next to|in front of|across from|near) (?:me|us|you)\b",
    re.I,
)


class CoreTurn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    conversation_id: UUID
    message: str = Field(min_length=1, max_length=1000)
    source: Literal["typed", "voice"] = "typed"
    voice_receipt: UUID | None = None


class CapabilityPlan(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    current_image: bool
    previous_image: bool
    face_count: bool
    account_name: bool
    unsupported: bool

    def selected(self) -> list[Capability]:
        if self.unsupported:
            return ["unsupported"]
        available: tuple[tuple[Capability, bool], ...] = (
            ("vision", self.current_image),
            ("recent_vision", self.previous_image),
            ("faces", self.face_count),
            ("profile", self.account_name),
        )
        return [name for name, selected in available if selected] or ["chat"]


class ImageAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    status: Literal["observed", "uncertain"]
    answer: str = Field(max_length=280)


class Observation(BaseModel):
    frame_id: UUID
    captured_at: datetime
    inferred_at: datetime
    model: str
    historical: bool = False


class CapabilityResult(BaseModel):
    capability: Capability
    status: ResultStatus
    display: str
    spoken: str
    source: (
        Literal["camera", "verified_profile", "text_model", "household_memory"] | None
    ) = None
    observation: Observation | None = None
    proposal: MemoryProposal | None = None
    memories: list[MemoryEvidence] = Field(default_factory=list)
    reason: (
        Literal[
            "planning_failed",
            "no_frame",
            "stale_frame",
            "capture_stopped",
            "inference_busy",
            "vision_provider_failed",
            "visual_answer_uncertain",
        ]
        | None
    ) = None


@dataclass(frozen=True, slots=True)
class VisualTurn:
    question: str
    answer: str
    observation: Observation
    expires: float
    generation: int


async def _ollama(endpoint: str, payload: dict, timeout: float) -> dict:
    async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
        response = await client.post(f"{LOOPBACK}/{endpoint}", json=payload)
        response.raise_for_status()
        result = response.json()
    if not isinstance(result, dict) or result.get("done_reason") == "length":
        raise ValueError("Incomplete model output")
    return result


async def select_capabilities(
    model: str, question: str, previous: str | None
) -> CapabilityPlan:
    prompt = (
        "Route questions to a smart mirror. Given this request: "
        + json.dumps(question)
        + ", mark each independently as true or false:\n"
        "- current_image: speaker asks about objects, appearance, colours or their "
        "surroundings here and now. e.g. What is this thing?\n"
        "- previous_image: speaker asks what was seen in the past.\n"
        "- face_count: speaker asks how many people or faces.\n"
        "- account_name: speaker asks for their own name or identity.\n"
        "- unsupported: speaker wants an action, memory, comparison of images, "
        "to identify another person, or to count fingers.\n"
        "If unsupported, set the other values false. If an ordinary chat or "
        "knowledge question such as 'Who wrote Hamlet?', all values false, "
        "including unsupported. A question about what the camera saw earlier "
        "has previous_image true and unsupported false. Reply with one JSON object."
    )
    if previous:
        prompt += " Earlier visual request, for reference only: " + json.dumps(previous)

    result = await _ollama(
        "chat",
        {
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "format": "json",
            "stream": False,
            "options": {"temperature": 0, "num_predict": 150},
        },
        20,
    )
    return CapabilityPlan.model_validate_json(result["message"]["content"])


async def confirm_image_need(
    model: str, question: str, previous: str | None
) -> Literal["CURRENT", "PAST", "NONE"]:
    # A second check prevents an incidental selector choice from sending an image.
    prompt = (
        "Would a text-only assistant with no information about the speaker or their "
        "room be able to answer the question? Answer YES for ordinary conversation "
        "and general knowledge, and NO for questions requiring the camera. "
        "Reply only YES or NO.\nRequest: " + question
    )
    if previous:
        prompt += "\nThis follows a camera question: " + json.dumps(previous)
    result = await _ollama(
        "chat",
        {
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "stream": False,
            "options": {"temperature": 0, "num_predict": 12},
        },
        10,
    )
    verdict = result["message"]["content"].strip().upper()
    if verdict == "YES":
        return "NONE"
    if verdict == "NO":
        # Explicit past references must not be silently answered with a live image.
        return "PAST" if _PAST_REFERENCE.search(question) else "CURRENT"
    raise ValueError("Invalid image need verdict")


async def _public_scope(model: str, question: str) -> bool:
    prompt = (
        "Classify the request. PUBLIC means ordinary conversation, creative writing "
        "or general knowledge, answerable without local evidence. PRIVATE means "
        "something about the speaker, mirror, room, previous interaction or "
        "external action. UNCLEAR means there is not enough context to tell. "
        "Reply with a single category.\nRequest: " + question
    )
    result = await _ollama(
        "chat",
        {
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "stream": False,
            "options": {"temperature": 0, "num_predict": 12},
        },
        10,
    )
    return result["message"]["content"].strip().upper() == "PUBLIC"


async def resolve_capabilities(
    model: str, question: str, previous: str | None
) -> list[Capability]:
    return list(
        dict.fromkeys(
            capability
            for capability, _ in await resolve_requests(model, question, previous)
        )
    )


# Explicit clause boundaries allow each independent request to retain its own
# permission check. Ordinary conjunctions inside a single request stay intact.
_CLAUSE = re.compile(
    r"(?:[?;]\s+|,?\s+and\s+)(?=(?:what|which|who|where|when|how|"
    r"tell me|read me|show me|recall)\b)",
    re.I,
)
_PROFILE_READ = re.compile(
    r"^(?:what(?: is|'s|’s| s) my name|"
    r"(?:what|which) name is on my (?:account|profile)|"
    r"(?:tell me|show me|read me) my (?:saved |profile |account )?name)[.!?]*$",
    re.I,
)
_NAME_DECLARATION = re.compile(r"^(?:no[, ]+)?(?:my name is|call me)\s+\S", re.I)


async def resolve_requests(
    model: str, question: str, previous: str | None
) -> list[tuple[Capability, str]]:
    parts = _CLAUSE.split(question, maxsplit=2)
    results = []
    for part in parts:
        part = part.strip()
        capabilities = await _resolve_clause(model, part, previous)
        results.extend((capability, part) for capability in capabilities)
    return results


async def _resolve_clause(
    model: str, question: str, previous: str | None
) -> list[Capability]:
    if _PROFILE_READ.fullmatch(question):
        return ["profile"]
    if is_recall(question):
        return ["memory"]
    if previous is None and _DEICTIC_ONLY.fullmatch(question):
        return ["unsupported"]
    plan = await select_capabilities(model, question, previous)
    selected = plan.selected()
    image = {"vision", "recent_vision"}
    # Independently check ordinary conversation that the planner would refuse
    # or send to a camera. A speaker-relative location still needs evidence.
    if (
        (selected == ["unsupported"] or (not previous and set(selected) == {"vision"}))
        and not _PAST_REFERENCE.search(question)
        and not _LOCAL_POSITION.search(question)
        and not unsupported_request(question)
        and await _public_scope(model, question)
    ):
        return ["chat"]
    if not image.intersection(selected):
        return selected
    need = await confirm_image_need(model, question, previous)
    remaining = [item for item in selected if item not in image]
    # A direct face-count question has a deterministic counter. Don't also
    # send a frame to the model unless there is a separate request.
    if remaining == ["faces"] and not re.search(r"\b(?:and|also)\b", question, re.I):
        return remaining
    if need == "PAST" or (
        need == "CURRENT" and plan.previous_image and not plan.current_image
    ):
        return ["recent_vision", *remaining]
    if need == "CURRENT":
        return ["vision", *remaining]
    if remaining:
        return remaining
    if previous is None and not _LOCAL_POSITION.search(question):
        return ["chat"]
    return ["unsupported"]


def _echoes_question(answer: str, question: str) -> bool:
    tokens = re.findall(r"\w+", answer.casefold())
    return bool(tokens) and tokens == re.findall(r"\w+", question.casefold())


def _has_visual_detail(image: str) -> bool:
    from PIL import Image, ImageStat

    with Image.open(io.BytesIO(base64.b64decode(image)), formats=("JPEG",)) as source:
        thumbnail = source.convert("RGB")
        thumbnail.thumbnail((96, 96))
        return max(ImageStat.Stat(thumbnail).stddev) >= 5


async def answer_image(
    image: str, question: str, previous: str | None, *, model: str = VISION_MODEL
) -> str:
    if not await run_in_threadpool(_has_visual_detail, image):
        return ""
    prompt = (
        "Answer the visual part of the question using only this image. "
        "Use the earlier question only to resolve a reference. "
        "Do not identify people, infer private facts, report actions, or guess. "
        "First determine whether the subject asked about is visible. A uniform "
        "background is not a visible object. If the subject is absent, obscured "
        "or unclear, set status to uncertain and answer to an empty string. "
        "Otherwise set status to observed and "
        "give a short answer about what is actually visible.\n"
        + json.dumps({"earlier_question": previous, "question": question})
    )
    result = await _ollama(
        "generate",
        {
            "model": model,
            "prompt": prompt,
            "format": ImageAnswer.model_json_schema(),
            "images": [image],
            "stream": False,
            "options": {"temperature": 0, "num_predict": 90},
        },
        15,
    )
    answer = ImageAnswer.model_validate_json(result["response"])
    if answer.status != "observed" or _echoes_question(answer.answer, question):
        return ""
    return answer.answer


def _reply(capability: Capability, status: ResultStatus, text: str) -> CapabilityResult:
    return CapabilityResult(
        capability=capability, status=status, display=text, spoken=text
    )


def _observation(sample: SightSample, model: str) -> Observation:
    return Observation(
        frame_id=sample.frame_id,
        captured_at=sample.captured_at,
        inferred_at=datetime.now(UTC),
        model=model,
    )


class CoreConversation:
    def __init__(
        self,
        sight: Sight,
        model: str | None,
        memory: CoreMemory,
        vision_model: str = VISION_MODEL,
    ) -> None:
        self.sight = sight
        self.model = model
        self.memory = memory
        self.vision_model = vision_model
        self._busy = asyncio.Lock()
        self._recent: OrderedDict[tuple, tuple[VisualTurn, ...]] = OrderedDict()

    def clear(self) -> None:
        self._recent.clear()

    async def respond(
        self, turn: CoreTurn, principal: AuthenticatedPrincipal
    ) -> list[CapabilityResult]:
        if self._busy.locked():
            return [
                _reply(
                    "unsupported", "unavailable", "I’m still answering another request."
                )
            ]
        async with self._busy:
            return await self._respond(turn, principal)

    async def _respond(
        self, turn: CoreTurn, principal: AuthenticatedPrincipal
    ) -> list[CapabilityResult]:
        if _NAME_DECLARATION.search(turn.message):
            return [
                _reply("unsupported", "unsupported", "I haven’t changed your profile.")
            ]
        if candidate := memory_candidate(turn.message):
            return [await run_in_threadpool(self._remember, turn, principal, candidate)]
        if not self.model and is_recall(turn.message):
            return [await run_in_threadpool(self._recall, principal, turn.message)]
        if not self.model:
            return [
                _reply(
                    "unsupported", "unavailable", "The local assistant is unavailable."
                )
            ]
        generation = self.sight.generation
        now = monotonic()
        while self._recent and next(iter(self._recent.values()))[-1].expires <= now:
            self._recent.popitem(last=False)
        key = (principal.device_id, principal.human_session_id, turn.conversation_id)
        history = tuple(
            item
            for item in self._recent.get(key, ())
            if item.generation == generation and item.expires > now
        )
        recent = history[-1] if history else None
        previous = recent.question if recent else None
        try:
            selected = await resolve_requests(self.model, turn.message, previous)
        except (AttributeError, ValueError, TypeError, KeyError, httpx.HTTPError):
            return [
                _reply(
                    "unsupported", "unavailable", "I couldn’t work out how to answer."
                ).model_copy(update={"reason": "planning_failed"})
            ]
        results = []
        for capability, question in selected:
            if capability == "vision":
                if generation != self.sight.generation:
                    results.append(_reply("vision", "unavailable", "I can’t tell."))
                    continue
                # Prior answers can identify a referent, but only a new frame
                # can provide evidence for the current question.
                visual_context = (
                    f"{recent.question}\nPrevious answer: {recent.answer}"
                    if recent
                    else None
                )
                result = await self._vision(question, visual_context)
                results.append(result)
                if result.observation and result.status == "answered":
                    entry = VisualTurn(
                        question,
                        result.display,
                        result.observation,
                        monotonic() + 60,
                        generation,
                    )
                    self._recent[key] = (*history[-3:], entry)
                    self._recent.move_to_end(key)
                    if len(self._recent) > 32:
                        self._recent.popitem(last=False)
            elif capability == "recent_vision":
                offset = 2 if _OLDER_REFERENCE.search(question) else 1
                observed = history[-offset] if len(history) >= offset else None
                if (
                    observed
                    and observed.expires > monotonic()
                    and generation == self.sight.generation
                ):
                    text = f"Earlier, the camera showed this: {observed.answer}"
                    results.append(
                        CapabilityResult(
                            capability=capability,
                            status="answered",
                            source="camera",
                            display=text,
                            spoken=text,
                            observation=observed.observation.model_copy(
                                update={"historical": True}
                            ),
                        )
                    )
                else:
                    results.append(
                        _reply(
                            capability,
                            "unavailable",
                            "I have no recent view to report.",
                        )
                    )
            elif capability == "faces":
                results.append(self._faces())
            elif capability == "profile":
                results.append(await run_in_threadpool(self._profile, principal))
            elif capability == "chat":
                results.append(await self._chat(question))
            elif capability == "memory":
                results.append(
                    await run_in_threadpool(self._recall, principal, question)
                )
            else:
                results.append(_reply(capability, "unsupported", "I can’t tell."))
        return results

    async def _vision(self, question: str, previous: str | None) -> CapabilityResult:
        try:
            answer, sample = await self.sight.infer(
                lambda image: answer_image(
                    image, question, previous, model=self.vision_model
                )
            )
        except SightUnavailable as error:
            return _reply("vision", "unavailable", "I can’t tell.").model_copy(
                update={"reason": error.reason}
            )
        except (
            HTTPException,
            httpx.HTTPError,
            ValueError,
            TypeError,
            KeyError,
            OSError,
            ImportError,
        ):
            return _reply("vision", "unavailable", "I can’t tell.").model_copy(
                update={"reason": "vision_provider_failed"}
            )
        observation = _observation(sample, self.vision_model)
        if not answer or guard_generated_reply(answer).startswith(
            "I don’t know your name"
        ):
            return CapabilityResult(
                capability="vision",
                status="uncertain",
                source="camera",
                display="I can’t tell.",
                spoken="I can’t tell.",
                observation=observation,
                reason="visual_answer_uncertain",
            )
        return CapabilityResult(
            capability="vision",
            status="answered",
            source="camera",
            display=answer,
            spoken=answer,
            observation=observation,
        )

    def _faces(self) -> CapabilityResult:
        sample = self.sight.fresh_sample()
        count = sample.frame.visible_faces if sample else None
        if sample is None or count is None:
            return _reply(
                "faces", "uncertain", "I can’t tell how many faces are visible."
            )
        text = f"Faces detected in the camera view: {count}."
        return CapabilityResult(
            capability="faces",
            status="answered",
            source="camera",
            display=text,
            spoken=text,
            observation=_observation(sample, "opencv-haar"),
        )

    def is_shared(self) -> bool:
        sample = self.sight.fresh_sample()
        return bool(sample and (sample.frame.visible_faces or 0) > 1)

    def _profile(self, principal: AuthenticatedPrincipal) -> CapabilityResult:
        try:
            user = active_household_user(principal)
        except HTTPException:
            return _reply(
                "profile",
                "denied",
                "I don’t know your name without a verified profile.",
            )
        if self.is_shared():
            return _reply(
                "profile", "denied", "I can’t show your profile name in a shared view."
            )
        return CapabilityResult(
            capability="profile",
            status="answered",
            source="verified_profile",
            display=f"Name on your profile: {user.display_name}",
            spoken="Your profile name is on screen.",
        )

    def _remember(self, turn, principal, candidate) -> CapabilityResult:
        if self.is_shared():
            return _reply(
                "remember", "denied", "I can’t save a personal fact in a shared view."
            )
        confidence = (
            consume(turn.voice_receipt, turn.message)
            if turn.source == "voice"
            else None
        )
        try:
            status, proposal = self.memory.ingest(
                principal, turn.conversation_id, candidate, turn.source, confidence
            )
        except HTTPException:
            return _reply("remember", "denied", "Unlock your profile to save a memory.")
        if proposal:
            result = _reply(
                "remember", "uncertain", "Please review the memory on screen."
            )
            return result.model_copy(update={"proposal": proposal})
        if status == "disabled":
            return _reply("remember", "denied", "That memory wasn’t saved.")
        return _reply(
            "remember",
            "answered",
            "That’s already saved."
            if status == "unchanged"
            else "I saved that preference.",
        )

    def _recall(self, principal, question) -> CapabilityResult:
        try:
            if self.is_shared():
                raise HTTPException(403)
            records = self.memory.recall(principal, question)
        except HTTPException:
            return _reply("memory", "denied", "I can’t show private memories here.")
        if not records:
            return _reply(
                "memory", "unavailable", "I couldn’t find a relevant saved memory."
            )
        return CapabilityResult(
            capability="memory",
            status="answered",
            source="household_memory",
            display=" · ".join(
                f"{MEMORY_LABELS[record.key]}: {record.value}" for record in records
            ),
            spoken="Your saved notes are on screen.",
            memories=records,
        )

    async def _chat(self, message: str) -> CapabilityResult:
        if refusal := unsupported_request(message):
            return _reply("chat", "unsupported", refusal)
        if _LOCAL_POSITION.search(message):
            return _reply("chat", "unsupported", "I can’t tell.")
        try:
            result = await _ollama(
                "generate",
                {
                    "model": self.model,
                    "stream": False,
                    "system": CHAT_SYSTEM
                    + " No camera, memory, identity or actions are available.",
                    "prompt": message,
                    "options": {"temperature": 0.35, "num_predict": 160},
                },
                30,
            )
            text = result["response"].strip()
            if not text:
                raise ValueError("Empty reply")
        except (AttributeError, ValueError, TypeError, KeyError, httpx.HTTPError):
            return _reply("chat", "unavailable", "The local assistant is unavailable.")
        guarded = guard_generated_reply(text[:850])
        if guarded != text[:850]:
            return _reply("chat", "unsupported", guarded)
        return CapabilityResult(
            capability="chat",
            status="answered",
            source="text_model",
            display=guarded,
            spoken=guarded,
        )
