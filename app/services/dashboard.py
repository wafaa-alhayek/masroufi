"""«إلكم هالشهر»: at most two cards, chosen for this household.

The app learns what is worth showing in three ways, all of them on the phone
and none of them a guess about the family:

  * what they said they want (`Household.goal`);
  * what their own spending looks like: a card exists only when the numbers
    behind it are big enough to be worth a look (`_candidates`);
  * what they told a card: «مفيد» or «مش مهم» moves that kind up or down
    (`CardFeedback`), so the slot settles into what this household reads.

A card is a `kind` and `params`. The client words each kind from a fixed Arabic
template, so nothing shown was written by a model, and every number is computed
here. A model could rank the same candidates later; it could not add one.

**What is never advised on.** `cut_idea` and `small_often` look only at
`CAN_ADVISE`. Food, water, gas, medicine, rent, school, power, charity and debt
are left out by not being on that list, so a new category is safe by default.
"""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from sqlmodel import Session, select

from app.kitchen import get_household
from app.models import CardFeedback, Goal, Party, Transaction
from app.services import ledger

MIN_TRANSACTIONS = 10
MAX_CARDS = 2

CAN_ADVISE = {"transport", "communication", "clothing", "fees", "other"}
# Moves money without spending it, so it is never a place money «goes».
NOT_SPENDING = {"debt_repayment", "transfer_out", "transfer_in", "cash_withdrawal"}
# Words that say a ride or a phone bill is for school or treatment: not advised on.
ESSENTIAL_WORDS = ("جامعة", "مدرسة", "مستشفى", "عيادة", "علاج", "دواء", "دوام", "شغل")

# How much each goal cares about each kind of card.
GOAL_WEIGHT: dict[Goal, dict[str, float]] = {
    Goal.SAVE: {"in_out": 3.0, "cut_idea": 2.0, "risen": 1.5},
    Goal.WHERE: {"top_category": 3.0, "risen": 2.0, "small_often": 2.0},
    Goal.CUT: {"cut_idea": 3.0, "small_often": 2.5, "risen": 2.0},
}
FEEDBACK_STEP = 1.6  # one «مش مهم» divides a card's score by this, «مفيد» multiplies it


@dataclass
class Card:
    kind: str
    params: dict
    strength: float  # 0..1: how much the numbers themselves have to say
    score: float = 0.0


@dataclass
class Dashboard:
    state: str  # learning | ask_goal | ready
    progress: int
    needed: int
    goal: Goal | None
    cards: list[Card]


def _month_start(day: date) -> date:
    return day.replace(day=1)


def _spending(rows: list[Transaction]) -> list[Transaction]:
    return [t for t in rows if t.amount < 0 and t.category not in NOT_SPENDING]


def _essential(t: Transaction) -> bool:
    return any(w in f"{t.note} {t.details}" for w in ESSENTIAL_WORDS)


def _by_category(rows: list[Transaction]) -> dict[str, float]:
    totals: dict[str, float] = defaultdict(float)
    for t in rows:
        if t.category:
            totals[t.category] += -t.amount
    return totals


