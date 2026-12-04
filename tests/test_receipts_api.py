"""POST /api/receipts: OCR text in, prices out, and questions only when unsure."""

import asyncio

import pytest

from app.deps import get_line_matcher
from app.main import app
from app.receipts.match import Candidate, Choice, JevLineMatcher, MockLineMatcher

RECEIPT = """سوبر ماركت الأمل
التاريخ 12/11/2026
رز مصري 5ك 35.00
بيض طبق 28.00
بندورة 6.00
زيت ذرة 1 لتر 18.00
سكرر 1 كيلو 7.00
مفك براغي 15.00
المجموع 109.00"""


@pytest.fixture(scope="module")
def receipt(client):
    r = client.post("/api/receipts", json={"text": RECEIPT, "key": "r-1"})
    assert r.status_code == 201, r.text
    return r.json()


def _line(receipt, n):
    return receipt["lines"][n - 1]


def test_reads_the_receipt(receipt):
    assert receipt["shop"] == "سوبر ماركت الأمل"
    assert receipt["bought_on"] == "2026-11-12"
    assert receipt["date_from"] == "receipt"
    assert receipt["total"] == 109.0 and receipt["adds_up"] is True
    assert receipt["vendor_id"] is not None


def test_an_exact_name_with_a_printed_weight_becomes_a_price(client, receipt):
    rice = _line(receipt, 1)
    assert rice["state"] == "matched" and rice["method"] == "rule"
    assert rice["item"]["slug"] == "rice"
    assert rice["quantity"] == 5000
    obs = client.get(f"/api/prices/observations/{rice['item']['item_id']}").json()
    mine = [o for o in obs if o["source"] == "receipt"]
    assert len(mine) == 1
    assert mine[0]["paid"] == 35.0 and mine[0]["observed_on"] == "2026-11-12"


def test_a_tray_of_eggs_is_thirty(receipt):
    eggs = _line(receipt, 2)
    assert eggs["item"]["slug"] == "eggs" and eggs["quantity"] == 30


def test_no_printed_quantity_means_no_price(receipt):
    tomato = _line(receipt, 3)
    assert tomato["state"] == "matched" and tomato["item"]["slug"] == "tomato"
    assert tomato["quantity"] is None and tomato["price_id"] is None
    assert tomato["problem"] == "no_quantity"


def test_a_unit_that_contradicts_the_name_is_asked(receipt):
    oil = _line(receipt, 4)
    assert oil["state"] == "ask" and oil["problem"] == "unit_mismatch"
    assert oil["price_id"] is None
    assert oil["candidates"], "something to choose from"


def test_an_ocr_typo_is_asked_with_the_likely_item_first(receipt):
    sugar = _line(receipt, 5)
    assert sugar["state"] == "ask" and sugar["problem"] == "unsure"
    assert sugar["candidates"][0]["slug"] == "sugar"


def test_nothing_like_it_in_the_catalogue(receipt):
    assert _line(receipt, 6)["state"] == "unmatched"


def test_waiting_receipts_are_listed(client, receipt):
    assert receipt["waiting"] == 2
    ids = [r["id"] for r in client.get("/api/receipts?waiting=true").json()]
    assert receipt["id"] in ids


def test_a_replayed_capture_is_one_receipt(client, receipt):
    again = client.post("/api/receipts", json={"text": RECEIPT, "key": "r-1"})
    assert again.json()["id"] == receipt["id"]
    rice_id = _line(receipt, 1)["item"]["item_id"]
    obs = client.get(f"/api/prices/observations/{rice_id}").json()
    assert sum(1 for o in obs if o["source"] == "receipt") == 1


def test_answering_records_the_price_once(client, receipt):
    sugar = _line(receipt, 5)
    url = f"/api/receipts/{receipt['id']}/lines/{sugar['id']}"
    body = {"item_id": sugar["candidates"][0]["item_id"], "key": "a-1"}
    first = client.put(url, json=body).json()
    client.put(url, json=body)  # replayed from the queue
    line = first["lines"][4]
    assert line["state"] == "confirmed" and line["method"] == "user"
    assert line["quantity"] == 1000 and line["price_id"] is not None
    obs = client.get(f"/api/prices/observations/{line['item']['item_id']}").json()
    assert sum(1 for o in obs if o["source"] == "receipt") == 1
    assert first["waiting"] == 1


