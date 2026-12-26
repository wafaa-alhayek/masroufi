"""A statement in whatever file the bank gives: CSV, Excel (.xlsx or .xls) or PDF.

The file's own bytes say what it is; its name is only a hint. Every table
format becomes rows and goes through `parse_table`, which finds the header row
and the columns by name.

A PDF has no columns, only lines of text, so it is read line by line instead:
a line with a date and money on it is a transaction. When the line also shows
the running balance, the balance's change says whether money went out or came
in, which is more reliable than guessing from the words.

Only PDFs that contain text are read. A scanned PDF is a picture, and reading
pictures (wallet screenshots, receipts) is the on-phone OCR's job.

Written without a real Bank of Palestine export to hand. When one is available
(with the names and amounts changed), test against it first: the header
aliases in csv_import and the line rules here are where it may need tuning.
"""

from __future__ import annotations

import io
import re
import unicodedata
from datetime import date

from app.importers.csv_import import (
    ImportError_,
    _parse_date,
    _to_float,
    parse_csv,
    parse_table,
    western_digits,
)
from app.models import Currency, Transaction
from app.redact import normalise


def detect(raw: bytes, filename: str = "") -> str:
    """csv, xlsx, xls, pdf or image."""
    if raw.startswith(b"%PDF"):
        return "pdf"
    if raw.startswith(b"PK\x03\x04"):
        return "xlsx"
    if raw.startswith(b"\xd0\xcf\x11\xe0"):
        return "xls"
    if raw.startswith((b"\x89PNG", b"\xff\xd8\xff", b"RIFF", b"GIF8")) or raw[4:12] in (b"ftypheic", b"ftypmif1"):
        return "image"
    return "csv"


def parse_statement(
    raw: bytes, batch: str, default_currency: Currency = Currency.ILS, filename: str = ""
) -> list[Transaction]:
    kind = detect(raw, filename)
    if kind == "csv":
        return parse_csv(raw, batch, default_currency)
    if kind == "xlsx":
        return parse_table(_xlsx_rows(raw), batch, default_currency)
    if kind == "xls":
        return parse_table(_xls_rows(raw), batch, default_currency)
    if kind == "pdf":
        return parse_lines(_pdf_lines(raw), batch, default_currency)
    raise ImportError_("This is a picture. Screenshots are read on the phone, not here.")


# ------------------------------------------------------------------ excel --



def _xlsx_rows(raw: bytes) -> list[list]:
    from openpyxl import load_workbook

    try:
        book = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    except Exception as exc:  # a zip that is not a workbook
        raise ImportError_("The Excel file could not be opened.") from exc
    rows = _richest(list(sheet.iter_rows(values_only=True)) for sheet in book.worksheets)
    book.close()
    return rows


def _xls_rows(raw: bytes) -> list[list]:
    import xlrd

    try:
        book = xlrd.open_workbook(file_contents=raw)
    except Exception as exc:
        raise ImportError_("The Excel file could not be opened.") from exc

    def cell(c):
        if c.ctype == xlrd.XL_CELL_DATE:
            return xlrd.xldate_as_datetime(c.value, book.datemode)
        return c.value

    return _richest(
        [[cell(c) for c in sheet.row(r)] for r in range(sheet.nrows)] for sheet in book.sheets()
    )


def _richest(sheets) -> list[list]:
    """A workbook may hold a cover sheet; the statement is the sheet with the
    most filled cells."""
    best: list[list] = []
    best_filled = -1
    for rows in sheets:
        filled = sum(1 for row in rows for c in row if c not in (None, ""))
        if filled > best_filled:
            best, best_filled = rows, filled
    return best


# -------------------------------------------------------------------- pdf --


def _pdf_lines(raw: bytes) -> list[str]:
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(raw))
        if reader.is_encrypted:
            # Many are locked only against editing, with an empty password to open.
            try:
                opened = reader.decrypt("")
            except Exception:
                opened = 0
            if not opened:
                raise ImportError_("The PDF is locked with a password.")
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
    except ImportError_:
        raise
    except Exception as exc:
        raise ImportError_("The PDF could not be opened.") from exc
    lines = [clean_line(line) for line in text.splitlines()]
    lines = [line for line in lines if line]
    if not lines:
        raise ImportError_("The PDF has no text in it: it is probably a scan.")
    return lines