def _candidates(session: Session, rows: list[Transaction], today: date) -> list[Card]:
    start = _month_start(today)
    month = [t for t in rows if start <= t.booked_on <= today]
    spent = _spending(month)
    total = sum(-t.amount for t in spent)
    cards: list[Card] = []

    now = _by_category(spent)
    if total > 0 and now:
        top, amount = max(now.items(), key=lambda kv: kv[1])
        share = amount / total
        if len(now) > 1 and share >= 0.25:
            cards.append(Card("top_category", {"category": top, "amount": round(amount, 2), "share": round(share, 2)}, share))

    # The same days of last month, so the 5th is compared with the 5th.
    before_start = _month_start(start - timedelta(days=1))
    before_end = min(before_start + timedelta(days=today.day - 1), start - timedelta(days=1))
    before = _by_category(_spending([t for t in rows if before_start <= t.booked_on <= before_end]))
    risen = [(c, v, before[c]) for c, v in now.items() if before.get(c) and v - before[c] >= 20 and v >= 1.25 * before[c]]
    if risen:
        c, v, b = max(risen, key=lambda r: r[1] - r[2])
        cards.append(Card("risen", {"category": c, "now": round(v, 2), "before": round(b, 2)}, min(1.0, (v - b) / max(total, 1) * 3)))

    came_in = sum(t.amount for t in month if t.amount > 0)
    if came_in > 0:
        left = came_in - total
        cards.append(Card("in_out", {"in": round(came_in, 2), "out": round(total, 2), "left": round(left, 2)}, min(1.0, abs(left) / came_in + 0.3)))

    recent = [t for t in _spending(rows) if t.booked_on > today - timedelta(days=30) and t.booked_on <= today]
    advisable = [t for t in recent if t.category in CAN_ADVISE and not _essential(t)]

    places: dict[int, list[Transaction]] = defaultdict(list)
    for t in advisable:
        if t.vendor_id is not None:
            places[t.vendor_id].append(t)
    often = [ts for ts in places.values() if len(ts) >= 4]
    if often:
        ts = max(often, key=lambda g: sum(-t.amount for t in g))
        amount = sum(-t.amount for t in ts)
        cards.append(Card("small_often", {
            "note": max(ts, key=lambda t: t.booked_on).note, "category": ts[0].category,
            "times": len(ts), "amount": round(amount, 2),
        }, min(1.0, len(ts) / 12 + 0.2)))

    cut = _by_category(advisable)
    if cut:
        c, amount = max(cut.items(), key=lambda kv: kv[1])
        times = sum(1 for t in advisable if t.category == c)
        if amount >= 40 and times >= 3:
            cards.append(Card("cut_idea", {
                "category": c, "amount": round(amount, 2), "times": times, "saves": round(amount / 4),
            }, min(1.0, amount / max(sum(-t.amount for t in recent), 1) * 2)))

    late = []
    for party in session.exec(select(Party)):
        s = ledger.standing(ledger.entries(session, party.id), today)
        if s.due_on and s.balance and s.due_on <= today + timedelta(days=7):
            late.append((s.due_on, party, s))
    if late:
        due, party, s = min(late, key=lambda r: r[0])
        cur, balance = max(s.balance.items(), key=lambda kv: abs(kv[1]))
        cards.append(Card("debt_due", {
            "party_id": party.id, "name": party.name, "amount": abs(balance), "currency": cur,
            "we_owe": balance < 0, "due_on": due.isoformat(), "overdue": due < today,
        }, 1.0))
    return cards


def build(session: Session, today: date) -> Dashboard:
    household = get_household(session)
    rows = [
        t for t in session.exec(select(Transaction))
        if not t.excluded and not t.is_internal_transfer
    ]
    enough = len(rows) >= MIN_TRANSACTIONS
    state = "learning" if not enough else ("ask_goal" if household.goal is None and not household.goal_skipped else "ready")
    dash = Dashboard(state, min(len(rows), MIN_TRANSACTIONS), MIN_TRANSACTIONS, household.goal, [])
    if not enough:
        return dash

    learned = {f.kind: f.score for f in session.exec(select(CardFeedback))}
    weights = GOAL_WEIGHT.get(household.goal, {}) if household.goal else {}
    cards = _candidates(session, rows, today)
    for c in cards:
        # A promised date is a fact with a deadline, so it outranks any insight.
        base = 6.0 if c.kind == "debt_due" else weights.get(c.kind, 1.0)
        c.score = base * (0.5 + c.strength) * FEEDBACK_STEP ** learned.get(c.kind, 0)
    # Told «مش مهم» three times more than «مفيد», a kind stops being shown.
    cards = [c for c in cards if learned.get(c.kind, 0) > -3]
    cards.sort(key=lambda c: (-c.score, c.kind))
    dash.cards = cards[:MAX_CARDS]
    return dash
