"""The goal, the two cards it shapes, and what a card may never say."""

import pytest

from app.services.dashboard import CAN_ADVISE

ON = "2031-06-20"


def _add(client, day, amount, category, note, **kw):
    r = client.post("/api/transactions", json={"booked_on": day, "amount": amount, "category": category, "note": note, **kw})
    assert r.status_code == 200, r.text
    return r.json()["transaction"]


def _dash(client, on=ON):
    return client.get("/api/dashboard", params={"on": on}).json()


def test_it_learns_first_then_asks_then_shows(client):
    d = _dash(client)
    assert (d["state"], d["progress"], d["cards"]) == ("learning", 0, [])
    for i in range(6):
        _add(client, f"2031-06-{i + 2:02d}", -10, "transport", "تاكسي أبو خالد")
    _add(client, "2031-06-03", -200, "groceries", "سوبرماركت البركة")
    _add(client, "2031-06-04", -90, "health", "صيدلية النور")
    _add(client, "2031-06-01", 900, "transfer_in", "راتب")
    assert _dash(client)["progress"] == 9
    _add(client, "2031-06-05", -40, "water", "تانكر مياه")
    assert _dash(client)["state"] == "ask_goal"
    d = client.put("/api/dashboard/goal", json={"goal": "where"}).json()
    assert (d["state"], d["goal"]) == ("ready", "where")
    cards = _dash(client)["cards"]
    assert len(cards) == 2 and cards[0]["kind"] == "top_category"
    assert cards[0]["params"] == {"category": "groceries", "amount": 200, "share": pytest.approx(0.51)}


def test_the_goal_changes_what_comes_first(client):
    client.put("/api/dashboard/goal", json={"goal": "save"})
    first = _dash(client)["cards"][0]
    assert first["kind"] == "in_out"
    assert first["params"] == {"in": 900, "out": 390, "left": 510}
    client.put("/api/dashboard/goal", json={"goal": "cut"})
    assert _dash(client)["cards"][0]["kind"] in ("cut_idea", "small_often")


def test_it_never_advises_on_what_a_household_needs(client):
    assert not CAN_ADVISE & {
        "groceries", "water", "cooking_gas", "health", "housing", "education", "power_fuel", "charity", "debt_repayment",
    }
    for card in _dash(client)["cards"]:
        assert card["params"]["category"] == "transport", "food is the biggest spend, and is not touched"


def test_rides_to_university_are_not_a_saving(client):
    ids = [t["id"] for t in client.get("/api/transactions?month=2031-06").json() if t["category"] == "transport"]
    for i in ids:
        client.patch(f"/api/transactions/{i}", json={"details": "للجامعة"})
    assert not {"cut_idea", "small_often"} & {c["kind"] for c in _dash(client)["cards"]}
    for i in ids:
        client.patch(f"/api/transactions/{i}", json={"details": ""})


def test_a_card_told_it_does_not_matter_goes_away(client):
    kind = _dash(client)["cards"][0]["kind"]
    for _ in range(3):
        client.post("/api/dashboard/feedback", json={"kind": kind, "useful": False})
    assert kind not in {c["kind"] for c in _dash(client)["cards"]}
    client.post("/api/dashboard/feedback", json={"kind": kind, "useful": True})
    assert client.post("/api/dashboard/feedback", json={"kind": "nonsense", "useful": True}).status_code == 422


def test_a_promised_date_comes_before_any_insight(client):
    client.post("/api/debts/entries", json={"party_name": "أبو سمير", "kind": "borrow", "amount": 60, "on": "2031-06-01", "due_on": "2031-06-18"})
    first = _dash(client)["cards"][0]
    assert first["kind"] == "debt_due"
    assert (first["params"]["we_owe"], first["params"]["overdue"], first["params"]["amount"]) == (True, True, 60)


def test_the_same_days_of_last_month_are_compared(client):
    _add(client, "2031-05-10", -20, "transport", "تاكسي")
    _add(client, "2031-05-28", -500, "transport", "تاكسي")  # after the 20th: not compared yet
    from app.db import get_session
    from app.main import app
    from app.services.dashboard import _candidates
    from app.models import Transaction
    from datetime import date
    from sqlmodel import select

    session = next(app.dependency_overrides[get_session]())
    rows = list(session.exec(select(Transaction)))
    risen = next(c for c in _candidates(session, rows, date(2031, 6, 20)) if c.kind == "risen")
    assert risen.params == {"category": "transport", "now": 60, "before": 20}


def test_not_now_is_not_asked_again(client):
    d = client.put("/api/dashboard/goal", json={"goal": None}).json()
    assert (d["goal"], d["state"]) == (None, "ready")
