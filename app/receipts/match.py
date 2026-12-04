"""Which catalogue item a receipt line is.

Two steps, cheapest first:

  1. **Rules.** The channel-price parser's exact-name matcher: an item's Arabic
     name, its aliases, and the market words it already knows («رز» is rice).
     No model call at all.
  2. **The matcher**, only for lines the rules cannot settle. A shortlist of
     likely items is built by shared words, then one request per receipt asks
     a typed choice per line: which of these, or none. Jev answers with a
     calibrated confidence; the mock answers offline for tests.

Like the classifier, the matcher labels and the code decides: a line is taken
only at or above `CONFIDENCE_THRESHOLD`, and everything else is asked.
"""

from __future__ import annotations

from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Protocol

from app.config import settings
from app.importers.telegram_prices import _words
from app.redact import redact

NONE = "none"


@dataclass(frozen=True)
class Candidate:
    slug: str
    name_ar: str
    name_en: str


@dataclass(frozen=True)
class Choice:
    slug: str | None
    confidence: float


class LineMatcher(Protocol):
    async def choose(
        self, shop: str, lines: list[tuple[str, list[Candidate]]]
    ) -> list[Choice]: ...

    async def aclose(self) -> None: ...


def _name_words(name: str) -> list[str]:
    return [w for w in _words(name) if len(w) >= 2]


def _close(a: str, b: str) -> bool:
    # OCR drops or doubles a letter («سكرر»); one wrong letter in a short word
    # is still the word.
    return a == b or (min(len(a), len(b)) >= 3 and SequenceMatcher(None, a, b).ratio() >= 0.8)


def shortlist(text: str, items: dict[str, dict], limit: int = 5) -> list[str]:
    """Slugs whose names share words with the line, best first."""
    words = set(_name_words(text))
    if not words:
        return []
    scored: list[tuple[float, str]] = []
    for slug, info in items.items():
        best = 0.0
        for name in [info["name_ar"], *info.get("aliases_ar", [])]:
            nw = _name_words(name)
            if not nw:
                continue
            hits = sum(1 for w in nw if any(_close(w, x) for x in words))
            best = max(best, hits / len(nw))
        if best > 0:
            scored.append((best, slug))
    scored.sort(key=lambda s: (-s[0], s[1]))
    return [slug for _, slug in scored[:limit]]


class MockLineMatcher:
    """Offline: confident only when every word of the first candidate's name is
    on the line. Anything less is asked, which is the safe direction."""

    async def choose(self, shop, lines):
        out = []
        for text, candidates in lines:
            if not candidates:
                out.append(Choice(None, 0.0))
                continue
            words = set(_name_words(text))
            top = candidates[0]
            if set(_name_words(top.name_ar)) <= words:
                out.append(Choice(top.slug, 0.9))
            else:
                out.append(Choice(top.slug, 0.4))
        return out

    async def aclose(self) -> None:
        return None


class JevLineMatcher:
    """One System One request per receipt, one choice question per line.

    Only the shop name and the lines go, redacted. Questions are evaluated in
    parallel, so a twelve-line receipt is still one round trip.
    """

    def __init__(self) -> None:
        from app.classify.jev import JevClassifier

        self._jev = JevClassifier()

    @staticmethod
    def payload(shop: str, lines: list[tuple[str, list[Candidate]]], model: str) -> dict:
        listed = "\n".join(f"{n}. {redact(text)}" for n, (text, _) in enumerate(lines, 1))
        state = (
            "A shop receipt from a household in Gaza, read by OCR, so letters may be "
            "missing or wrong.\n"
            f"Shop: {redact(shop) or 'not printed'}\n"
            f"Lines:\n{listed}"
        )
        questions = {}
        for n, (text, candidates) in enumerate(lines, 1):
            criteria = {c.slug: f"{c.name_ar} ({c.name_en})" for c in candidates}
            criteria[NONE] = "None of these: a different product, or not a product at all"
            questions[f"line_{n}"] = {
                "type": "choice",
                "instructions": f"What was bought on line {n}: «{redact(text)}»?",
                "criteria": criteria,
            }
        return {"state": state, "model": model, "questions": questions}

    async def choose(self, shop, lines):
        if not lines:
            return []
        data = await self._jev._post(self.payload(shop, lines, self._jev._model))
        answers = data.get("answers", {})
        out = []
        for n, (_, candidates) in enumerate(lines, 1):
            answer = answers.get(f"line_{n}", {})
            slug = answer.get("choice")
            if slug not in {c.slug for c in candidates}:
                # «none», or a malformed answer: either way, not a match.
                out.append(Choice(None, float(answer.get("confidence", 0.0) or 0.0)))
                continue
            out.append(Choice(slug, float(answer.get("confidence", 0.0) or 0.0)))
        return out

    async def aclose(self) -> None:
        await self._jev.aclose()


def build_line_matcher() -> LineMatcher:
    backend = settings.receipt_matcher.lower()
    if backend == "jev":
        return JevLineMatcher()
    if backend == "mock":
        return MockLineMatcher()
    raise ValueError(f"Unknown RECEIPT_MATCHER: {settings.receipt_matcher!r}")
