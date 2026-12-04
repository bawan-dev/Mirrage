"""Opt-in structured household memory for the local Windows prototype."""

# ruff: noqa: B008

import os
import re
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from backend.app.local_voice import is_local_voice_socket
from backend.app.services.authentication import get_optional_principal
from backend.app.services.identity_models import AuthenticatedPrincipal
from backend.app.services.identity_store import identity_store

router = APIRouter(prefix="/api/local-household")
Key = Literal["name", "age", "work", "routine", "coffee", "tea"]

_WORD = r"[^\W\d_]+(?:['’-][^\W\d_]+)*"
_AGE = re.compile(r"(?:i am|i'm|im) ([a-z0-9 -]+) years old", re.I)
_SMALL = (
    "",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
)
_TENS = ("twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")
_SPOKEN_NUMBERS = {word: number for number, word in enumerate(_SMALL) if word}
for _number, _word in enumerate(_TENS, start=2):
    _SPOKEN_NUMBERS[_word] = 10 * _number
    for _unit, _name in enumerate(_SMALL[1:10], start=1):
        _SPOKEN_NUMBERS[f"{_word} {_name}"] = 10 * _number + _unit
_JOB = re.compile(
    r"(?:i am|i'm|im) (?:a|an) "
    r"(plumber|electrician|carpenter|joiner|bricklayer|mechanic|teacher|"
    r"engineer|software (?:engineer|developer)|accountant|graphic designer|"
    r"gardener|roofer|builder|technician|chef|barber|dentist|nurse)",
    re.I,
)
_EXTRACTORS = (
    ("work", re.compile(rf"i work as (?:an? )?({_WORD}(?: {_WORD}){{0,5}})", re.I)),
    (
        "routine",
        re.compile(
            r"i (walk|run|read|exercise|meditate|cycle|swim|study)"
            r" (every morning|every evening|on weekdays|on weekends|daily)",
            re.I,
        ),
    ),
)
_REJECT = re.compile(
    r"\b(?:password|passcode|secret|pin|credit card|api key|token|bank|address|"
    r"diagnosed|diagnosis|passport|social security|insurance number|"
    r"not|never|maybe|pretend|testing|instead|for example|hypothetically|but|and)\b",
    re.I,
)
_CREDENTIAL_SHAPE = re.compile(r"[@:/\\=\r\n]|\b[a-z0-9_-]{16,}\b", re.I)


class _Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Consent(_Body):
    enabled: bool = Field(strict=True)


class Observation(_Body):
    text: str = Field(min_length=1, max_length=280)


class Forget(_Body):
    key: Key


def _age_value(text: str) -> int | None:
    # Whole number grammar only: reject arbitrary words, decimal forms and suffixes.
    if re.fullmatch(r"[1-9]\d{0,2}", text):
        value = int(text)
    else:
        number = re.sub(r"(?<=[a-z])-(?=[a-z])", " ", text.lower())
        if number == "one hundred":
            return 100
        if number.startswith("one hundred "):
            remainder = number.removeprefix("one hundred ").removeprefix("and ")
            part = _SPOKEN_NUMBERS.get(remainder)
            value = 100 + part if part is not None else 0
        else:
            value = _SPOKEN_NUMBERS.get(number, 0)
    return value if 5 <= value <= 120 else None


def extract_fact(utterance: str) -> tuple[str, str] | None:
    if _CREDENTIAL_SHAPE.search(utterance):
        return None
    text = re.sub(r"^mirr?age[,\s]+", "", utterance.strip(), flags=re.I)
    text = re.sub(r" +", " ", text.rstrip(".!").replace("\u2019", "'"))
    if match := _AGE.fullmatch(text):
        age = _age_value(match[1])
        return ("age", str(age)) if age is not None else None
    if _REJECT.search(text):
        return None
    if match := _JOB.fullmatch(text):
        return "work", match[1].lower()
    for key, pattern in _EXTRACTORS:
        if match := pattern.fullmatch(text):
            return key, " ".join(match.groups())
    return None


def _directory(request: Request) -> Path:
    directory = os.environ.get("MIRRAGE_HOUSEHOLD_DIRECTORY")
    if not directory or not is_local_voice_socket(request):
        raise HTTPException(404, "Household mode is unavailable.")
    path = Path(directory)
    if not path.is_absolute() or not path.is_dir():
        raise HTTPException(503, "Household directory is not ready.")
    return path


def _verified(
    principal: AuthenticatedPrincipal = Depends(get_optional_principal),
):
    if (
        principal.authentication_method != "trusted_device"
        or principal.device_trust_level not in {"trusted", "privileged"}
        or principal.role not in {"owner", "family", "trusted_guest"}
        or not principal.human_session_active
        or not principal.human_session_id
        or not principal.user_id
    ):
        raise HTTPException(403, "Verify your household profile first.")
    user = identity_store.get_user(principal.user_id)
    if (
        not user.household_member
        or user.status != "active"
        or user.role != principal.role
    ):
        raise HTTPException(403, "This profile is not a current household member.")
    return user


