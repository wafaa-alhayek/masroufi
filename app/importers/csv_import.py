"""Parse a bank statement export into Transaction rows.

Written against no particular bank. Column names vary between exports and
between languages, so headers are matched against a list of aliases and the
debit/credit shape is detected rather than assumed. When a real BOP export is
available, add its headers to the alias lists — that should be the whole change.
"""

import csv
import io
import re
from datetime import date, datetime

from app.models import Currency, Transaction
from app.redact import normalise

_DATE_ALIASES = ("date", "booking date", "value date", "transaction date", "التاريخ", "تاريخ")
_NOTE_ALIASES = (
    "note",
    "notes",
    "description",
    "details",
    "narrative",
    "remarks",
    "beneficiary",
    "البيان",
    "التفاصيل",
    "ملاحظات",
)
_AMOUNT_ALIASES = ("amount", "value", "المبلغ")
_DEBIT_ALIASES = ("debit", "withdrawal", "paid out", "مدين", "سحب")
_CREDIT_ALIASES = ("credit", "deposit", "paid in", "دائن", "إيداع")
_CURRENCY_ALIASES = ("currency", "ccy", "العملة")
_EXTERNAL_ID_ALIASES = (
    "transaction id",
    "transaction no",
    "reference no",
    "reference number",
    "receipt no",
    "id",
    "رقم العملية",
    "رقم المرجع",
)

_DATE_FORMATS = (
    "%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%m/%d/%Y", "%d.%m.%Y", "%Y/%m/%d",
    "%d/%m/%y", "%d-%m-%y", "%d-%b-%Y", "%d %b %Y",
)

# Arabic-Indic (٠١٢) and Persian (۰۱۲) digits, and the Arabic decimal and
# thousands separators, as plain ASCII.
_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫٬", "01234567890123456789.,")


def western_digits(text: str) -> str:
    return text.translate(_DIGITS)


class ImportError_(ValueError):
    """The file could not be understood well enough to import."""


def parse_csv(raw: bytes, batch: str, default_currency: Currency = Currency.ILS) -> list[Transaction]:
    rows = list(csv.reader(io.StringIO(_decode(raw))))
    return parse_table(rows, batch, default_currency)


# Bank exports, Excel ones above all, often open with a title, the account
# number and the period before the real header. It is looked for in this many
# rows.
_HEADER_SEARCH_ROWS = 30


def parse_table(rows: list[list], batch: str, default_currency: Currency = Currency.ILS) -> list[Transaction]:
    """Rows of cells, from a CSV, Excel or anything else with columns.

    A cell is text, a number, or a date (Excel gives dates as dates)."""
    rows = [[_cell(c) for c in row] for row in rows]
    rows = [row for row in rows if any(c != "" for c in row)]
    if not rows:
        raise ImportError_("The file has no header row.")

    at = _header_row(rows)
    names = [str(c).strip() for c in rows[at]]
    headers = {n.casefold(): n for n in names if n}
    date_col = _find(headers, _DATE_ALIASES)
    note_col = _find(headers, _NOTE_ALIASES)
    amount_col = _find(headers, _AMOUNT_ALIASES)
    debit_col = _find(headers, _DEBIT_ALIASES)
    credit_col = _find(headers, _CREDIT_ALIASES)
    currency_col = _find(headers, _CURRENCY_ALIASES)
    external_col = _find(headers, _EXTERNAL_ID_ALIASES)

    if date_col is None:
        raise ImportError_(f"No date column found. Saw: {', '.join(n for n in names if n)}")
    if note_col is None:
        raise ImportError_(
            "No description or note column found. The note is what makes a "
            "transaction identifiable, so the import cannot proceed without it."
        )
    if amount_col is None and debit_col is None and credit_col is None:
        raise ImportError_("No amount, debit or credit column found.")

    out: list[Transaction] = []
    for cells in rows[at + 1 :]:
        row = {name: cells[i] if i < len(cells) else "" for i, name in enumerate(names) if name}
        booked_on = _parse_date(row.get(date_col, ""))
        if booked_on is None:
            continue  # Skip subtotal and footer rows rather than failing the file.

        amount = _parse_amount(row, amount_col, debit_col, credit_col)
        if amount is None:
            continue

        note = str(row.get(note_col) or "").strip()
        external_id = str(row.get(external_col) or "").strip() if external_col else ""
        out.append(
            Transaction(
                booked_on=booked_on,
                amount=amount,
                currency=_parse_currency(row.get(currency_col) if currency_col else None)
                or default_currency,
                note=note,
                note_key=normalise(note),
                external_id=external_id or None,
                import_batch=batch,
            )
        )

    if not out:
        raise ImportError_("No transactions could be read from the file.")
    return out


