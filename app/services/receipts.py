"""From OCR text to dated prices, asking only about what the app is unsure of.

A receipt's lines are the household's own prices, first-hand and dated, which
is the most trusted kind of observation there is (`receipt`, weight 1.0). So a
line becomes a price only when the app is sure of three things:

  * **the item**: an exact catalogue name, or the matcher at or above
    `CONFIDENCE_THRESHOLD`;
  * **the quantity**: printed on the line (5ك, 500غ, لتر, حبة, طبق بيض, «2 ×»).
    It is never inferred: «بندورة 6.00» could be one kilo or two, and a price
    per kilo that is off by half is worse than none;
  * **the unit agrees**: a line that says «لتر» is not something sold by
    weight, whatever its name matched («زيت ذرة» is oil, not corn).

Everything else stays on the receipt for the household to answer, and their
answer is final: it is never overwritten by the app.
"""

from __future__ import annotations

import re
from datetime import date
from functools import lru_cache

from sqlmodel import Session, select

from app.config import settings
from app.importers.telegram_prices import _alias_index, _quantity, catalogue_items, match_item
from app.models import (
    Currency,
    Item,
    PriceObservation,
    PriceSource,
    Receipt,
    ReceiptLine,
    ReceiptLineState,
    Unit,
    Vendor,
)
from app.receipts.match import Candidate, LineMatcher, shortlist
from app.receipts.parse import parse
from app.redact import redact
from app.services import prices


@lru_cache(maxsize=1)
def _catalogue() -> dict[str, dict]:
    return catalogue_items()


def _items(session: Session) -> tuple[dict[str, Item], dict[str, dict]]:
    """The items in this database, with every Arabic name the catalogues know.

    Unit and role come from the database, so a household's correction to an
    item counts here too.
    """
    rows = {i.slug: i for i in session.exec(select(Item))}
    known = _catalogue()
    info: dict[str, dict] = {}
    for slug, item in rows.items():
        base = known.get(slug, {})
        aliases = list(base.get("aliases_ar", []))
        if base.get("name_ar") and base["name_ar"] != item.name_ar:
            aliases.append(base["name_ar"])
        info[slug] = {
            "name_ar": item.name_ar,
            "aliases_ar": aliases,
            "unit": item.unit.value,
            "role": item.role.value,
            "shelf_life": item.shelf_life.value,
        }
    return rows, info


def line_quantity(name: str, count: float | None, item: Item) -> tuple[float | None, str]:
    """(quantity in the item's unit, problem). Only what the line says."""
    # Receipts print the product first: «بيض طبق», where a market post says
    # «طبق بيض». Same tray of thirty.
    name = re.sub(r"بيض\s+(?:ال)?(طبق|كرتونه)", r"\1 بيض", name)
    qty, _unit, _raw, inferred, problem = _quantity(
        name, item.unit.value, item.role.value, item.shelf_life.value
    )
    if problem == "unit_mismatch":
        return None, "unit_mismatch"
    if qty > 0 and not inferred:
        return qty * (count or 1), ""
    if count:
        if item.unit is Unit.PIECE and count == int(count):
            return count, ""
        if item.unit in (Unit.GRAM, Unit.ML) and count != int(count):
            # «1.250 × 12.00» with no unit word: weighed at the scale, priced
            # per kilo or litre.
            return round(count * 1000, 3), ""
    return None, "no_quantity"


def _vendor(session: Session, shop: str) -> Vendor | None:
    if not shop:
        return None
    from app.notes import CleanNote
    from app.services.vendors import resolve
    from app.tidy import display_name, match_key

    key = match_key(shop)
    if not key:
        return None
    note = CleanNote(
        raw=shop,
        redacted=redact(shop),
        english=shop,
        vendor_name=display_name(shop),
        match_key=key,
        translated=False,
    )
    return resolve(session, note)


def _price(session: Session, receipt: Receipt, line: ReceiptLine, item: Item | None) -> None:
    """Make the line's price observation agree with the line: one, or none."""
    if line.price_id is not None:
        old = session.get(PriceObservation, line.price_id)
        if old is not None:
            session.delete(old)
        line.price_id = None
    if item is None or not line.quantity:
        return
    obs = prices.record(
        session,
        item,
        paid=line.amount,
        quantity=line.quantity,
        source=PriceSource.RECEIPT,
        currency=receipt.currency,
        observed_on=receipt.bought_on,
        vendor_id=receipt.vendor_id,
        note=f"receipt {receipt.id} · {line.text}",
    )
    if obs is not None:
        session.flush()
        line.price_id = obs.id


