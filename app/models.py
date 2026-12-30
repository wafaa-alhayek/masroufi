from datetime import date, datetime, timezone
from enum import Enum

from sqlmodel import Field, SQLModel


class Currency(str, Enum):
    ILS = "ILS"
    USD = "USD"
    JOD = "JOD"
    EGP = "EGP"


class SourceKind(str, Enum):
    BANK = "bank"
    WALLET = "wallet"
    CASH = "cash"
    MANUAL = "manual"
    CREDIT = "credit"  # «على الدفتر»: goods taken now, paid for later


class Source(SQLModel, table=True):
    """Where transactions came from.

    Households in Gaza pay through several providers at once — a bank plus two or
    three wallets — and no single export shows the whole picture. Every
    transaction therefore belongs to a source, so that imports can be deduplicated
    per provider and money moved between the household's own accounts can be
    recognised instead of counted as spending.
    """

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(index=True, unique=True)
    name: str
    kind: SourceKind = SourceKind.WALLET
    default_currency: Currency = Currency.ILS


class CategorySource(str, Enum):
    """Where a transaction's current category came from.

    USER always wins over MODEL: a correction is never overwritten by a later
    re-classification.
    """

    MODEL = "model"
    USER = "user"
    RULE = "rule"
    UNSET = "unset"


class HouseholdMode(str, Enum):
    """Whether the one person using the app spends for a household or for themselves."""

    HOUSEHOLD = "household"
    ALONE = "alone"


class Scope(str, Enum):
    """Which money a total or a budget counts: «الكل», «البيت» or «إلي»."""

    ALL = "all"
    HOUSEHOLD = "household"
    PERSONAL = "personal"


class Goal(str, Enum):
    """What the user wants from the app: save, see where it goes, or cut costs."""

    SAVE = "save"
    WHERE = "where"
    CUT = "cut"


class CardFeedback(SQLModel, table=True):
    """What the household told one kind of dashboard card, from -3 to 3."""

    kind: str = Field(primary_key=True, max_length=40)
    score: int = 0


class Household(SQLModel, table=True):
    """Who eats, so quantities can be scaled to them.

    Two numbers rather than a profile per person: it is enough to stop the app
    over-buying, and it stores less about a family than the alternative.
    """

    id: int | None = Field(default=None, primary_key=True)
    mode: HouseholdMode | None = Field(
        default=None,
        description="«بتصرف على بيت ولا على حالك؟», asked once at first launch. None "
        "until answered.",
    )
    adults: int = Field(default=2, ge=0)
    children: int = Field(default=0, ge=0)
    child_portion_ratio: float = Field(
        default=0.6,
        gt=0,
        le=1,
        description="A child's share of an adult portion. Adjustable, because a "
        "teenager eats like an adult.",
    )
    goal: Goal | None = Field(default=None, description="Asked once, after about ten transactions.")
    goal_skipped: bool = Field(default=False, description="«مش هلأ»: do not ask again.")

    @property
    def adult_equivalents(self) -> float:
        return self.adults + self.children * self.child_portion_ratio


class ShelfLife(str, Enum):
    """How long something keeps without refrigeration.

    This drives the whole shopping-list shape: refrigeration is scarce, so
    perishables are bought the day they are cooked, while anything that keeps is
    aggregated into one weekly shop for the better unit price.
    """

    PERISHABLE = "perishable"
    KEEPS_DAYS = "keeps_days"
    STABLE = "stable"

    @property
    def buy_daily(self) -> bool:
        return self is ShelfLife.PERISHABLE


class ItemRole(str, Enum):
    """What an ingredient does in a dish, so a substitute can be suggested when
    it is not available at the shop."""

    GRAIN = "grain"
    PULSE = "pulse"
    MEAT = "meat"
    POULTRY = "poultry"
    FISH = "fish"
    EGG = "egg"
    DAIRY = "dairy"
    VEG_LEAF = "veg_leaf"
    VEG_FRUIT = "veg_fruit"
    VEG_ROOT = "veg_root"
    FRUIT = "fruit"
    BREAD = "bread"
    FAT = "fat"
    SWEETENER = "sweetener"
    SPICE = "spice"
    PASTE = "paste"
    DRINK = "drink"
    # Added with the researched catalogue in data/raw. Tinned meat and fish that
    # is not one species, and the shelf-stable groups a pantry is mostly made of.
    CANNED_PROTEIN = "canned_protein"
    NUTS_SEEDS = "nuts_seeds"
    CONDIMENT = "condiment"
    SWEETS = "sweets"
    SNACK = "snack"
    READY_MEAL = "ready_meal"
    BABY = "baby"
    OTHER = "other"


