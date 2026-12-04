"""Short-lived recognition evidence. Never keeps the recognised text."""

from collections import OrderedDict
from hashlib import sha256
from threading import Lock
from time import monotonic
from uuid import UUID, uuid4

_lock = Lock()
_receipts: OrderedDict[UUID, tuple[float, bytes, float | None]] = OrderedDict()


def issue(text: str, confidence: float | None) -> str:
    with _lock:
        while len(_receipts) >= 32:
            _receipts.popitem(last=False)
        receipt = uuid4()
        _receipts[receipt] = (
            monotonic() + 30,
            sha256(text.encode()).digest(),
            confidence,
        )
    return str(receipt)


def consume(receipt: UUID | None, text: str) -> float | None:
    if receipt is None:
        return None
    with _lock:
        evidence = _receipts.pop(receipt, None)
    if (
        evidence
        and evidence[0] > monotonic()
        and evidence[1] == sha256(text.encode()).digest()
    ):
        return evidence[2]
    return None
