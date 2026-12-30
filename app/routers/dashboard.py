"""The goal, and the two cards it shapes. See `app.services.dashboard`."""

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.db import get_session
from app.kitchen import get_household
from app.models import CardFeedback, Goal
from app.services import dashboard as service

router = APIRouter()

Kind = Literal["top_category", "risen", "in_out", "small_often", "cut_idea", "debt_due"]


class CardOut(BaseModel):
    kind: Kind
    params: dict = Field(description="What the client's template for this kind needs. Never prose.")


class DashboardOut(BaseModel):
    state: str = Field(description="learning | ask_goal | ready")
    progress: int = Field(description="Transactions so far, up to `needed`.")
    needed: int
    goal: Goal | None
    cards: list[CardOut] = Field(description="At most two, best first.")


class GoalIn(BaseModel):
    goal: Goal | None = Field(description="save, where or cut. null: not now, and do not ask again.")


class FeedbackIn(BaseModel):
    kind: Kind
    useful: bool


def _out(session: Session, on: date) -> DashboardOut:
    d = service.build(session, on)
    return DashboardOut(
        state=d.state, progress=d.progress, needed=d.needed, goal=d.goal,
        cards=[CardOut(kind=c.kind, params=c.params) for c in d.cards],
    )


@router.get("", response_model=DashboardOut)
def read_dashboard(
    on: date | None = Query(None, description="Defaults to today."),
    session: Session = Depends(get_session),
) -> DashboardOut:
    return _out(session, on or date.today())


@router.put("/goal", response_model=DashboardOut)
def set_goal(body: GoalIn, session: Session = Depends(get_session)) -> DashboardOut:
    household = get_household(session)
    household.goal = body.goal
    household.goal_skipped = body.goal is None
    session.add(household)
    session.commit()
    return _out(session, date.today())


@router.post("/feedback", response_model=DashboardOut)
def feedback(body: FeedbackIn, session: Session = Depends(get_session)) -> DashboardOut:
    """«مفيد» or «مش مهم» on a card: how the slot learns what to show."""
    row = session.get(CardFeedback, body.kind) or CardFeedback(kind=body.kind)
    row.score = max(-3, min(3, row.score + (1 if body.useful else -1)))
    session.add(row)
    session.commit()
    return _out(session, date.today())
