"""Reading OCR text with rules: shop, date, total, and the bought lines."""

from datetime import date

from app.receipts.parse import parse

RECEIPT = """سوبر ماركت الأمل
النصيرات - شارع صلاح الدين
هاتف 0599123456
فاتورة رقم 10234
التاريخ 12/11/2026 10:45
رز مصري 5ك 35.00
سكر ابيض 2 كيلو 12.50
زيت ذرة 1 لتر
1 x 18.00 18.00
بيض طبق ٢٨٫٠٠
بندورة 6.00
2 x 4.50 9.00 تونة
المجموع 108.50
نقدا 110.00
الباقي 1.50
شكرا لزيارتكم"""


def test_reads_the_header_and_the_total():
    r = parse(RECEIPT)
    assert r.shop == "سوبر ماركت الأمل"
    assert r.bought_on == date(2026, 11, 12)
    assert r.total == 108.50
    assert r.lines_total == 108.50
    assert r.adds_up is True


def test_reads_every_bought_line_and_nothing_else():
    r = parse(RECEIPT)
    assert [(l.name, l.amount) for l in r.lines] == [
        ("رز مصري 5ك", 35.0),
        ("سكر ابيض 2 كيلو", 12.5),
        ("زيت ذره 1 لتر", 18.0),
        ("بيض طبق", 28.0),
        ("بندوره", 6.0),
        ("تونه", 9.0),
    ]


def test_joins_a_name_to_the_numbers_ocr_put_under_it():
    line = parse(RECEIPT).lines[2]
    assert line.text == "زيت ذرة 1 لتر 1 x 18.00 18.00"
    assert line.count == 1.0


def test_count_times_price_without_a_line_total():
    r = parse("لبنة 3 × 4.00")
    assert (r.lines[0].amount, r.lines[0].count) == (12.0, 3.0)


def test_payment_change_and_numbers_are_not_bought_lines():
    r = parse("سكر 10.00\nفيزا 10.00\nchange 0.00\n6251234567890 15.00\nTotal 10.00")
    assert [l.name for l in r.lines] == ["سكر"]
    assert r.total == 10.0


def test_a_barcode_is_never_the_amount():
    r = parse("شاي الربيع 6251234567890 7.50")
    assert r.lines[0].amount == 7.5


def test_whole_shekel_prices_with_spaces_survive():
    r = parse("خبز 2 5 10")
    assert r.lines[0].amount == 10.0


def test_a_missing_line_is_reported_not_hidden():
    r = parse("رز 35.00\nالمجموع 50.00")
    assert r.adds_up is False


def test_discount_and_tax_on_top_still_add_up():
    r = parse("رز 40.00\nسكر 10.00\nخصم 5.00\nضريبة 2.00\nالاجمالي 47.00")
    assert r.discount == 5.0 and r.tax == 2.0
    assert r.adds_up is True


def test_no_total_means_unknown():
    assert parse("رز 35.00").adds_up is None


def test_dates_in_other_shapes():
    assert parse("2026-11-03\nرز 1.00").bought_on == date(2026, 11, 3)
    assert parse("3.11.26\nرز 1.00").bought_on == date(2026, 11, 3)
    assert parse("31/02/2026\nرز 1.00").bought_on is None


def test_decimal_comma_and_thousands():
    assert parse("رز 35,50").lines[0].amount == 35.5
    assert parse("كيس طحين 1,250.00").lines[0].amount == 1250.0