class Unit(str, Enum):
    GRAM = "g"
    ML = "ml"
    PIECE = "piece"
    BUNCH = "bunch"


class Item(SQLModel, table=True):
    """A grocery item the household might buy."""

    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(index=True, unique=True)
    name_en: str
    name_ar: str
    unit: Unit = Unit.GRAM
    shelf_life: ShelfLife = ShelfLife.STABLE
    role: ItemRole = ItemRole.OTHER
    purchase_step: float = Field(
        default=1.0,
        gt=0,
        description="Smallest sensible amount to buy, e.g. 50 g of rice or 1 egg. "
        "Quantities are rounded up to a multiple of this after aggregating, not "
        "before, so rounding does not multiply waste across a week.",
    )
    keeps_days_at_20c: float = Field(
        default=180.0,
        gt=0,
        description="Shelf life at the 20 degree reference, without refrigeration.",
    )
    q10: float = Field(
        default=2.0,
        gt=1,
        description="How much faster this spoils per 10 degrees. About 2 for most "
        "foods, higher for fresh produce and meat where microbial growth drives it.",
    )
    needs_review: bool = Field(
        default=False,
        description="Created automatically rather than from the seeded catalogue, "
        "so its unit, role and shelf life are a guess until someone checks.",
    )


class DishSource(str, Enum):
    SEED = "seed"
    AI = "ai"
    USER = "user"


class MealSlot(str, Enum):
    BREAKFAST = "breakfast"
    LUNCH = "lunch"
    DINNER = "dinner"


