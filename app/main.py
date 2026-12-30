from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.db import init_db
from app.deps import close_all
from app.routers import (
    bootstrap,
    budgets,
    dashboard,
    debts,
    home,
    kitchen,
    pantry,
    prices,
    questions,
    receipts,
    transactions,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield
    await close_all()


app = FastAPI(
    title="Masroufi",
    description=(
        "Expense tracking built around a bank statement export and its note "
        "field. Phase A: import, categorise, and surface repeat patterns for the "
        "household to confirm."
    ),
    version="0.1.0",
    lifespan=lifespan,
)

app.include_router(transactions.router, prefix="/api")
app.include_router(kitchen.router, prefix="/api/kitchen", tags=["kitchen"])
app.include_router(pantry.router, prefix="/api/pantry", tags=["pantry"])
app.include_router(prices.router, prefix="/api/prices", tags=["prices"])
app.include_router(bootstrap.router, prefix="/api/bootstrap", tags=["bootstrap"])
app.include_router(home.router, prefix="/api/home", tags=["home"])
app.include_router(budgets.router, prefix="/api/budgets", tags=["budgets"])
app.include_router(debts.router, prefix="/api/debts", tags=["debts"])
app.include_router(questions.router, prefix="/api/questions", tags=["questions"])
app.include_router(dashboard.router, prefix="/api/dashboard", tags=["dashboard"])
app.include_router(receipts.router, prefix="/api/receipts", tags=["receipts"])


# The phone apps (web/): «مصروفي» at /app/money/ and «مطبخي» at /app/kitchen/,
# plain HTML, CSS and JavaScript, served from the same origin as the API so
# they need no CORS, work offline as installed web apps, and share one
# household and one offline queue. Mounted under /app so they can never
# shadow an API route.
WEB = Path(__file__).resolve().parent.parent / "web"
if WEB.is_dir():
    app.mount("/app", StaticFiles(directory=WEB, html=True), name="web")

    @app.get("/", include_in_schema=False)
    def open_app() -> RedirectResponse:
        return RedirectResponse("/app/money/")


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "classifier": settings.classifier_backend}