def _settle(line: ReceiptLine, item: Item, method: str, confidence: float) -> bool:
    """Accept a match. False when the line's unit says it cannot be this item."""
    qty, problem = line_quantity(line.name, line.count, item)
    if problem == "unit_mismatch":
        return False
    line.item_id = item.id
    line.method = method
    line.confidence = confidence
    line.state = ReceiptLineState.MATCHED
    line.quantity = qty
    line.problem = problem
    return True


async def ingest(
    session: Session,
    text: str,
    matcher: LineMatcher,
    currency: Currency = Currency.ILS,
    captured_on: date | None = None,
) -> Receipt | None:
    """Read, match and price one receipt. None when nothing in it is a bought line."""
    parsed = parse(text)
    if not parsed.lines:
        return None

    items, info = _items(session)
    index = _alias_index(info)

    if parsed.bought_on:
        bought_on, date_from = parsed.bought_on, "receipt"
    elif captured_on:
        bought_on, date_from = captured_on, "capture"
    else:
        bought_on, date_from = date.today(), "upload"

    vendor = _vendor(session, parsed.shop)
    receipt = Receipt(
        shop=parsed.shop,
        vendor_id=vendor.id if vendor else None,
        bought_on=bought_on,
        date_from=date_from,
        total=parsed.total if parsed.total is not None else parsed.subtotal,
        lines_total=parsed.lines_total,
        adds_up=parsed.adds_up,
        currency=currency,
        text="\n".join(redact(raw) for raw in text.splitlines() if raw.strip()),
    )
    session.add(receipt)
    session.flush()

    lines: list[ReceiptLine] = []
    to_ask: list[tuple[ReceiptLine, list[str]]] = []
    for position, p in enumerate(parsed.lines, 1):
        line = ReceiptLine(
            receipt_id=receipt.id,
            position=position,
            text=redact(p.text),
            name=p.name,
            amount=p.amount,
            count=p.count,
        )
        lines.append(line)
        slug, _why = match_item(p.name, info, index)
        if slug and _settle(line, items[slug], "rule", 1.0):
            continue
        candidates = shortlist(p.name, info)
        if slug:
            # The name matched but the unit disagrees: offer it, and the rest.
            line.problem = "unit_mismatch"
            candidates = [slug] + [s for s in candidates if s != slug][:4]
        if not candidates:
            line.state = ReceiptLineState.UNMATCHED
            line.problem = "unmatched_item"
            continue
        to_ask.append((line, candidates))

    if to_ask:
        request = [
            (line.name, [Candidate(s, info[s]["name_ar"], items[s].name_en) for s in cands])
            for line, cands in to_ask
        ]
        try:
            choices = await matcher.choose(parsed.shop, request)
        except Exception:
            # No connection, or the matcher failed: ask about every one of them
            # rather than lose the receipt.
            choices = [None] * len(to_ask)

        for (line, cands), choice in zip(to_ask, choices):
            line.candidates = ",".join(str(items[s].id) for s in cands)
            line.state = ReceiptLineState.ASK
            if choice is None:
                line.problem = line.problem or "matcher_unavailable"
                continue
            line.confidence = round(choice.confidence, 3)
            if (
                choice.slug in items
                and choice.confidence >= settings.confidence_threshold
                and _settle(line, items[choice.slug], "model", line.confidence)
            ):
                continue
            line.problem = line.problem or "unsure"

    for line in lines:
        session.add(line)
    session.flush()
    for line in lines:
        if line.state is ReceiptLineState.MATCHED:
            _price(session, receipt, line, session.get(Item, line.item_id))
    session.commit()
    session.refresh(receipt)
    return receipt


def answer(
    session: Session,
    receipt: Receipt,
    line: ReceiptLine,
    item: Item | None,
    quantity: float | None = None,
) -> ReceiptLine:
    """The household's answer for one line. None means "not something bought"."""
    line.method = "user"
    line.confidence = None
    if item is None:
        line.item_id = None
        line.quantity = None
        line.state = ReceiptLineState.NOT_AN_ITEM
        line.problem = ""
    else:
        line.item_id = item.id
        line.state = ReceiptLineState.CONFIRMED
        if quantity:
            line.quantity, line.problem = quantity, ""
        else:
            qty, _problem = line_quantity(line.name, line.count, item)
            line.quantity = qty
            line.problem = "" if qty else "no_quantity"
    _price(session, receipt, line, item)
    session.add(line)
    session.commit()
    session.refresh(line)
    return line