def clean_line(line: str) -> str:
    # NFKC turns Arabic presentation forms, which PDFs often hold, back into
    # ordinary letters.
    line = unicodedata.normalize("NFKC", line)
    line = western_digits(line)
    # Direction marks carry no meaning here.
    line = re.sub("[‎‏‪-‮⁦-⁩]", "", line)
    return re.sub(r"\s+", " ", line).strip()


_DATE = re.compile(r"\b(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\b")
# Money has two decimals ("1,250.00", "-60.50", "60.50-"). Whole numbers on a
# line are more often references, counts or account numbers.
_MONEY = re.compile(r"(?<![\d.])-?\d{1,3}(?:,\d{3})*\.\d{2}-?(?![\d])|(?<![\d.,])-?\d+\.\d{2}-?(?![\d])")
_OPENING = ("رصيد افتتاحي", "الرصيد الافتتاحي", "رصيد سابق", "الرصيد السابق", "opening balance", "balance brought forward", "brought forward")
_IN_WORDS = ("إيداع", "ايداع", "راتب", "تحويل وارد", "حوالة واردة", "credit", "deposit", "salary", "refund")


def parse_lines(lines: list[str], batch: str, default_currency: Currency = Currency.ILS) -> list[Transaction]:
    """Statement lines of text, from a PDF."""
    opening: float | None = None
    found: list[tuple[date, list[float], str]] = []
    for line in lines:
        low = line.casefold()
        money = [_to_float(m) for m in _MONEY.findall(line)]
        money = [m for m in money if m is not None]
        if any(word in low for word in _OPENING) and money:
            opening = money[-1]
            continue
        match = _DATE.search(line)
        if not match or not money:
            continue
        on = _parse_date(match.group(1))
        if on is None:
            continue
        note = _MONEY.sub(" ", line.replace(match.group(1), " "))
        note = re.sub(r"\s+", " ", note).strip(" -|")
        found.append((on, money, note))

    if not found:
        raise ImportError_("No transactions could be read from the PDF.")

    # Oldest first, so each balance follows the one before it. Statements are
    # printed either way round.
    if len(found) > 1 and found[0][0] > found[-1][0]:
        found.reverse()

    with_balance = sum(1 for _, money, _ in found if len(money) >= 2) >= len(found) * 0.8
    out: list[Transaction] = []
    previous = opening
    for on, money, note in found:
        amount = _signed(money, note, previous, with_balance)
        if with_balance:
            previous = money[-1]
        if amount is None or amount == 0:
            continue
        out.append(
            Transaction(
                booked_on=on,
                amount=amount,
                currency=default_currency,
                note=note,
                note_key=normalise(note),
                import_batch=batch,
            )
        )
    if not out:
        raise ImportError_("No transactions could be read from the PDF.")
    return out


def _signed(money: list[float], note: str, previous: float | None, with_balance: bool) -> float | None:
    if with_balance and len(money) >= 2:
        balance = money[-1]
        amounts = [m for m in money[:-1] if m]
        if previous is not None and amounts:
            change = round(balance - previous, 2)
            # The balance moved by one of the line's amounts: that is the
            # transaction, and the direction of the move is its sign.
            for a in amounts:
                if abs(abs(a) - abs(change)) < 0.005:
                    return change
        magnitude = abs(amounts[0]) if amounts else None
    else:
        magnitude = abs(money[0])
        if money[0] < 0:
            return money[0]
    if magnitude is None:
        return None
    return magnitude if _sounds_in(note) else -magnitude


def _sounds_in(note: str) -> bool:
    """With no balance to go by: money in only when the words say so. Most
    lines on a household's statement are money going out."""
    low = note.casefold()
    return any(w in low for w in _IN_WORDS)
