"""Scoped Household facts, with expiring proposals and no transcript storage."""

import re
from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Lock
from time import monotonic
from uuid import UUID, uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from backend.app.local_household import (
    _audit,
    _enabled,
    _now,
    _transaction,
    _verified,
    extract_fact,
)
from backend.app.services.identity_models import AuthenticatedPrincipal
from backend.app.services.identity_store import IdentityNotFoundError
from backend.app.services.relationship_store import relationship_store

LABELS = {
    "age": "Age",
    "work": "Work",
    "routine": "Routine",
    "coffee": "Coffee preference",
    "tea": "Tea preference",
}
_DRINK = re.compile(
    r"i (?:take|like|prefer) my (coffee|tea) "
    r"(black|plain|strong|weak|iced|hot|without sugar|with sugar|"
    r"with milk|with oat milk|with cream)",
    re.I,
)
_QUERY = re.compile(
    r"\b(?:remember|recall|saved|memories|preferences|know about me|"
    r"take my (?:coffee|tea)|"
    r"do i (?:take|like|prefer|do|work)|my (?:age|job|routine)|how old am i)\b",
    re.I,
)
_TOPICS = {
    "coffee": r"\bcoffee\b",
    "tea": r"\btea\b",
    "age": r"\b(?:age|old)\b",
    "work": r"\b(?:job|work|occupation)\b",
    "routine": r"\b(?:routine|schedule|habit|every day)\b",
}
_GENERAL = re.compile(r"\b(?:about me|memories|preferences|saved facts)\b", re.I)
_FOLLOW_FOCUS = re.compile(r"\b(?:about (?:that|it)|remember (?:that|it))\b", re.I)
_PREFERENCE_QUERY = re.compile(
    r"\bhow\b.*\b(?:make|prepare|serve|take|like|prefer)\b.*\b(?:coffee|tea)\b", re.I
)


class MemoryConfirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    proposal_id: UUID
    conversation_id: UUID
    accept: bool = Field(strict=True)


class MemoryProposal(BaseModel):
    id: UUID
    label: str
    value: str
    reason: str
    previous_value: str | None = None


class MemoryEvidence(BaseModel):
    key: str
    value: str
    updated_at: str
    source: str | None
    confidence: float | None
    confirmed: bool | None


@dataclass(frozen=True, slots=True)
class _Pending:
    scope: tuple[str | None, str | None, str | None, UUID]
    key: str
    value: str
    previous: tuple[str, str] | None
    consent_version: int | None
    source: str
    confidence: float | None
    expires: float


def active_household_user(principal: AuthenticatedPrincipal):
    try:
        user = _verified(principal)
        current = relationship_store.get_human_session(
            principal.human_session_id, user.public_id
        )
        if (
            current.device_id == principal.device_id
            and current.status == "active"
            and datetime.fromisoformat(current.expires_at) > datetime.now(UTC)
        ):
            return user
    except (HTTPException, IdentityNotFoundError):
        pass
    raise HTTPException(403, "Verify your household profile first.")


def memory_candidate(message: str) -> tuple[str, str] | None:
    text = re.sub(r"^(?:please )?remember (?:that )?", "", message.strip(), flags=re.I)
    if match := _DRINK.fullmatch(text.rstrip(".!")):
        return match[1].lower(), match[2].lower()
    return extract_fact(text) if len(text) <= 280 else None


def is_recall(message: str) -> bool:
    return bool(
        (_QUERY.search(message) or _PREFERENCE_QUERY.search(message))
        and re.search(r"\b(?:me|my|i|about it|about that|saved)\b", message, re.I)
    )


def _scope(principal, conversation_id):
    return (
        principal.user_id,
        principal.device_id,
        principal.human_session_id,
        conversation_id,
    )


def _existing(db, user_id, key):
    row = db.execute(
        "SELECT value, updated_at FROM facts WHERE user_id = ? AND key = ?",
        (user_id, key),
    ).fetchone()
    return (row["value"], row["updated_at"]) if row else None


def _forget_barrier(db, user_id, key):
    return db.execute(
        "SELECT 1 FROM forgotten WHERE user_id = ? AND key = ?", (user_id, key)
    ).fetchone()


def _focus(db, user_id, key):
    db.execute(
        "INSERT INTO memory_focus VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE "
        "SET key=excluded.key, updated_at=excluded.updated_at",
        (user_id, key, _now()),
    )


def _consent_version(db, user_id):
    return db.execute(
        "SELECT MAX(id) FROM activity WHERE subject_user_id=? "
        "AND action IN ('memory_enabled', 'memory_paused')",
        (user_id,),
    ).fetchone()[0]