def _cell(value):
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _header_row(rows: list[list]) -> int:
    """The first row that names a date column and some amount column. The
    first row when none does, so the error names what the file has."""
    for i, row in enumerate(rows[:_HEADER_SEARCH_ROWS]):
        headers = {str(c).strip().casefold(): str(c) for c in row if str(c).strip()}
        has_date = _find(headers, _DATE_ALIASES) is not None
        has_money = any(_find(headers, a) is not None for a in (_AMOUNT_ALIASES, _DEBIT_ALIASES, _CREDIT_ALIASES))
        if has_date and has_money:
            return i
    return 0


def _decode(raw: bytes) -> str:
    # utf-8-sig first: Windows bank exports very often carry a BOM. cp1256 is the
    # usual legacy Arabic encoding if utf-8 fails.
    for encoding in ("utf-8-sig", "utf-8", "cp1256", "latin-1"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ImportError_("The file's text encoding could not be determined.")


def _find(headers: dict[str, str], aliases: tuple[str, ...]) -> str | None:
    for alias in aliases:
        if alias in headers:
            return headers[alias]
    # Fall back to a substring match, for headers like "Transaction Details (EN)".
    for key, original in headers.items():
        if any(alias in key for alias in aliases):
            return original
    return None


def _parse_date(value) -> date | None:
    if isinstance(value, date):
        return value
    value = western_digits(str(value or "")).strip()
    if not value:
        return None
    # "05/01/2026 10:22": the time is not needed.
    for candidate in (value, value.split()[0]):
        for fmt in _DATE_FORMATS:
            try:
                return datetime.strptime(candidate, fmt).date()
            except ValueError:
                continue
    return None


_NUM_JUNK = re.compile(r"[^\d,.\-()]")


def _parse_amount(
    row: dict, amount_col: str | None, debit_col: str | None, credit_col: str | None
) -> float | None:
    if amount_col:
        return _to_float(row.get(amount_col))

    debit = _to_float(row.get(debit_col)) if debit_col else None
    credit = _to_float(row.get(credit_col)) if credit_col else None
    if debit:
        return -abs(debit)
    if credit:
        return abs(credit)
    return None


def _to_float(value) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return float(value)
    text = _NUM_JUNK.sub("", western_digits(str(value))).strip()
    if not text:
        return None
    negative = text.startswith("(") and text.endswith(")")
    text = text.strip("()")
    # Thousands separators only — a comma decimal separator is not used in these
    # exports, and stripping them is safer than guessing per row.
    text = text.replace(",", "")
    # A trailing minus, as some banks print debits: "120.00-".
    if text.endswith("-") and not text.startswith("-"):
        text = "-" + text[:-1]
    try:
        number = float(text)
    except ValueError:
        return None
    return -number if negative else number


def _parse_currency(value) -> Currency | None:
    if not value:
        return None
    text = str(value).strip().upper()
    aliases = {"NIS": Currency.ILS, "SHEKEL": Currency.ILS, "₪": Currency.ILS, "$": Currency.USD}
    if text in aliases:
        return aliases[text]
    try:
        return Currency(text)
    except ValueError:
        return None
