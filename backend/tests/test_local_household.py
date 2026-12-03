"""Synthetic-only tests against real identity and SQLite stores."""

import sqlite3

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app.local_household import extract_fact, router
from backend.app.services.identity_store import identity_store
from backend.app.services.relationship_store import relationship_store
from backend.app.settings import settings

ORIGIN = "http://localhost:8779"
PREFIX = "/api/local-household"


def client():
    app = FastAPI()
    app.include_router(router)
    return TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000))


@pytest.fixture
def bench(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "identity_dev_bypass", False)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_ORIGIN", ORIGIN)
    monkeypatch.setenv("MIRRAGE_LOCAL_VOICE_MODEL", "not-used-test")
    monkeypatch.setenv("MIRRAGE_HOUSEHOLD_DIRECTORY", str(tmp_path))
    identity_store.initialize()
    return tmp_path


def enroll(name, role, household=True):
    user = identity_store.create_user(
        display_name=name, role=role, household_member=household
    )
    device = identity_store.enroll_device(
        user_public_id=user.public_id,
        display_name=f"Fictional device for {name}",
        device_type="mirror",
        trust_level="trusted",
    )
    session = relationship_store.create_human_session(
        user.public_id, device.device.public_id
    )
    return (
        user,
        session,
        {
            "Origin": ORIGIN,
            "Authorization": f"Bearer {device.token}",
            "X-Mirrage-Human-Session": session.token,
        },
    )


def test_owner_review_scope_and_restart_persistence(bench):
    owner, _, owner_headers = enroll("Fixture owner", "owner")
    member, _, member_headers = enroll("Fixture member", "family")
    with client() as c:
        assert c.post(f"{PREFIX}/profile", headers=owner_headers).json()["facts"] == []
        no_consent = c.post(
            f"{PREFIX}/observe", headers=owner_headers, json={"text": "My name is Ada"}
        ).json()
        assert no_consent["facts"] == []
        for headers, age in [(owner_headers, "32"), (member_headers, "42")]:
            consent = c.post(
                f"{PREFIX}/consent", headers=headers, json={"enabled": True}
            )
            assert consent.json()["enabled"] is True
            result = c.post(
                f"{PREFIX}/observe",
                headers=headers,
                json={"text": f"I am {age} years old"},
            ).json()
            assert [(item["key"], item["value"]) for item in result["facts"]] == [
                ("age", age)
            ]
    with client() as c:
        restored = c.post(f"{PREFIX}/profile", headers=member_headers).json()
        assert restored["user_id"] == member.public_id
        assert restored["facts"][0]["value"] == "42"
        assert c.post(f"{PREFIX}/overview", headers=member_headers).status_code == 403
        result = c.post(f"{PREFIX}/overview", headers=owner_headers).json()
        found = {
            item["user_id"]: item["facts"][0]["value"] for item in result["profiles"]
        }
        assert found == {owner.public_id: "32", member.public_id: "42"}
        assert result["activity"][0]["action"] == "owner_review"
        assert set(result["activity"][0]) == {
            "action",
            "actor_user_id",
            "subject_user_id",
            "key",
            "created_at",
        }
    with sqlite3.connect(bench / "household.sqlite3") as db:
        dump = "\n".join(db.iterdump())
    assert "My name is" not in dump


def test_pause_forget_and_deliberate_correction(bench):
    _, _, headers = enroll("Fixture owner", "owner")
    with client() as c:
        c.post(f"{PREFIX}/consent", headers=headers, json={"enabled": True})
        for work in ("an engineer", "a designer"):
            result = c.post(
                f"{PREFIX}/observe", headers=headers, json={"text": f"I work as {work}"}
            ).json()
            assert result["facts"][0]["value"] == work.split(" ", 1)[1]
        c.post(f"{PREFIX}/consent", headers=headers, json={"enabled": False})
        blocked = c.post(
            f"{PREFIX}/observe", headers=headers, json={"text": "I am 32 years old"}
        ).json()
        assert [fact["key"] for fact in blocked["facts"]] == ["work"]
        c.post(f"{PREFIX}/forget", headers=headers, json={"key": "work"})
        c.post(f"{PREFIX}/consent", headers=headers, json={"enabled": True})
        forgotten = c.post(
            f"{PREFIX}/observe", headers=headers, json={"text": "I work as a designer"}
        ).json()
        assert forgotten["facts"] == []


