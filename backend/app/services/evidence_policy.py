"""Conservative guards for conversation without tool evidence.

These rules are a baseline. They do not turn arbitrary model prose into
verified observations or replace capability selection.
"""

import re
import unicodedata

_VISUAL_REQUEST = re.compile(
    r"\b(?:"
    r"you (?:can )?(?:see|seeing|spot|make out|looking at)|"
    r"(?:describe|look at|identify|recognise|recognize) "
    r"(?:this|that|the room|my surroundings)|"
    r"(?:i am|am i|i m) (?:holding|wearing|showing)|"
    r"(?:my|the) (?:camera (?:view|feed)|surroundings)|"
    r"how many (?:fingers|hands|faces)\b"
    r")\b"
)
_IDENTITY_REQUEST = re.compile(
    r"\b(?:my name|name of mine|who (?:am i|i am)|"
    r"(?:do you |can you )?(?:recognise|recognize|identify) me|"
    r"(?:name|identify) (?:the person|the people) (?:here|in (?:the|this) room)|"
    r"call me)\b"
)
_VISUAL_CLAIM = re.compile(
    r"\bi (?:can |could |currently )?(?:see|spot|make out|noticed|detected)"
    r"\b(?! (?:why|how|what|if)\b)|"
    r"\b(?:you (?:are|re) (?:holding|wearing)|in (?:my|the) camera view)\b"
)
_IDENTITY_CLAIM = re.compile(r"\b(?:your name is|i (?:recognise|recognize) you as)\b")


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).casefold()
    return " ".join(re.findall(r"[^\W_]+", text))


def unsupported_request(message: str) -> str | None:
    """Return a deterministic reply if this text route lacks required evidence."""
    text = _normalize(message)
    if _IDENTITY_REQUEST.search(text):
        return "I don’t know your name without a verified profile."
    if _VISUAL_REQUEST.search(text):
        return "I can’t tell."
    return None


def guard_generated_reply(reply: str) -> str:
    """Catch common unsupported claims even on an ordinary chat turn."""
    text = _normalize(reply)
    if _IDENTITY_CLAIM.search(text):
        return "I don’t know your name without a verified profile."
    if _VISUAL_CLAIM.search(text):
        return "I can’t tell."
    return reply