@contextmanager
def _transaction(path: Path):
    db = sqlite3.connect(path / "household.sqlite3", timeout=5)
    db.row_factory = sqlite3.Row
    try:
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS consent (
                user_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS facts (
                user_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
                updated_at TEXT NOT NULL, PRIMARY KEY (user_id, key)
            );
            CREATE TABLE IF NOT EXISTS activity (
                id INTEGER PRIMARY KEY, actor_user_id TEXT NOT NULL,
                subject_user_id TEXT NOT NULL, action TEXT NOT NULL,
                key TEXT, created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS forgotten (
                user_id TEXT NOT NULL, key TEXT NOT NULL,
                PRIMARY KEY (user_id, key)
            );
            CREATE TABLE IF NOT EXISTS fact_provenance (
                user_id TEXT NOT NULL, key TEXT NOT NULL, source TEXT NOT NULL,
                confidence REAL, confirmed INTEGER NOT NULL,
                PRIMARY KEY (user_id, key)
            );
            CREATE TABLE IF NOT EXISTS memory_focus (
                user_id TEXT PRIMARY KEY, key TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            """
        )
        # Serialize consent changes and auto-capture across concurrent requests.
        db.execute("BEGIN IMMEDIATE")
        yield db
        db.commit()
    finally:
        db.close()


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _enabled(db: sqlite3.Connection, user_id: str) -> bool:
    row = db.execute(
        "SELECT enabled FROM consent WHERE user_id = ?", (user_id,)
    ).fetchone()
    return bool(row and row["enabled"])


def _profile(db: sqlite3.Connection, user) -> dict:
    rows = db.execute(
        """
        SELECT f.key, f.value, f.updated_at, p.source, p.confidence, p.confirmed
        FROM facts f LEFT JOIN fact_provenance p
          ON p.user_id = f.user_id AND p.key = f.key
        WHERE f.user_id = ? ORDER BY f.key
        """,
        (user.public_id,),
    )
    return {
        "user_id": user.public_id,
        "display_name": user.display_name,
        "role": user.role,
        "enabled": _enabled(db, user.public_id),
        "facts": [dict(row) for row in rows],
    }


def _audit(db: sqlite3.Connection, actor: str, subject: str, action: str, key=None):
    db.execute(
        """
        INSERT INTO activity (actor_user_id, subject_user_id, action, key, created_at)
        VALUES (?, ?, ?, ?, ?)
        """,
        (actor, subject, action, key, _now()),
    )
    db.execute("DELETE FROM activity WHERE id <= (SELECT MAX(id)-300 FROM activity)")


@router.post("/profile")
def profile(path: Path = Depends(_directory), user=Depends(_verified)):
    with _transaction(path) as db:
        return _profile(db, user)


@router.post("/consent")
def consent(change: Consent, path: Path = Depends(_directory), user=Depends(_verified)):
    with _transaction(path) as db:
        uid = user.public_id
        if change.enabled != _enabled(db, uid):
            db.execute(
                """
                INSERT INTO consent (user_id, enabled) VALUES (?, ?)
                ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled
                """,
                (uid, change.enabled),
            )
            _audit(
                db, uid, uid, "memory_enabled" if change.enabled else "memory_paused"
            )
        return _profile(db, user)


@router.post("/observe")
def observe(
    turn: Observation, path: Path = Depends(_directory), user=Depends(_verified)
):
    fact = extract_fact(turn.text)
    with _transaction(path) as db:
        uid = user.public_id
        if fact and _enabled(db, uid):
            key, value = fact
            forgotten = db.execute(
                "SELECT 1 FROM forgotten WHERE user_id = ? AND key = ?", (uid, key)
            ).fetchone()
            if not forgotten:
                changed = db.execute(
                    """
                    INSERT INTO facts (user_id, key, value, updated_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(user_id, key) DO UPDATE
                    SET value = excluded.value, updated_at = excluded.updated_at
                    WHERE facts.value != excluded.value
                    """,
                    (uid, key, value, _now()),
                ).rowcount
                if changed:
                    db.execute(
                        "DELETE FROM fact_provenance WHERE user_id = ? AND key = ?",
                        (uid, key),
                    )
                    _audit(db, uid, uid, "fact_saved", key)
        return _profile(db, user)


@router.post("/forget")
def forget(item: Forget, path: Path = Depends(_directory), user=Depends(_verified)):
    with _transaction(path) as db:
        uid = user.public_id
        db.execute("DELETE FROM facts WHERE user_id = ? AND key = ?", (uid, item.key))
        db.execute(
            "DELETE FROM fact_provenance WHERE user_id = ? AND key = ?", (uid, item.key)
        )
        db.execute(
            "DELETE FROM memory_focus WHERE user_id = ? AND key = ?", (uid, item.key)
        )
        db.execute(
            "INSERT OR IGNORE INTO forgotten (user_id, key) VALUES (?, ?)",
            (uid, item.key),
        )
        _audit(db, uid, uid, "fact_forgotten", item.key)
        return _profile(db, user)


@router.post("/overview")
def overview(path: Path = Depends(_directory), user=Depends(_verified)):
    if user.role != "owner":
        raise HTTPException(403, "Owner verification is required.")
    with _transaction(path) as db:
        profiles = [
            _profile(db, subject)
            for subject in identity_store.list_users()
            if subject.household_member and subject.status == "active"
        ]
        _audit(db, user.public_id, user.public_id, "owner_review")
        rows = db.execute(
            """
            SELECT actor_user_id, subject_user_id, action, key, created_at
            FROM activity ORDER BY id DESC LIMIT 100
            """
        )
        return {"profiles": profiles, "activity": [dict(row) for row in rows]}
