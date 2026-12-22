"""Reading a receipt from the text the phone's OCR produced.

The photo stays on the phone. A small on-device OCR model (PaddleOCR's Arabic
mobile model is the intended one) turns it into lines of text, and only those
lines are sent here. This module reads them with rules, no model:

  * the **shop**, from the first lines that are words without a price;
  * the **date**, the first one printed anywhere;
  * the **total**, from the line that says so (المجموع, الإجمالي, المطلوب, total);
  * every **bought line**: its amount, and «2 × 4.50» when printed.

Tax, discount, payment, change, invoice-number and thank-you lines are told
apart from bought lines by their words. A long run of digits (a barcode, a
phone or card number) is never an amount.

OCR often splits a line in two, the name on one and the numbers under it, so a
numbers-only line is joined to the name above it. Lines must arrive in reading
order with each line's own words in logical order, which is what OCR libraries
return for Arabic.

Whether the lines add up to the total is reported, not forced: a gap usually
means the OCR missed or misread a line, and the household should know before a
wrong price is believed.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date

from app.importers.telegram_prices import normalise

_AR = "؀-ۿ"
_NUM = r"\d+(?:\.\d+)?"

# A barcode, card or account number, or a mobile number written in groups.
# Not any run of digits and spaces: «2 35 70» is a count and two prices.
_LONG_DIGITS = re.compile(r"(?<![\d.])\d{6,}(?![\d.])|(?:\+?970|0)5\d(?:[\s-]?\d){7}")
_DATE = re.compile(
    r"(?<!\d)(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)"
    r"|(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)"
)
_TIME = re.compile(rf"(?<!\d)\d{{1,2}}:\d{{2}}(?::\d{{2}})?(?:\s*(?:am|pm|ص|م)(?![{_AR}a-z]))?")
_UNIT_WORD = (
    rf"(?:كيلو(?:غرام)?|كغم?|كجم|غرام|جرام|غم|جم|لتر|ليتر|ملل?|kg|gm?|ml|l)(?![{_AR}a-z])"
    rf"|[كغ](?![{_AR}])"
)
_WITH_UNIT = re.compile(rf"{_NUM}\s*(?:{_UNIT_WORD})")
_TIMES = re.compile(rf"(?P<a>{_NUM})\s*[x×*]\s*(?P<b>{_NUM})")
_NUMBER = re.compile(_NUM)
_CURRENCY = re.compile(rf"₪|nis|ils|شيكل|شيقل|ش(?![{_AR}])")
_LETTERS = re.compile(rf"[{_AR}a-z]{{2,}}")

# Checked in this order: «المبلغ المدفوع» is a payment, not a total, and
# «المجموع الفرعي» is a subtotal.
_KINDS: list[tuple[str, re.Pattern]] = [
    ("tax", re.compile(r"ضريبه|\bvat\b|\btax\b")),
    ("discount", re.compile(r"خصم|تخفيض|\bdiscount\b")),
    ("subtotal", re.compile(r"فرعي|\bsub\s?total\b")),
    (
        "payment",
        re.compile(
            r"مدفوع|نقدا|نقدي|كاش|باقي|الباقي|المتبقي|بطاقه|فيزا|محفظه|تطبيق"
            r"|\bcash\b|\bpaid\b|\bchange\b|\bvisa\b|\bcard\b|jawwal\s?pay|pal\s?pay"
        ),
    ),
    ("total", re.compile(r"مجموع|اجمالي|المطلوب|صافي|\btotal\b|\bnet\b")),
    (
        "other",
        re.compile(
            r"فاتوره|رقم|هاتف|جوال|موبايل|شكرا|كاشير|تاريخ|وقت|عدد"
            r"|\binvoice\b|\breceipt\b|\btel\b|\bphone\b|thank|cashier|\bdate\b|\btime\b"
        ),
    ),
]


@dataclass
class ParsedLine:
    text: str
    name: str
    amount: float
    count: float | None = None


@dataclass
class ParsedReceipt:
    shop: str = ""
    bought_on: date | None = None
    total: float | None = None
    subtotal: float | None = None
    tax: float = 0.0
    discount: float = 0.0
    lines: list[ParsedLine] = field(default_factory=list)

    @property
    def lines_total(self) -> float:
        return round(sum(line.amount for line in self.lines), 2)

    @property
    def adds_up(self) -> bool | None:
        """Within a few agorot of the printed total, with or without the tax on top.

        Prices in Palestine usually include VAT, but some printers add it below.
        """
        printed = self.total if self.total is not None else self.subtotal
        if printed is None or not self.lines:
            return None
        net = self.lines_total - self.discount
        return any(abs(net + extra - printed) <= 0.05 for extra in (0.0, self.tax))


def _clean(line: str) -> str:
    text = normalise(line).replace("٫", ".").replace("٬", ",").lower()
    # 1,250.00 is a thousands separator; otherwise a comma is a decimal point.
    text = re.sub(r"(?<=\d),(?=\d{3}\.\d)", "", text)
    text = re.sub(r"(?<=\d),(?=\d)", ".", text)
    return text


def _date(text: str) -> date | None:
    for m in _DATE.finditer(text):
        if m.group(1):
            y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        else:
            d, mo, y = int(m.group(4)), int(m.group(5)), int(m.group(6))
            if y < 100:
                y += 2000
        try:
            return date(y, mo, d)
        except ValueError:
            continue
    return None


def _kind(text: str) -> str | None:
    for kind, pattern in _KINDS:
        if pattern.search(text):
            return kind
    return None


def _numbers(text: str) -> tuple[float | None, float | None, str]:
    """(amount, count, the text with both taken out)."""
    taken: list[tuple[int, int]] = []
    count = unit_price = None
    m = _TIMES.search(text)
    if m:
        count, unit_price = float(m.group("a")), float(m.group("b"))
        taken.append(m.span())
    weights = [w.span() for w in _WITH_UNIT.finditer(text)]

    def free(span: tuple[int, int]) -> bool:
        return not any(s <= span[0] < e for s, e in taken + weights)

    loose = [n for n in _NUMBER.finditer(text) if free(n.span())]
    amount = None
    if loose:
        last = loose[-1]
        amount = float(last.group())
        taken.append(last.span())
    elif count is not None and unit_price is not None:
        amount = round(count * unit_price, 2)

    name = text
    for s, e in sorted(taken, reverse=True):
        name = name[:s] + " " + name[e:]
    name = _CURRENCY.sub(" ", name)
    name = re.sub(r"[^\w\s.]|_", " ", name)
    name = re.sub(r"\s+", " ", name).strip(" .")
    return amount, count, name


def parse(text: str) -> ParsedReceipt:
    receipt = ParsedReceipt()
    waiting_name: str | None = None
    raw_waiting = ""
    seen_item = False

    for raw in text.splitlines():
        raw = raw.strip()
        if not raw:
            continue
        t = _clean(raw)
        if receipt.bought_on is None:
            receipt.bought_on = _date(t)
        t = _TIME.sub(" ", _DATE.sub(" ", t))
        t = _LONG_DIGITS.sub(" ", t)

        kind = _kind(t)
        amount, count, name = _numbers(t)
        has_words = bool(_LETTERS.search(name))

        if kind in {"total", "subtotal", "tax", "discount"}:
            waiting_name = None
            if amount is not None:
                if kind == "total":
                    receipt.total = amount
                elif kind == "subtotal":
                    receipt.subtotal = amount
                elif kind == "tax":
                    receipt.tax = amount
                else:
                    receipt.discount += abs(amount)
            continue
        if kind in {"payment", "other"}:
            waiting_name = None
            continue

        if has_words and amount is None:
            # Words without a price: the shop's name at the top, or a bought
            # line whose numbers OCR put on the next line.
            if not seen_item and not receipt.shop and not receipt.lines:
                receipt.shop = re.sub(r"\s+", " ", raw)
            else:
                waiting_name, raw_waiting = name, raw
            continue

        if amount is None or amount <= 0:
            continue

        if not has_words:
            if waiting_name is None:
                continue
            name, raw = waiting_name, f"{raw_waiting} {raw}"
        waiting_name = None
        seen_item = True
        receipt.lines.append(ParsedLine(text=raw, name=name, amount=amount, count=count))

    return receipt