def _save(db, user_id, key, value, source, confidence, confirmed):
    db.execute(
        "INSERT INTO facts VALUES (?, ?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE "
        "SET value=excluded.value, updated_at=excluded.updated_at",
        (user_id, key, value, _now()),
    )
    db.execute(
        "INSERT INTO fact_provenance VALUES (?, ?, ?, ?, ?) "
        "ON CONFLICT(user_id, key) DO UPDATE SET source=excluded.source, "
        "confidence=excluded.confidence, confirmed=excluded.confirmed",
        (user_id, key, source, confidence, confirmed),
    )
    _focus(db, user_id, key)
    _audit(db, user_id, user_id, "fact_confirmed" if confirmed else "fact_saved", key)


class CoreMemory:
    def __init__(self, directory: Path):
        self.directory = directory
        self._pending: OrderedDict[UUID, _Pending] = OrderedDict()
        self._lock = Lock()

    def ingest(self, principal, conversation_id, candidate, source, confidence):
        user = active_household_user(principal)
        key, value = candidate
        if key not in LABELS:
            raise HTTPException(422, "This kind of fact cannot be saved.")
        with _transaction(self.directory) as db:
            if not _enabled(db, user.public_id) or _forget_barrier(
                db, user.public_id, key
            ):
                return "disabled", None
            previous = _existing(db, user.public_id, key)
            consent_version = _consent_version(db, user.public_id)
            if previous and previous[0].casefold() == value.casefold():
                _focus(db, user.public_id, key)
                return "unchanged", None
            reason = (
                "This differs from your saved value."
                if previous
                else "Please review this personal fact."
                if key not in ("coffee", "tea")
                else "Please check that I heard you correctly."
            )
            clear = source == "typed" or (confidence is not None and confidence >= 0.93)
            if previous is None and key in ("coffee", "tea") and clear:
                _save(db, user.public_id, key, value, source, confidence, False)
                return "saved", None
        proposal_id = uuid4()
        scope = _scope(principal, conversation_id)
        with self._lock:
            for pending_id, pending in list(self._pending.items()):
                if pending.expires <= monotonic() or (
                    pending.scope == scope and pending.key == key
                ):
                    del self._pending[pending_id]
            while len(self._pending) >= 32:
                self._pending.popitem(last=False)
            self._pending[proposal_id] = _Pending(
                scope,
                key,
                value,
                previous,
                consent_version,
                source,
                confidence,
                monotonic() + 120,
            )
        return "proposal", MemoryProposal(
            id=proposal_id,
            label=LABELS[key],
            value=value,
            reason=reason,
            previous_value=previous[0] if previous else None,
        )

    def confirm(self, principal, request: MemoryConfirmation) -> None:
        user = active_household_user(principal)
        with self._lock:
            pending = self._pending.get(request.proposal_id)
            if (
                not pending
                or pending.expires <= monotonic()
                or pending.scope != _scope(principal, request.conversation_id)
            ):
                raise HTTPException(404, "No active memory proposal.")
            del self._pending[request.proposal_id]
        if not request.accept:
            return
        with _transaction(self.directory) as db:
            if (
                not _enabled(db, user.public_id)
                or _consent_version(db, user.public_id) != pending.consent_version
                or _forget_barrier(db, user.public_id, pending.key)
                or _existing(db, user.public_id, pending.key) != pending.previous
            ):
                raise HTTPException(409, "The memory changed. Please ask again.")
            _save(
                db,
                user.public_id,
                pending.key,
                pending.value,
                pending.source,
                pending.confidence,
                True,
            )

    def recall(self, principal, question: str) -> list[MemoryEvidence]:
        user = active_household_user(principal)
        with _transaction(self.directory) as db:
            if not _enabled(db, user.public_id):
                return []
            keys = {
                key
                for key, pattern in _TOPICS.items()
                if re.search(pattern, question, re.I)
            }
            if not keys and _GENERAL.search(question):
                keys = set(LABELS)
            if not keys and _FOLLOW_FOCUS.search(question):
                focus = db.execute(
                    "SELECT key, updated_at FROM memory_focus WHERE user_id = ?",
                    (user.public_id,),
                ).fetchone()
                if focus and datetime.fromisoformat(focus["updated_at"]) > datetime.now(
                    UTC
                ) - timedelta(days=1):
                    keys.add(focus["key"])
            records = db.execute(
                """
                SELECT f.key, f.value, f.updated_at, p.source, p.confidence, p.confirmed
                FROM facts f LEFT JOIN fact_provenance p
                  ON p.user_id=f.user_id AND p.key=f.key
                WHERE f.user_id=? ORDER BY f.updated_at DESC
                """,
                (user.public_id,),
            )
            found = [
                MemoryEvidence.model_validate(dict(row))
                for row in records
                if row["key"] in LABELS and row["key"] in keys
            ]
            if len(found) == 1:
                _focus(db, user.public_id, found[0].key)
            return found