def test_a_quantity_can_be_given_with_the_answer(client, receipt):
    tomato = _line(receipt, 3)
    url = f"/api/receipts/{receipt['id']}/lines/{tomato['id']}"
    got = client.put(url, json={"item_id": tomato["item"]["item_id"], "quantity": 2000}).json()
    line = got["lines"][2]
    assert line["quantity"] == 2000 and line["price_id"] is not None


def test_not_something_bought_takes_the_price_away(client, receipt):
    rice = _line(receipt, 1)
    url = f"/api/receipts/{receipt['id']}/lines/{rice['id']}"
    line = client.put(url, json={"item_id": None}).json()["lines"][0]
    assert line["state"] == "not_an_item" and line["price_id"] is None
    obs = client.get(f"/api/prices/observations/{rice['item']['item_id']}").json()
    assert not [o for o in obs if o["source"] == "receipt"]


def test_text_that_is_not_a_receipt(client):
    r = client.post("/api/receipts", json={"text": "مرحبا\nشكرا"})
    assert r.status_code == 422


def test_capture_date_when_none_is_printed(client):
    r = client.post("/api/receipts", json={"text": "عدس 2 كيلو 14.00", "captured_on": "2026-11-20"})
    got = r.json()
    assert got["bought_on"] == "2026-11-20" and got["date_from"] == "capture"


class _Sure:
    async def choose(self, shop, lines):
        return [Choice(cands[0].slug, 0.95) for _, cands in lines]

    async def aclose(self):
        return None


class _Down:
    async def choose(self, shop, lines):
        raise RuntimeError("no connection")

    async def aclose(self):
        return None


def test_a_confident_matcher_is_taken(client):
    app.dependency_overrides[get_line_matcher] = _Sure
    try:
        got = client.post("/api/receipts", json={"text": "سكرر 1 كيلو 7.00"}).json()
    finally:
        app.dependency_overrides.pop(get_line_matcher)
    line = got["lines"][0]
    assert line["state"] == "matched" and line["method"] == "model"
    assert line["confidence"] == 0.95 and line["price_id"] is not None


def test_a_confident_matcher_still_cannot_override_the_unit(client):
    app.dependency_overrides[get_line_matcher] = _Sure
    try:
        got = client.post("/api/receipts", json={"text": "زيت ذرة 1 لتر 18.00"}).json()
    finally:
        app.dependency_overrides.pop(get_line_matcher)
    assert got["lines"][0]["state"] == "ask"


def test_no_connection_to_the_matcher_still_keeps_the_receipt(client):
    app.dependency_overrides[get_line_matcher] = _Down
    try:
        got = client.post("/api/receipts", json={"text": "سكرر 1 كيلو 7.00"}).json()
    finally:
        app.dependency_overrides.pop(get_line_matcher)
    line = got["lines"][0]
    assert line["state"] == "ask" and line["problem"] == "matcher_unavailable"
    assert line["candidates"]


def test_mock_is_only_sure_when_the_whole_name_is_there():
    sugar = Candidate("sugar", "سكر", "Sugar")
    got = asyncio.run(MockLineMatcher().choose("", [("سكر ناعم", [sugar]), ("سكرر", [sugar])]))
    assert [c.confidence for c in got] == [0.9, 0.4]


def test_jev_gets_redacted_text_and_a_way_to_say_none():
    payload = JevLineMatcher.payload(
        "محل 0599123456",
        [("رز 5ك", [Candidate("rice", "أرز", "Rice")])],
        "jev-latest",
    )
    assert "0599123456" not in payload["state"]
    q = payload["questions"]["line_1"]
    assert q["type"] == "choice"
    assert set(q["criteria"]) == {"rice", "none"}