class Dish(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    slug: str = Field(index=True, unique=True)
    name_en: str
    name_ar: str
    default_slot: MealSlot = MealSlot.LUNCH

    # Cooking fuel. Where gas is scarce, a long simmer is part of a dish's price,
    # so a plan can be checked against the gas actually available.
    full_flame_minutes: int = Field(default=0, ge=0)
    simmer_minutes: int = Field(default=0, ge=0)
    burners: int = Field(default=1, ge=0, description="Rings lit at once.")

    source: DishSource = DishSource.SEED
    edited_by_household: bool = Field(default=False)
    needs_review: bool = Field(
        default=False,
        index=True,
        description="True until a cook has checked the amounts and times. Such a dish "
        "is never suggested and never enters a shopping list, because a wrong amount "
        "here is wasted money or a short meal.",
    )
    draft_confidence: str = Field(
        default="high",
        description="From the drafting step: high, medium or low. Kept so a reviewer "
        "can start with the ones the drafter was least sure of.",
    )
    in_offline_bundle: bool = Field(
        default=True,
        index=True,
        description="Part of the curated set shipped for offline use. The rest are "
        "searchable when there is a connection.",
    )
    notes: str = Field(default="", description="Anything a reviewer should know.")


class DishAlias(SQLModel, table=True):
    """Another name people search for.

    Households do not all call a dish the same thing, and a picker that matches only
    one spelling is a picker nobody finds anything in.
    """

    id: int | None = Field(default=None, primary_key=True)
    dish_id: int = Field(foreign_key="dish.id", index=True)
    name: str = Field(index=True)


class DishItem(SQLModel, table=True):
    """An ingredient of a dish, quantified per adult portion."""

    id: int | None = Field(default=None, primary_key=True)
    dish_id: int = Field(foreign_key="dish.id", index=True)
    item_id: int = Field(foreign_key="item.id", index=True)
    qty_per_adult: float = Field(gt=0)
    optional: bool = Field(default=False)


class DishPortion(SQLModel, table=True):
    """The household's remembered 'we need more/less than this for that dish'."""

    id: int | None = Field(default=None, primary_key=True)
    dish_id: int = Field(foreign_key="dish.id", index=True, unique=True)
    factor: float = Field(default=1.0, gt=0)


class PlannedMeal(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    plan_date: date = Field(index=True)
    slot: MealSlot = MealSlot.LUNCH
    dish_id: int = Field(foreign_key="dish.id", index=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class PriceSource(str, Enum):
    """Where a price observation came from, because it changes how much it is
    trusted.

    First-hand prices from the household's own shops outweigh a regional average
    published for a different market.
    """

    PURCHASE = "purchase"
    MANUAL = "manual"
    RECEIPT = "receipt"
    CROWD = "crowd"
    # A public market-price channel: local and dated, but second-hand and
    # unverified, so it counts like a published reference.
    CHANNEL = "channel"
    REFERENCE = "reference"


class PriceObservation(SQLModel, table=True):
    """What something cost, once, somewhere, on a date.

    There is deliberately no price column on Item. In a market where recorded food
    prices have moved by tens of percent inside a month, a stored price is wrong
    silently and somebody plans around it. Prices are only ever observations, and
    the current estimate is computed from them on demand.

    A manual correction is a new observation too, not an override that sticks.
    """

    id: int | None = Field(default=None, primary_key=True)
    item_id: int = Field(foreign_key="item.id", index=True)

    per_unit: float = Field(
        description="Price for one unit of the item — one gram, one millilitre, "
        "one piece. Kept unscaled so any quoting convention can be derived."
    )
    currency: Currency = Currency.ILS

    quantity: float = Field(description="What was bought, for auditing the figure.")
    paid: float

    source: PriceSource = PriceSource.MANUAL
    observed_on: date = Field(index=True)
    vendor_id: int | None = Field(default=None, foreign_key="vendor.id", index=True)
    note: str = ""
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class ReceiptLineState(str, Enum):
    """Where one receipt line stands.

    `MATCHED` was decided by the app: an exact catalogue name, or the matcher
    above the confidence threshold. `ASK` waits for the household. Only their
    answer makes a line `CONFIRMED` or `NOT_AN_ITEM`, and nothing the app does
    later overwrites it.
    """

    MATCHED = "matched"
    ASK = "ask"
    UNMATCHED = "unmatched"
    CONFIRMED = "confirmed"
    NOT_AN_ITEM = "not_an_item"


class Receipt(SQLModel, table=True):
    """One shop receipt, read from the text the phone's OCR produced.

    The photo never reaches the server; only its text does. That text is kept,
    with long numbers redacted, so a wrong reading can be traced to what the
    OCR actually saw.
    """

    id: int | None = Field(default=None, primary_key=True)
    shop: str = Field(default="", description="As printed at the top, if anything was.")
    vendor_id: int | None = Field(default=None, foreign_key="vendor.id", index=True)
    bought_on: date = Field(index=True)
    date_from: str = Field(
        default="receipt",
        description="receipt: printed on it. capture: when the photo was taken. "
        "upload: neither was known, so the day it arrived.",
    )
    total: float | None = Field(default=None, description="The printed total, if found.")
    lines_total: float = 0.0
    adds_up: bool | None = Field(
        default=None,
        description="Whether the lines add up to the printed total. False usually "
        "means the OCR missed or misread a line. None when no total was found.",
    )
    currency: Currency = Currency.ILS
    text: str = Field(default="", description="The OCR text, long numbers redacted.")
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class ReceiptLine(SQLModel, table=True):
    """One bought thing on a receipt, and what it was matched to."""

    id: int | None = Field(default=None, primary_key=True)
    receipt_id: int = Field(foreign_key="receipt.id", index=True)
    position: int
    text: str = Field(description="The line as read, long numbers redacted.")
    name: str = Field(default="", description="The line without its price, used for matching.")
    amount: float = Field(description="What the line cost in total.")
    count: float | None = Field(default=None, description="From «2 × 4.50», when printed.")

    item_id: int | None = Field(default=None, foreign_key="item.id", index=True)
    quantity: float | None = Field(
        default=None, description="In the item's own unit. None when the line does not say."
    )
    state: ReceiptLineState = Field(default=ReceiptLineState.ASK, index=True)
    method: str = Field(default="", description="rule, model or user.")
    confidence: float | None = None
    candidates: str = Field(
        default="", description="Item ids offered when asking, comma-separated, best first."
    )
    problem: str = Field(default="", description="Why there is no price, or why it asks.")
    price_id: int | None = Field(default=None, foreign_key="priceobservation.id")


class StockSource(str, Enum):
    """Where something in the pantry came from.

    Aid is first-class rather than lumped in with purchases: most of what is in a
    Gaza household's store cupboard right now arrived in a parcel, not from a
    shop, and the app should not ask anyone to buy what they were given.
    """

    AID = "aid"
    PURCHASED = "purchased"
    GIFT = "gift"
    HOMEGROWN = "homegrown"
    # Something the household already had when it started using the app. Its own
    # value rather than "unknown", because "we already had olive oil" is a real
    # answer and `unknown` is where answers go to be lost.
    ALREADY_HAD = "already_had"
    UNKNOWN = "unknown"


class StockCondition(str, Enum):
    """Whether what is in the cupboard is still worth cooking.

    `AT_RISK` and `SPOILED` exist because a sack of flour that has sat through a
    hot summer is not the asset an inventory count says it is.
    """

    GOOD = "good"
    AT_RISK = "at_risk"
    SPOILED = "spoiled"


class PantryStock(SQLModel, table=True):
    """What the household already has.

    Without this the app assumes every ingredient must be bought, which is wrong
    for a household holding months of aid staples — and produces a shopping list
    that asks for more of what they already cannot get through.
    """

    id: int | None = Field(default=None, primary_key=True)
    item_id: int = Field(foreign_key="item.id", index=True)
    quantity: float = Field(description="In the item's own unit. May be spent down to 0.")
    unit: Unit = Unit.GRAM

    source: StockSource = StockSource.UNKNOWN
    condition: StockCondition = StockCondition.GOOD
    acquired_on: date = Field(index=True)
    note: str = ""

    parcel_id: int | None = Field(
        default=None, foreign_key="aidparcel.id", index=True
    )
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class AidParcel(SQLModel, table=True):
    """One delivery, so a household records it once instead of item by item."""

    id: int | None = Field(default=None, primary_key=True)
    received_on: date = Field(index=True)
    label: str = Field(default="", description="Who it came from, if worth recording.")
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class ItemFeeling(str, Enum):
    """How the household feels about eating something.

    `WEARY` is the one that matters. After months of eating the same few things,
    not wanting lentils again is a real constraint on what a household will
    actually cook, and a planner that ignores it produces plans nobody follows.
    """

    NEUTRAL = "neutral"
    LIKED = "liked"
    WEARY = "weary"


class ItemPreference(SQLModel, table=True):
    """Set by the household, for its own reasons, which it is never asked to give."""

    id: int | None = Field(default=None, primary_key=True)
    item_id: int = Field(foreign_key="item.id", index=True, unique=True)
    feeling: ItemFeeling = ItemFeeling.NEUTRAL
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class GasBudget(SQLModel, table=True):
    """How much cooking gas the household has for a period, and what it cost.

    Entered by the household because nothing else can know it: a cylinder's
    remaining weight is not on any statement.
    """

    id: int | None = Field(default=None, primary_key=True)
    starts_on: date = Field(index=True)
    ends_on: date
    kg_available: float = Field(gt=0)
    price_per_kg: float | None = Field(
        default=None, description="For costing a plan in money as well as in gas."
    )
    currency: Currency = Currency.ILS
    note: str = ""
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class LineState(str, Enum):
    PENDING = "pending"
    PURCHASED = "purchased"
    # Covered by what the household already has, so it costs nothing and is
    # not a gap in the plan either.
    FROM_STOCK = "from_stock"
    UNAVAILABLE = "unavailable"
    SKIPPED = "skipped"


class ShoppingLine(SQLModel, table=True):
    """One thing to buy, in one of the two lists."""

    id: int | None = Field(default=None, primary_key=True)

    week_start: date = Field(index=True)
    buy_on: date | None = Field(
        default=None,
        index=True,
        description="The day it must be bought, for perishables. None means any "
        "time this week.",
    )
    item_id: int = Field(foreign_key="item.id", index=True)
    quantity: float = Field(description="What still has to be bought.")
    unit: Unit = Unit.GRAM

    required: float = Field(
        default=0.0, description="What the plan needs in total, before the cupboard."
    )
    from_stock: float = Field(
        default=0.0, description="How much of that the household already has."
    )
    covers_through: date | None = Field(
        default=None,
        description="For a weekly line, the last day it is expected to cover. An "
        "item that keeps four days can have a weekly line for the start of the week "
        "and daily lines after it.",
    )

    state: LineState = Field(default=LineState.PENDING, index=True)
    paid: float | None = Field(default=None, description="What it actually cost.")
    transaction_id: int | None = Field(default=None, foreign_key="transaction.id")
    replaced_by_id: int | None = Field(
        default=None, description="The substitute line created when this was unavailable."
    )
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class Vendor(SQLModel, table=True):
    """A place the household pays, accumulated across imports.

    This is the dataset the tidying layer exists to build. Once a vendor's
    category is confirmed by the household, later transactions from the same
    vendor are categorised from this table with no model call at all — the app
    gets cheaper and more accurate the longer it is used.
    """

    id: int | None = Field(default=None, primary_key=True)

    name: str = Field(index=True, description="Tidied display name.")
    match_key: str = Field(index=True, unique=True, description="What aliases resolve to.")

    category: str | None = Field(default=None, index=True)
    category_confirmed: bool = Field(
        default=False, description="True once a human said so. Never overwritten by a model."
    )

    category_label: str = Field(
        default="", description="Own name for an «other» vendor; see Transaction."
    )
    times_seen: int = Field(default=0)
    total_spent: float = Field(default=0.0)
    first_seen: date | None = None
    last_seen: date | None = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class VendorAlias(SQLModel, table=True):
    """Every spelling of a vendor that has been seen on a statement.

    Kept so that the same shop written three ways stays one vendor, and so a bad
    merge can be traced back to the note that caused it.
    """

    id: int | None = Field(default=None, primary_key=True)
    vendor_id: int = Field(foreign_key="vendor.id", index=True)
    alias_key: str = Field(index=True, unique=True)
    raw_example: str = Field(description="One real note that produced this alias.")


class Transaction(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)

    booked_on: date
    amount: float = Field(description="Positive for money in, negative for money out.")
    currency: Currency = Currency.ILS

    note: str = Field(description="As it appeared on the statement, unmodified.")
    note_key: str = Field(index=True, description="Normalised note, for caching and grouping.")

    # Both forms are kept on purpose. The raw note above is what the household will
    # recognise — it is what their bank actually wrote, and it is the thing that jogs
    # the memory when they are asked what a transaction was. The cleaned form below is
    # what the model was given, which is what makes a wrong category diagnosable: you
    # can see whether the reading was wrong or the decision was.
    note_clean: str = Field(
        default="",
        description="What the classifier actually saw: redacted, translated if it was "
        "not already Latin script, and tidied of payment-network filler.",
    )
    note_translated: bool = Field(
        default=False,
        description="Whether the translation step ran on this note, as opposed to it "
        "passing through unchanged.",
    )
    vendor_id: int | None = Field(default=None, foreign_key="vendor.id", index=True)

    source_id: int | None = Field(default=None, foreign_key="source.id", index=True)
    external_id: str | None = Field(
        default=None,
        index=True,
        description="The provider's own reference, when the export supplies one. "
        "Authoritative for deduplication when present.",
    )

    is_internal_transfer: bool = Field(
        default=False,
        index=True,
        description="Money moved between the household's own accounts, e.g. a "
        "bank-to-wallet top-up. Excluded from spending totals.",
    )
    transfer_peer_id: int | None = Field(
        default=None, description="The matching transaction on the other side."
    )

    category: str | None = Field(default=None, index=True)
    category_label: str = Field(
        default="",
        description="The household's own name for an «other» transaction, e.g. "
        "'phone repair'. Shown instead of «other»; empty for every other category.",
    )
    category_source: CategorySource = CategorySource.UNSET
    confidence: float | None = None
    reducibility: int | None = Field(
        default=None, description="Index into taxonomy.REDUCIBILITY_SCALE."
    )
    needs_review: bool = Field(default=True, index=True)

    # What the bank cannot know. Both are the household's own words and stay
    # editable for every transaction, imported ones included.
    for_whom: str = Field(
        default="",
        index=True,
        description="A person from the household list, or empty for the whole household.",
    )
    details: str = Field(default="", description="Free text, e.g. 'for university'.")
    # «إلي»: the user's own spending (their phone credit, their coffee) rather than
    # the household's. One list for both, because both come out of the same
    # wallet; two lists would never add up to what is in it.
    personal: bool = Field(default=False, index=True)

    # «ما بتنحسب»: left out of every total but kept, because duplicate
    # detection counts rows and a deleted imported row would come back on the
    # next import of the same statement.
    excluded: bool = Field(default=False, index=True)

    import_batch: str = Field(index=True)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class RecurringCandidate(SQLModel, table=True):
    """A detected repeat pattern, awaiting the user's confirmation.

    Found by arithmetic, not by the model: same normalised note or same amount,
    recurring on a roughly regular cadence.
    """

    id: int | None = Field(default=None, primary_key=True)

    note_key: str = Field(index=True)
    amount: float
    currency: Currency = Currency.ILS
    occurrences: int
    median_gap_days: float
    first_seen: date
    last_seen: date

    suggested_category: str | None = None
    suggested_label: str | None = None
    confirmed: bool | None = Field(
        default=None, description="None = not yet answered, True/False = user's answer."
    )
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class Person(SQLModel, table=True):
    """Someone in the household that money is spent for: «مواصلات · لإسراء».

    A name only. The app does not need ages, relationships or anything else
    about a family to answer "who did this money go to".
    """

    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(index=True, unique=True, max_length=40)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class BudgetPeriod(str, Enum):
    WEEK = "week"
    FORTNIGHT = "fortnight"
    MONTH = "month"
    DAYS = "days"  # any other length, set in `days`


class Budget(SQLModel, table=True):
    """A limit the household set for one category, over a period they chose.

    The period repeats from `starts_on`: a fortnight from the day the salary
    arrives, a month from the 5th, ten days from the aid payment. The window is
    worked out on read, so nothing has to roll over at midnight.
    """

    id: int | None = Field(default=None, primary_key=True)
    # One budget per category and scope: groceries for the house and groceries
    # for oneself can each have a limit.
    category: str = Field(index=True)
    scope: Scope = Field(default=Scope.ALL, index=True)
    amount: float = Field(gt=0)
    currency: Currency = Currency.ILS
    period: BudgetPeriod = BudgetPeriod.MONTH
    days: int | None = Field(default=None, ge=1, le=366, description="Only for period `days`.")
    starts_on: date
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class PartyKind(str, Enum):
    SHOP = "shop"
    PERSON = "person"


class Party(SQLModel, table=True):
    """Someone the household owes, or who owes the household: a shop's tab
    («الدفتر») or a relative. A name only, like `Person`."""

    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(index=True, unique=True, max_length=40)
    kind: PartyKind = PartyKind.PERSON
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class LedgerKind(str, Enum):
    """The four movements, from the household's side.

    borrow  — goods or cash taken, owed back   (we owe more)
    repay   — paying that back                 (we owe less)
    lend    — money given, to come back        (they owe more)
    collect — getting it back                  (they owe less)

    None of them is spending. Goods on the tab are spending, but that is the
    linked transaction's job, on the day the goods were taken.
    """

    BORROW = "borrow"
    REPAY = "repay"
    LEND = "lend"
    COLLECT = "collect"


class LedgerEntry(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    party_id: int = Field(foreign_key="party.id", index=True)
    kind: LedgerKind
    amount: float = Field(gt=0)
    currency: Currency = Currency.ILS
    on: date
    due_on: date | None = Field(default=None, description="When it was promised back, if ever.")
    note: str = Field(default="", max_length=200)
    transaction_id: int | None = Field(
        default=None,
        foreign_key="transaction.id",
        index=True,
        description="The transaction this entry was raised by: goods on the tab, or a "
        "payment that paid a debt. Edited and removed with it.",
    )
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class Dismissal(SQLModel, table=True):
    """A question the household answered «لا» to, so it is not asked again."""

    key: str = Field(primary_key=True, max_length=160)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