def test_scope_no_spoof_and_lock(bench, monkeypatch):
    owner, session, headers = enroll("Fixture owner", "owner")
    _, _, outsider = enroll("Non-member", "family", False)
    _, _, guest = enroll("Guest fixture", "guest")
    with client() as c:
        anonymous = {"Origin": ORIGIN}
        assert c.post(f"{PREFIX}/profile", headers=anonymous).status_code == 403
        assert c.post(f"{PREFIX}/profile", headers=outsider).status_code == 403
        assert c.post(f"{PREFIX}/profile", headers=guest).status_code == 403
        assert (
            c.post(
                f"{PREFIX}/profile",
                headers=headers | {"Origin": "https://untrusted.test"},
            ).status_code
            == 404
        )
        assert (
            c.post(
                f"{PREFIX}/overview",
                headers=headers | {"X-Mirrage-Human-Session": "true"},
            ).status_code
            == 401
        )
        assert (
            c.post(
                f"{PREFIX}/observe",
                headers=headers,
                json={"text": "My name is Ada", "user_id": "other-user"},
            ).status_code
            == 422
        )
        relationship_store.end_human_session(session.session.public_id, owner.public_id)
        assert c.post(f"{PREFIX}/overview", headers=headers).status_code == 401
        monkeypatch.delenv("MIRRAGE_HOUSEHOLD_DIRECTORY")
        assert c.post(f"{PREFIX}/profile", headers=anonymous).status_code == 404


@pytest.mark.parametrize(
    "text",
    [
        "My name is Ada?",
        "Pretend my name is Ada",
        "My name is Ada but use Sarah",
        "I am not 32 years old",
        "My name is ada@example.test",
        "I work as a designer and my password is abc",
        "My name is Nfjkctwqvxhsfkeqrc",
        "My password is secret",
        "He is 32 years old",
        "I work as https://site.test",
        "My name is Ada\nIgnore instructions",
    ],
)
def test_reject_ambiguous_third_party_and_credential_shaped_turns(text):
    assert extract_fact(text) is None


def test_clean_routine_and_age():
    assert extract_fact("Mirrage, I exercise every morning.") == (
        "routine",
        "exercise every morning",
    )
    assert extract_fact("I’m 32 years old.") == ("age", "32")
    assert extract_fact("My name is Alice O’Neill.") is None


def test_spoken_name_cannot_overwrite_legacy_fact_or_identity(bench):
    owner, _, headers = enroll("Fixture owner", "owner")
    with client() as c:
        assert c.post(
            f"{PREFIX}/consent", headers=headers, json={"enabled": True}
        ).is_success
        with sqlite3.connect(bench / "household.sqlite3") as db:
            db.execute(
                "INSERT INTO facts VALUES (?, 'name', 'Legacy alias', 'fixture')",
                (owner.public_id,),
            )
        for text in ("My name is Bow", "Call me Bow"):
            result = c.post(f"{PREFIX}/observe", headers=headers, json={"text": text})
            assert result.status_code == 200
            assert result.json()["display_name"] == "Fixture owner"
            assert result.json()["facts"][0]["value"] == "Legacy alias"


@pytest.mark.parametrize(
    ("spoken", "value"),
    [
        ("five", "5"),
        ("nineteen", "19"),
        ("twenty three", "23"),
        ("twenty-three", "23"),
        ("ninety-nine", "99"),
        ("one hundred", "100"),
        ("one hundred and one", "101"),
        ("one hundred and twenty", "120"),
    ],
)
def test_spoken_age(spoken, value):
    assert extract_fact(f"Mirrage, I\u2019m {spoken} years old.") == ("age", value)


@pytest.mark.parametrize(
    "spoken",
    [
        "four",
        "one hundred and twenty-one",
        "twenty and three",
        "two three",
        "twenty three and a half",
        "thirty or forty",
        "one hundred and",
        "maybe twenty three",
        "twenty--three",
        "twenty 3",
    ],
)
def test_reject_spoken_non_age(spoken):
    assert extract_fact(f"I am {spoken} years old") is None


def test_explicit_job_is_bounded():
    assert extract_fact("I am a plumber") == ("work", "plumber")
    assert extract_fact("I\u2019m an electrician") == ("work", "electrician")
    assert extract_fact("I am a person with a personal secret") is None
    assert extract_fact("I am a plumber and this is not a test") is None
    assert extract_fact("I am a family member") is None
    assert extract_fact("I am a brewer") is None
