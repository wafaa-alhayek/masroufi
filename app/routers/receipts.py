"""Receipts, sent as the text the phone's OCR read from the photo.

The phone queues a capture with no signal and sends it when a connection
returns, so creating a receipt and answering a line both take a `key` made at
the moment of capture or tap: a replay returns the first response and records
nothing twice.
"""

from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlmodel import Session, col, select

from app.db import get_session
from app.deps import get_line_matcher
from app.idempotency import remember, replay
from app.models import Currency, Item, Receipt, ReceiptLine, ReceiptLineState
from app.receipts.match import LineMatcher
from app.services import receipts as receipt_service

router = APIRouter()


class ReceiptIn(BaseModel):
    text: str = Field(
        min_length=1,
        max_length=20000,
        description="The OCR output, one printed line per line, in reading order.",
    )
    captured_on: date | None = Field(
        default=None, description="When the photo was taken. Used when no date is printed."
    )
    currency: Currency = Currency.ILS
    key: str | None = Field(
        default=None, max_length=128, description="Made at capture, so a replayed queue sends it once."
    )


class LineAnswer(BaseModel):
    item_id: int | None = Field(description="The item it was, or null for «not something bought».")
    quantity: float | None = Field(
        default=None, gt=0, description="In the item's unit, when the line does not print it."
    )
    key: str | None = Field(default=None, max_length=128)


class ItemRef(BaseModel):
    item_id: int
    slug: str
    name_ar: str
    name_en: str
    unit: str


class LineOut(BaseModel):
    id: int
    position: int
    text: str
    amount: float
    count: float | None
    item: ItemRef | None
    quantity: float | None
    state: ReceiptLineState
    method: str = Field(description="rule, model or user. Empty while unanswered.")
    confidence: float | None
    candidates: list[ItemRef] = Field(description="What to offer when the state is `ask`, best first.")
    problem: str = Field(
        description="no_quantity, unit_mismatch, unsure, unmatched_item or matcher_unavailable."
    )
    price_id: int | None


class ReceiptOut(BaseModel):
    id: int
    shop: str
    vendor_id: int | None
    bought_on: date
    date_from: str
    total: float | None
    lines_total: float
    adds_up: bool | None = Field(description="False usually means a line was missed or misread.")
    currency: Currency
    waiting: int = Field(description="Lines asking the household.")
    priced: int = Field(description="Lines that became price observations.")
    lines: list[LineOut]
    created_at: datetime


def _refs(session: Session, ids: set[int]) -> dict[int, ItemRef]:
    if not ids:
        return {}
    rows = session.exec(select(Item).where(col(Item.id).in_(ids)))
    return {
        i.id: ItemRef(item_id=i.id, slug=i.slug, name_ar=i.name_ar, name_en=i.name_en, unit=i.unit.value)
        for i in rows
    }


def _candidate_ids(line: ReceiptLine) -> list[int]:
    return [int(x) for x in line.candidates.split(",") if x]


def out(session: Session, receipt: Receipt) -> ReceiptOut:
    lines = session.exec(
        select(ReceiptLine).where(ReceiptLine.receipt_id == receipt.id).order_by(ReceiptLine.position)
    ).all()
    ids = {l.item_id for l in lines if l.item_id} | {i for l in lines for i in _candidate_ids(l)}
    refs = _refs(session, ids)
    return ReceiptOut(
        id=receipt.id,
        shop=receipt.shop,
        vendor_id=receipt.vendor_id,
        bought_on=receipt.bought_on,
        date_from=receipt.date_from,
        total=receipt.total,
        lines_total=receipt.lines_total,
        adds_up=receipt.adds_up,
        currency=receipt.currency,
        waiting=sum(1 for l in lines if l.state is ReceiptLineState.ASK),
        priced=sum(1 for l in lines if l.price_id is not None),
        lines=[
            LineOut(
                id=l.id,
                position=l.position,
                text=l.text,
                amount=l.amount,
                count=l.count,
                item=refs.get(l.item_id) if l.item_id else None,
                quantity=l.quantity,
                state=l.state,
                method=l.method,
                confidence=l.confidence,
                candidates=[refs[i] for i in _candidate_ids(l) if i in refs],
                problem=l.problem,
                price_id=l.price_id,
            )
            for l in lines
        ],
        created_at=receipt.created_at,
    )


@router.post("", response_model=ReceiptOut, status_code=201)
async def create_receipt(
    body: ReceiptIn,
    session: Session = Depends(get_session),
    matcher: LineMatcher = Depends(get_line_matcher),
):
    endpoint = "POST /api/receipts"
    done = replay(session, body.key, endpoint)
    if done is not None:
        return done
    receipt = await receipt_service.ingest(
        session, body.text, matcher, currency=body.currency, captured_on=body.captured_on
    )
    if receipt is None:
        raise HTTPException(422, "Nothing in this text reads as a bought line with a price.")
    result = out(session, receipt)
    remember(session, body.key, endpoint, result)
    session.commit()
    return result


@router.get("", response_model=list[ReceiptOut])
def list_receipts(
    waiting: bool = Query(False, description="Only receipts with lines asking the household."),
    limit: int = Query(50, ge=1, le=200),
    session: Session = Depends(get_session),
):
    query = select(Receipt).order_by(col(Receipt.bought_on).desc(), col(Receipt.id).desc())
    if waiting:
        asking = select(ReceiptLine.receipt_id).where(ReceiptLine.state == ReceiptLineState.ASK)
        query = query.where(col(Receipt.id).in_(asking))
    return [out(session, r) for r in session.exec(query.limit(limit))]


@router.get("/{receipt_id}", response_model=ReceiptOut)
def get_receipt(receipt_id: int, session: Session = Depends(get_session)):
    receipt = session.get(Receipt, receipt_id)
    if receipt is None:
        raise HTTPException(404, "No such receipt.")
    return out(session, receipt)


@router.put("/{receipt_id}/lines/{line_id}", response_model=ReceiptOut)
def answer_line(
    receipt_id: int,
    line_id: int,
    body: LineAnswer,
    session: Session = Depends(get_session),
):
    endpoint = f"PUT /api/receipts/{receipt_id}/lines/{line_id}"
    done = replay(session, body.key, endpoint)
    if done is not None:
        return done
    receipt = session.get(Receipt, receipt_id)
    line = session.get(ReceiptLine, line_id)
    if receipt is None or line is None or line.receipt_id != receipt_id:
        raise HTTPException(404, "No such line on this receipt.")
    item = None
    if body.item_id is not None:
        item = session.get(Item, body.item_id)
        if item is None:
            raise HTTPException(404, "No such item.")
    receipt_service.answer(session, receipt, line, item, body.quantity)
    result = out(session, receipt)
    remember(session, body.key, endpoint, result)
    session.commit()
    return result
