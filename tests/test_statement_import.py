"""Statements as banks give them: Excel, PDF, and CSV with a title above the
table. All data here is made up."""

from datetime import date, datetime
from io import BytesIO

import pytest

from app.importers.csv_import import ImportError_, parse_csv
from app.importers.statement import detect, parse_lines, parse_statement


def xlsx(rows: list[list]) -> bytes:
    from openpyxl import Workbook

    book = Workbook()
    cover = book.active
    cover.title = "معلومات"
    cover.append(["كشف حساب"])
    sheet = book.create_sheet("الحركات")
    for row in rows:
        sheet.append(row)
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def pdf(lines: list[str]) -> bytes:
    """A one-page PDF with these lines of (Latin) text, built by hand."""
    text = "BT /F1 10 Tf 40 800 Td 14 TL " + " ".join(
        "(" + line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") + ") Tj T*" for line in lines
    ) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(text)} >>\nstream\n{text}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = "%PDF-1.4\n"
    offsets = []
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{body}\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n"
    out += "".join(f"{o:010d} 00000 n \n" for o in offsets)
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    return out.encode("latin-1")


# ------------------------------------------------------------------ files --


def test_the_bytes_say_what_the_file_is():
    assert detect(b"%PDF-1.7 ...") == "pdf"
    assert detect(xlsx([["x"]])) == "xlsx"
    assert detect(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1") == "xls"
    assert detect(b"\x89PNG\r\n\x1a\n") == "image"
    assert detect(b"Date,Amount\n") == "csv"


def test_a_screenshot_is_not_read_here():
    with pytest.raises(ImportError_, match="picture"):
        parse_statement(b"\x89PNG\r\n\x1a\n....", batch="t")


# ------------------------------------------------------------------ excel --


def test_excel_with_a_title_above_the_table_and_arabic_headers():
    raw = xlsx([
        ["بنك فلسطين"],
        ["رقم الحساب", "0000-000000"],
        [],
        ["التاريخ", "البيان", "مدين", "دائن", "الرصيد"],
        [datetime(2026, 3, 1, 9, 30), "راتب شهر شباط", None, 2500, 2500],
        [datetime(2026, 3, 2), "سوبرماركت الأمل", 145.5, None, 2354.5],
        ["المجموع", None, 145.5, 2500, None],
    ])
    rows = parse_statement(raw, batch="t")
    assert [(r.booked_on, r.amount, r.note) for r in rows] == [
        (date(2026, 3, 1), 2500.0, "راتب شهر شباط"),
        (date(2026, 3, 2), -145.5, "سوبرماركت الأمل"),
    ]


def test_the_statement_sheet_is_found_behind_a_cover_sheet():
    raw = xlsx([["Date", "Description", "Amount"], ["2026-03-05", "Water tanker", -60]])
    assert parse_statement(raw, batch="t")[0].amount == -60.0


def test_csv_with_a_title_row_and_arabic_indic_digits():
    raw = "كشف حساب\nالتاريخ,البيان,المبلغ\n٠٥/٠٣/٢٠٢٦,غاز,-٨٥٫٥٠\n".encode()
    rows = parse_csv(raw, batch="t")
    assert (rows[0].booked_on, rows[0].amount) == (date(2026, 3, 5), -85.5)


def test_a_trailing_minus_is_a_debit():
    rows = parse_csv(b"Date,Details,Amount\n05/03/2026 10:22,Pharmacy,30.00-\n", batch="t")
    assert rows[0].amount == -30.0


# -------------------------------------------------------------------- pdf --


def test_pdf_lines_take_their_sign_from_the_balance():
    rows = parse_lines([
        "Account statement 01/03/2026 - 31/03/2026",
        "Opening balance 1,000.00",
        "02/03/2026 Salary 2,500.00 3,500.00",
        "03/03/2026 Supermarket 145.50 3,354.50",
        "04/03/2026 Transfer 54.50 3,300.00",
    ], batch="t")
    assert [(r.booked_on.day, r.amount) for r in rows] == [(2, 2500.0), (3, -145.5), (4, -54.5)]
    assert rows[1].note == "Supermarket"


def test_pdf_printed_newest_first_reads_the_same():
    rows = parse_lines([
        "04/03/2026 Transfer 54.50 3,300.00",
        "03/03/2026 Supermarket 145.50 3,354.50",
        "02/03/2026 Salary 2,500.00 3,500.00",
        "Opening balance 1,000.00",
    ], batch="t")
    assert sorted((r.booked_on.day, r.amount) for r in rows) == [(2, 2500.0), (3, -145.5), (4, -54.5)]


def test_pdf_without_a_balance_reads_the_words():
    rows = parse_lines(["2026-03-02 إيداع نقدي 300.00", "2026-03-03 مخبز 12.00"], batch="t")
    assert [r.amount for r in rows] == [300.0, -12.0]


def test_a_real_pdf_file_is_read_end_to_end():
    raw = pdf([
        "Bank statement",
        "Opening balance 500.00",
        "02/03/2026 Water tanker 60.00 440.00",
        "05/03/2026 Deposit 200.00 640.00",
    ])
    rows = parse_statement(raw, batch="t")
    assert [(r.booked_on, r.amount, r.note) for r in rows] == [
        (date(2026, 3, 2), -60.0, "Water tanker"),
        (date(2026, 3, 5), 200.0, "Deposit"),
    ]


def test_a_pdf_with_no_transactions_says_so():
    with pytest.raises(ImportError_):
        parse_statement(pdf(["Nothing to see here"]), batch="t")


# -------------------------------------------------------------------- api --


def test_an_excel_statement_imports_through_the_api(client):
    raw = xlsx([
        ["التاريخ", "البيان", "المبلغ"],
        [datetime(2026, 3, 2), "صيدلية الشفاء", -30],
        [datetime(2026, 3, 3), "تعبئة مياه", -20],
    ])
    r = client.post(
        "/api/import?source=bop",
        files={"file": ("statement.xlsx", raw, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert r.status_code == 200, r.text
    assert r.json()["imported"] == 2
    again = client.post("/api/import?source=bop", files={"file": ("statement.xlsx", raw, "application/octet-stream")})
    assert again.json()["duplicates_skipped"] == 2


def test_a_picture_is_refused_with_a_reason(client):
    r = client.post("/api/import?source=jawwalpay", files={"file": ("shot.png", b"\x89PNG\r\n\x1a\n....", "image/png")})
    assert r.status_code == 422
    assert "picture" in r.json()["detail"]
