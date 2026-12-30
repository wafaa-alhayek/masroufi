// «مصروفي»: the money app. Home, expenses, the tab («الدفتر»). Its sister app
// «مطبخي» (../kitchen/) holds the kitchen side; both write to the same
// household, so a purchase recorded there is an expense here.
// Hash routes, no framework, no build step.

import * as api from "../../shared/js/api.js";
import * as f from "../../shared/js/fmt.js";
import {
  root, ICON, banner, page, loading, placeToast, toast, sheet, closeSheet, chips, wireChips,
  remember, recall, render, setTabs, startApp, needsStart,
} from "../../shared/js/ui.js";
import { CAT, COMMON, SOURCES, NEXT, catName, cash, typed, home, loadHome, alone, whomOptions, whomBody, whomOf } from "./words.js";
import { viewBudgets, budgetCard, budgetActs } from "./budgets.js";
import { viewDebts, viewParty, debtActs } from "./debts.js";
import { viewQuestions } from "./questions.js";
import { dashboardHtml, dashboardActs } from "./dashboard.js";
import { viewSettings, personSheet, settingsActs } from "./settings.js";
import { viewReceipts, viewReceipt, receiptActs, onFill, markRecorded } from "./receipts.js";
import { readMessage } from "./read.js";

setTabs([
  ["home", "#/home", "الرئيسية", '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'],
  ["expenses", "#/expenses", "المصاريف", '<path d="M5 6h14M5 12h14M5 18h9"/>'],
  ["add", "#/add", "مصروف جديد"],
  ["debts", "#/debts", "الدفتر", '<path d="M6 3.5h10a2 2 0 0 1 2 2v15l-3-2-3 2-3-2-3 2v-15a2 2 0 0 1 2-2zM9 8.5h6M9 12.5h6"/>'],
  // Not a tab of this app: it opens «مطبخي».
  ["kitchen", "/app/kitchen/#/kitchen/today", "مطبخي", '<path d="M4 11h16v2a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7zM9 4v4M12 3v5M15 4v4"/>'],
]);

// ------------------------------------------------------------------- home --

const GEAR = '<svg viewBox="0 0 24 24"><path d="M5 7h9M18 7h1M5 17h1M10 17h9"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>';

async function viewHome() {
  loading("home");
  // The first two make the screen; the rest add to it when they answer.
  const [h, m, qs, budgets, dash] = await Promise.all([
    api.get(`/api/home?week_start=${f.weekStart()}`),
    api.get(`/api/summary?month=${f.monthKey()}`),
    api.get("/api/questions").catch(() => null),
    api.get("/api/budgets").catch(() => []),
    api.get("/api/dashboard").catch(() => null),
    loadHome(),
  ]);
  const s = h.spend;
  const runway = h.runway[0];
  const atRisk = h.at_risk;
  // The ones that need looking at first.
  const RANK = { over: 0, fast: 1, fine: 2 };
  const shown = [...budgets].sort((x, y) => RANK[x.status] - RANK[y.status]).slice(0, 2);

  const estimate = s.estimate != null
    ? `والمتوقّع لبقية قائمة الأسبوع ${f.money(s.estimate)}${s.estimate_missing ? `، دون ${s.estimate_missing} أصناف لا سعر لها` : ""}`
    : "لا توجد قائمة تسوّق لهذا الأسبوع بعد";

  page(`
    <div class="pad inline between"><button class="grow" data-go="#/expenses" style="text-align:start"><div class="body muted">صُرف في ${f.monthName(f.monthKey())}</div></button>
      <button class="icon-btn" data-go="#/settings" aria-label="الإعدادات">${GEAR}</button></div>
    <button class="pad stack gap-1" data-go="#/expenses" style="text-align:start">
      <div class="inline gap-2" style="align-items:baseline"><div class="amount num" style="font-size:64px;line-height:72px">${Math.round(m.total_out).toLocaleString("en-US")}</div><div class="display muted" style="font-size:32px">₪</div></div>
      <div class="meta">${m.total_in ? `دخل ${f.exact(m.total_in)}` : "عرض المصاريف"}</div>
    </button>
    ${qs && qs.count ? `<div class="pad pt-4"><button class="card outline" data-go="#/questions" style="width:100%;text-align:start">
      <div class="inline between"><div class="stack"><div class="label">${f.count(qs.count, "سؤال واحد", "سؤالان", "أسئلة", "سؤالًا")} بانتظار جواب</div>
      <div class="meta">${qs.settles > qs.count ? `الأجوبة تكفي لـ${f.count(qs.settles, "حركة", "حركتين", "حركات", "حركة")}` : "أولها يحلّ أكثرها"}</div></div>${NEXT}</div></button></div>` : ""}
    ${shown.length ? `<div class="pad pt-5 stack gap-2"><div class="inline between"><div class="meta strong">الميزانيات</div><button class="btn-quiet" data-go="#/budgets">${budgets.length > 2 ? `كلها، ${budgets.length}` : "تعديل"}</button></div>${shown.map(budgetCard).join("")}</div>`
      : '<div class="pad pt-2"><button class="btn-quiet" data-go="#/budgets">تحديد ميزانية</button></div>'}
    ${dashboardHtml(dash)}
    <div class="pad pt-6 stack gap-2"><div class="meta strong">المطبخ</div>
      <button class="card" data-go="/app/kitchen/#/kitchen/today" style="width:100%;text-align:start"><div class="inline between"><div class="stack"><div class="label">بقالة هذا الأسبوع <span class="num">${f.money(s.spent)}</span></div><div class="meta">${estimate}</div></div>${NEXT}</div></button>
      <div class="tiles">
      <button class="tile" data-go="/app/kitchen/#/kitchen/pantry" style="text-align:start">
        <div class="meta">المؤونة تكفي</div>
        <div class="title num">${runway ? f.daysWord(runway.weeks_left * 7) : "—"}</div>
        <div class="meta">${runway ? `ينفد ${f.esc(runway.name_ar)} أولًا` : "تحتاج خطة أسبوع لحسابها"}</div>
      </button>
      <button class="tile" data-go="/app/kitchen/#/kitchen/pantry" style="text-align:start">
        <div class="meta">يُستعمل قريبًا</div>
        <div class="title num${atRisk.length ? " attn" : ""}">${atRisk.length ? f.count(atRisk.length, "صنف", "صنفان", "أصناف", "صنفًا") : "لا شيء"}</div>
        <div class="meta">${atRisk.slice(0, 3).map((a) => f.esc(a.name_ar)).join("، ") || "كل ما في المؤونة بخير"}</div>
      </button></div></div>`, "home");
}

// --------------------------------------------------------------- expenses --

let month = f.monthKey();
let txns = [];
let onlyReview = false;
let scope = "all"; // «الكل | البيت | لي»
let bySource = {}; // source id -> slug

// What was recorded offline and not sent yet, shown in the list as waiting.
function waiting() {
  return api.queued()
    .filter((q) => q.method === "POST" && q.path === "/api/transactions" && q.body?.booked_on?.startsWith(month))
    .map((q) => ({ ...q.body, waiting: true }));
}

async function viewExpenses() {
  loading("expenses");
  await loadHome();
  const split = !alone();
  if (!split) scope = "all";
  const [list, sum, sources] = await Promise.all([
    api.get(`/api/transactions?month=${month}&limit=1000&scope=${scope}`),
    api.get(`/api/summary?month=${month}&scope=${scope}`),
    api.get("/api/sources").catch(() => []),
  ]);
  bySource = Object.fromEntries(sources.map((x) => [x.id, x.slug]));
  txns = list;
  const thisMonth = month === f.monthKey();
  const rows = [...waiting(), ...list].filter((t) => !onlyReview || t.needs_review);

  const cats = Object.entries(sum.by_category).slice(0, 4);
  const top = cats.length ? cats[0][1] : 0;
  const breakdown = cats.length ? `<div class="pad pt-5 stack gap-3">${cats.map(([k, v]) => `
      <div class="stack gap-1"><div class="inline between"><div class="body">${f.esc(CAT[k] || k)}</div><div class="label num">${f.exact(v)}</div></div>
      <div class="meter"><i style="width:${Math.max(4, Math.round((v / top) * 100))}%"></i></div></div>`).join("")}
      ${Object.keys(sum.by_person).length ? `<div class="meta">${Object.entries(sum.by_person).slice(0, 4).map(([k, v]) => `لـ${f.esc(k)} ${f.exact(v)}`).join(" · ")}</div>` : ""}</div>` : "";
  const switcher = split && (sum.by_scope.personal || scope !== "all")
    ? `<div class="pad pt-4"><div class="seg" role="tablist">${[["all", "الكل"], ["household", `البيت ${f.money(sum.by_scope.household)}`], ["personal", `لي ${f.money(sum.by_scope.personal)}`]].map(([k, l]) =>
        `<div role="tab" data-act="scope" data-scope="${k}"${k === scope ? ' class="on" aria-selected="true"' : ""}>${l}</div>`).join("")}</div></div>` : "";

  const extra = [
    sum.total_in ? `دخل ${f.exact(sum.total_in)}` : "",
    sum.debt_repaid ? `وسداد ديون ${f.exact(sum.debt_repaid)} لا يُحسب مصروفًا` : "",
  ].filter(Boolean).join("، ");

  const review = sum.needs_review
    ? `<div class="pad pt-4"><button class="card outline" data-act="only-review" style="width:100%;text-align:start">
        <div class="inline between"><div class="stack"><div class="label">${onlyReview ? "عرض كل المصاريف" : `${sum.needs_review} ${sum.needs_review === 1 ? "مصروف يحتاج" : "مصاريف تحتاج"} تصنيفًا`}</div>
        <div class="meta">${onlyReview ? "المعروض الآن ما يحتاج تصنيفًا فقط" : "التصنيف مرة واحدة يكفي لكل مرة قادمة من المكان نفسه"}</div></div></div></button></div>`
    : "";

  // Grouped by day, newest first.
  const days = new Map();
  for (const t of rows) {
    if (!days.has(t.booked_on)) days.set(t.booked_on, []);
    days.get(t.booked_on).push(t);
  }
  const row = (t) => {
    const meta = t.waiting
      ? '<span class="attn">بالانتظار، يُرسل عند الاتصال</span>'
      : [
          t.needs_review ? '<span class="attn">يحتاج تصنيفًا</span>' : f.esc(catName(t)),
          t.is_internal_transfer ? "بين حساباتك، لا يُحسب" : "",
          bySource[t.source_id] === "credit" ? "على الدفتر" : "",
          t.personal && split ? "لي" : t.for_whom ? `لـ${f.esc(t.for_whom)}` : "",
          f.esc(t.details || ""),
          t.excluded ? "لا يُحسب" : "",
        ].filter(Boolean).join(" · ");
    const amount = `<div class="row-end wide num${t.amount > 0 ? " pos" : ""}${t.excluded ? " struck" : ""}">${t.amount > 0 ? "+" : ""}${cash(t.amount, t.currency)}</div>`;
    return `<button class="row"${t.waiting ? "" : ` data-act="txn" data-txn="${t.id}"`} style="width:100%">
      <div class="row-main" style="text-align:start"><div class="row-title${t.excluded ? " struck" : ""}">${f.esc(t.note)}</div><div class="row-meta">${meta}</div></div>${amount}</button>`;
  };
  const listHtml = rows.length
    ? [...days.entries()].map(([d, ts]) => `<div class="pad pt-5"><div class="meta strong">${f.dayLabel(d)}</div><div class="list">${ts.map(row).join("")}</div></div>`).join("")
    : `<div class="empty" style="padding-top:32px"><div class="title">لا مصاريف مسجّلة في ${f.monthName(month)}</div>
        <div class="meta">${thisMonth ? "يُسجَّل المصروف في ثوانٍ، ومشتريات قائمة المطبخ تظهر هنا تلقائيًا." : "لم يُسجَّل شيء في هذا الشهر."}</div>
        ${thisMonth ? '<button class="btn-quiet" data-go="#/add">تسجيل مصروف</button>' : ""}
        <button class="btn-quiet" data-go="#/import">استيراد كشف حساب</button></div>`;

  page(`
    <div class="pad stack gap-4">
      <div class="inline between"><div class="heading">المصاريف</div>
        <div class="inline gap-2">
          <button class="icon-btn" data-act="month" data-d="-1" aria-label="الشهر السابق">${ICON.back}</button>
          <div class="label" style="min-width:104px;text-align:center">${f.monthName(month)}</div>
          <button class="icon-btn${thisMonth ? " dimmed" : ""}" data-act="month" data-d="1" aria-label="الشهر التالي"${thisMonth ? " disabled" : ""}>${ICON.back.replace("M9 6l6 6-6 6", "M15 6l-6 6 6 6")}</button>
        </div></div>
    </div>
    <div class="pad stack gap-1 pt-4">
      <div class="body muted">صُرف في ${f.monthName(month)}</div>
      <div class="amount num" style="font-size:48px;line-height:56px">${f.exact(sum.total_out)}</div>
      ${extra ? `<div class="meta">${extra}</div>` : ""}
      <div><button class="btn-quiet" data-go="#/import">استيراد كشف حساب</button></div>
    </div>
    ${switcher}${review}${onlyReview ? "" : breakdown}${listHtml}`, "expenses");
}

// One expense: put it in the right category, fix it, or take it out.
function txnSheet(t) {
  let amount = String(Math.abs(t.amount));
  let note = t.note;
  const d = { whom: whomOf(t), details: t.details || "", on: t.booked_on, label: t.category_label || "" };
  sheet(`
    <div class="pad pt-4 stack gap-1"><div class="title">${f.esc(t.note)}</div>
      <div class="meta">${f.dayLabel(t.booked_on)} · ${t.amount > 0 ? "دخل" : "مصروف"} ${f.exact(t.amount)}${t.excluded ? " · لا يُحسب" : ""}</div></div>
    <div class="stack gap-2 pad pt-5">
      <div class="field-label">${t.needs_review ? "ما هذا المصروف؟" : "التصنيف"}</div>
      ${chips("cat", Object.entries(CAT).map(([k, v]) => [k, v]), t.needs_review ? "" : t.category)}
    </div>
    <div class="stack gap-2 pad pt-5">
      <label class="field-label" for="t-amount">المبلغ</label>
      <div class="field"><input id="t-amount" inputmode="decimal" value="${amount}"><span class="muted">₪</span></div>
      <label class="field-label" for="t-note">الوصف</label>
      <div class="field"><input id="t-note" value="${f.esc(note)}"></div>
      ${t.category === "other" && !t.needs_review ? `<label class="field-label" for="t-label">اسم هذا البند <span class="meta">بدل «أخرى»</span></label>
      <div class="field"><input id="t-label" maxlength="40" value="${f.esc(d.label)}" placeholder="مثلًا: تصليح جوال"></div>` : ""}
      ${t.amount < 0 && !alone() ? `<div class="field-label">لمن؟</div>${chips("whom", whomOptions(d.whom).filter(([k]) => k !== "__new"), d.whom)}` : ""}
      <label class="field-label" for="t-details">تفاصيل <span class="meta">اختياري</span></label>
      <div class="field"><input id="t-details" maxlength="200" value="${f.esc(d.details)}"></div>
      <label class="field-label" for="t-on">اليوم</label>
      <div class="field"><input id="t-on" type="date" max="${f.today()}" value="${d.on}"></div>
    </div>
    <div class="actions pt-5">
      <button class="btn btn-secondary" data-act="t-save">حفظ التعديل</button>
      <button class="btn-quiet" data-act="t-remove">${t.excluded ? "إعادته إلى الحساب" : "إزالة هذا المصروف"}</button>
    </div>`, (el) => {
    wireChips(el, "cat", async (category) => {
      try {
        const out = await api.send("PATCH", `/api/transactions/${t.id}/category`, { category });
        closeSheet();
        const more = out.also_settled ? `، ومعه ${out.also_settled} من المكان نفسه` : "";
        toast(out.queued ? "حُفظ التصنيف، ويُرسل عند الاتصال" : `صُنّف «${CAT[category]}»${more}`);
        render();
      } catch (err) { toast(err.message); }
    });
    el.querySelector("#t-amount").addEventListener("input", (e) => { amount = typed(e.target.value); });
    wireChips(el, "whom", (v) => { d.whom = v; });
    el.querySelector("#t-label")?.addEventListener("input", (e) => { d.label = e.target.value; });
    el.querySelector("#t-details").addEventListener("input", (e) => { d.details = e.target.value; });
    el.querySelector("#t-on").addEventListener("change", (e) => { if (e.target.value) d.on = e.target.value; });
    el.querySelector("#t-note").addEventListener("input", (e) => { note = e.target.value; });
    el.querySelector('[data-act="t-save"]').addEventListener("click", async () => {
      const v = Number(amount);
      if (!(v > 0) || !note.trim()) return toast("المبلغ والوصف مطلوبان");
      try {
        await api.send("PATCH", `/api/transactions/${t.id}`, {
          amount: t.amount < 0 ? -v : v, note: note.trim(), booked_on: d.on, details: d.details.trim(),
          ...(t.amount < 0 ? whomBody(d.whom) : {}), ...(t.category === "other" ? { category_label: d.label.trim() } : {}),
        });
        closeSheet(); toast("حُفظ التعديل"); render();
      } catch (err) { toast(err.message); }
    });
    el.querySelector('[data-act="t-remove"]').addEventListener("click", () => removeTxn(t));
  });
}

// A hand entry is deleted; an imported one is only left out of the totals,
// because deleting it would bring it back with the next import. Either way
// «تراجع» puts it back.
async function removeTxn(t) {
  closeSheet();
  try {
    if (t.excluded) {
      await api.send("PATCH", `/api/transactions/${t.id}`, { excluded: false });
      toast("أُعيد إلى الحساب"); return render();
    }
    try {
      await api.send("DELETE", `/api/transactions/${t.id}`);
      // Put back as it was; a purchase on the tab would need its shop too, so
      // that one is entered again by hand.
      const slug = bySource[t.source_id];
      toast(slug === "credit" ? `حُذف «${t.note}»، ومن الدفتر أيضًا` : `حُذف «${t.note}»`, slug === "credit" ? null : async () => {
        await api.send("POST", "/api/transactions", {
          key: api.newKey(), booked_on: t.booked_on, amount: t.amount, note: t.note,
          category: t.category || null, category_label: t.category_label || "", for_whom: t.for_whom || "",
          details: t.details || "", personal: t.personal, currency: t.currency, source: slug || "manual",
        });
        render();
      });
    } catch (err) {
      if (err.status !== 409) throw err;
      await api.send("PATCH", `/api/transactions/${t.id}`, { excluded: true });
      toast(`لن يُحسب «${t.note}»`, async () => {
        await api.send("PATCH", `/api/transactions/${t.id}`, { excluded: false });
        render();
      });
    }
    render();
  } catch (err) { toast(err.message); }
}

// ------------------------------------------------------------ new expense --

const draft = {};
function resetDraft() {
  Object.assign(draft, {
    kind: "out", amount: "", note: "", category: "", more: false,
    source: recall("source", "cash"), party: "", on: f.today(), incoming: "",
    whom: "", details: "", label: "", open: false, receipt: 0, foreign: "",
  });
}
resetDraft();

// An expense handed over by another app on the phone (House Hub's shopping):
// #/add?amount=35.5&note=…&category=groceries&on=2031-03-05. It only fills the
// screen in. Any app can send one, so each field is checked, and nothing is
// recorded until the person presses save.
function takeIncoming(query) {
  const q = new URLSearchParams(query);
  const amount = q.get("amount") || "";
  const category = q.get("category") || "";
  const on = q.get("on") || "";
  resetDraft();
  draft.incoming = "app";
  if (/^\d{1,7}(\.\d{1,2})?$/.test(amount) && Number(amount) > 0) draft.amount = amount;
  draft.note = (q.get("note") || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (Object.keys(CAT).includes(category) && category !== "transfer_in") {
    draft.category = category;
    draft.more = !COMMON.includes(category);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(on) && !isNaN(new Date(on + "T12:00:00")) && on <= f.today()) draft.on = on;
  // Drop the query, so a reload or «رجوع» does not fill the screen in again.
  history.replaceState(null, "", "#/add");
  return viewAdd();
}
// Filled in from a receipt or a wallet message, to be checked and saved.
function fillFrom(m) {
  resetDraft();
  Object.assign(draft, { incoming: m.from, kind: m.kind, note: m.note || "", on: m.on || f.today(), category: m.category || "", receipt: m.receipt || 0 });
  if (m.currency === "ILS") draft.amount = m.amount;
  else draft.foreign = cash(m.amount, m.currency); // totals are in shekels, so it is typed in shekels
  if (m.source) draft.source = m.source;
  location.hash === "#/add" ? drawAdd() : (location.hash = "#/add");
}
onFill(fillFrom);

function messageSheet() {
  let text = "";
  sheet(`<div class="stack gap-2 pad pt-4"><label class="field-label" for="m-text">رسالة المحفظة أو البنك</label>
    <div class="field" style="height:120px;padding-top:12px;padding-bottom:12px"><textarea id="m-text" placeholder="لصق الرسالة هنا"></textarea></div>
    <div class="meta">تُقرأ على الهاتف، وتُعبّأ منها الشاشة للمراجعة قبل الحفظ.</div></div>
    <div class="actions pt-5"><button class="btn btn-secondary" data-read>تعبئة من الرسالة</button></div>`, (el) => {
    el.querySelector("#m-text").addEventListener("input", (e) => { text = e.target.value; });
    el.querySelector("[data-read]").addEventListener("click", () => {
      const m = readMessage(text);
      if (!m) return toast("لا مبلغ واضحًا في هذه الرسالة");
      closeSheet();
      fillFrom({ ...m, from: "message" });
    });
  });
}

let parties = null;

async function viewAdd() {
  loadHome().then(() => { if (location.hash === "#/add" && !root.querySelector(".scrim") && !root.contains(document.activeElement)) drawAdd(); });
  if (parties === null) {
    parties = [];
    api.get("/api/debts").then((d) => { parties = d.parties.filter((p) => p.kind === "shop").map((p) => p.name); if (location.hash === "#/add") drawAdd(); }).catch(() => {});
  }
  drawAdd();
}

function drawAdd() {
  const d = draft;
  const out = d.kind === "out";
  const recent = recall("shops", []).slice(0, 4);
  const cats = out ? (d.more ? Object.keys(CAT).filter((k) => k !== "transfer_in") : COMMON) : [];
  const sources = out ? [...SOURCES, ["credit", "على الدفتر"]] : SOURCES;
  const ok = Number(d.amount) > 0 && d.note.trim() && (d.source !== "credit" || d.party.trim());
  const why = !(Number(d.amount) > 0) ? "ناقص المبلغ" : !d.note.trim() ? "ناقص الوصف" : !ok ? "ناقص صاحب الدفتر" : "";
  const dateChips = [[f.today(), "اليوم"], [f.addDays(f.today(), -1), "أمس"]];
  const otherDay = !dateChips.some(([v]) => v === d.on);

  const t = root.querySelector(".toast");
  root.innerHTML = `${banner()}
    <div class="header"><button class="icon-btn" data-act="add-close" aria-label="إغلاق">${ICON.close}</button><div class="title">${out ? "مصروف جديد" : "دخل جديد"}</div><div style="width:44px"></div></div>
    <div class="scroll">
      ${d.incoming ? `<div class="hint pad pt-2">معبّأ من ${{ app: "تطبيق آخر", receipt: "الفاتورة", message: "الرسالة" }[d.incoming]}. راجعه ثم سجّله.${d.foreign ? ` <span class="attn">المبلغ ${d.foreign}، ويُكتب هنا بالشيكل.</span>` : ""}</div>`
        : `<div class="pad pt-2 inline gap-2"><button class="chip small" data-go="#/receipts">تصوير فاتورة</button><button class="chip small" data-act="message">لصق رسالة محفظة</button></div>`}
      <div class="pad pt-2"><div class="seg" role="tablist">
        <div role="tab" data-kind="out"${out ? ' class="on" aria-selected="true"' : ""}>مصروف</div>
        <div role="tab" data-kind="in"${out ? "" : ' class="on" aria-selected="true"'}>دخل</div></div></div>
      <div class="stack gap-2 pad pt-5">
        <label class="field-label" for="a-amount">المبلغ</label>
        <div class="field focus big" style="height:64px"><input id="a-amount" inputmode="decimal" autocomplete="off" value="${f.esc(d.amount)}" placeholder="0"><span class="title muted">₪</span></div>
      </div>
      <div class="stack gap-2 pad pt-5">
        <label class="field-label" for="a-note">${out ? "على ماذا، أو من أين؟" : "من أين؟"}</label>
        <div class="field"><input id="a-note" autocomplete="off" value="${f.esc(d.note)}" placeholder="${out ? "مثلًا: خضار من سوق النصيرات" : "مثلًا: حوالة من أخي"}"></div>
        ${out && recent.length ? `<div class="chips">${recent.map((s) => `<button class="chip small" data-note="${f.esc(s)}">${f.esc(s)}</button>`).join("")}</div>` : ""}
      </div>
      ${out ? `<div class="stack gap-2 pad pt-5">
        <div class="field-label">التصنيف <span class="meta">اختياري</span></div>
        ${chips("cat", [...cats.map((k) => [k, CAT[k]]), ...(d.more ? [] : [["__more", "المزيد…"]])], d.category)}
        ${d.category === "other" ? `<div class="field"><input id="a-label" maxlength="40" autocomplete="off" value="${f.esc(d.label)}" placeholder="اسمه، مثلًا: تصليح جوال"></div>` : ""}
      </div>` : ""}
      <div class="stack gap-2 pad pt-5">
        <div class="field-label">${out ? "الدفع" : "وصل إلى"}</div>
        ${chips("src", sources, d.source)}
        ${d.source === "credit" ? `<div class="field"><input id="a-party" autocomplete="off" value="${f.esc(d.party)}" placeholder="دفتر أي محل؟"></div>
          ${parties?.length ? `<div class="chips">${parties.slice(0, 4).map((p) => `<button class="chip small" data-party="${f.esc(p)}">${f.esc(p)}</button>`).join("")}</div>` : ""}` : ""}
      </div>
      <div class="stack gap-2 pad pt-5">
        <div class="field-label">متى؟</div>
        <div class="inline gap-2">${chips("on", [...dateChips, ["__pick", otherDay ? f.dayLabel(d.on) : "يوم آخر"]], otherDay ? "__pick" : d.on)}
          <input type="date" id="a-date" max="${f.today()}" value="${d.on}" style="position:absolute;opacity:0;pointer-events:none;width:1px" tabindex="-1"></div>
      </div>
      ${!d.open ? `<div class="pad pt-4"><button class="btn-quiet" data-act="add-more">${out && !alone() ? "لمن؟ وتفاصيل" : "تفاصيل"}</button></div>` : `
      ${out && !alone() ? `<div class="stack gap-2 pad pt-5"><div class="field-label">لمن؟</div>${chips("whom", whomOptions(d.whom), d.whom)}</div>` : ""}
      <div class="stack gap-2 pad pt-5"><label class="field-label" for="a-details">تفاصيل <span class="meta">اختياري</span></label>
        <div class="field"><input id="a-details" maxlength="200" autocomplete="off" value="${f.esc(d.details)}" placeholder="مثلًا: للجامعة"></div></div>`}
    </div>
    <div class="actions"><button class="btn btn-primary${ok ? "" : " disabled"}" data-act="add-save">${ok ? `تسجيل ${f.exact(d.amount)}` : why}</button></div>`;
  placeToast(t);

  const amountEl = root.querySelector("#a-amount");
  const btn = root.querySelector('[data-act="add-save"]');
  const refresh = () => {
    const good = Number(d.amount) > 0 && d.note.trim() && (d.source !== "credit" || d.party.trim());
    btn.classList.toggle("disabled", !good);
    btn.textContent = good ? `تسجيل ${f.exact(d.amount)}` : !(Number(d.amount) > 0) ? "ناقص المبلغ" : !d.note.trim() ? "ناقص الوصف" : "ناقص صاحب الدفتر";
  };
  amountEl.addEventListener("input", (e) => { d.amount = typed(e.target.value); refresh(); });
  root.querySelector("#a-note").addEventListener("input", (e) => { d.note = e.target.value; refresh(); });
  root.querySelector("#a-party")?.addEventListener("input", (e) => { d.party = e.target.value; refresh(); });
  wireChips(root, "cat", (v) => { if (v === "__more") d.more = true; else d.category = d.category === v ? "" : v; drawAdd(); });
  wireChips(root, "src", (v) => { d.source = v; drawAdd(); });
  wireChips(root, "whom", (v) => { if (v === "__new") return personSheet(null, (name) => { d.whom = name; drawAdd(); }); d.whom = v; });
  root.querySelector("#a-details")?.addEventListener("input", (e) => { d.details = e.target.value; });
  root.querySelector("#a-label")?.addEventListener("input", (e) => { d.label = e.target.value; });
  wireChips(root, "on", (v) => {
    if (v === "__pick") { const el = root.querySelector("#a-date"); el.showPicker ? el.showPicker() : el.click(); }
    else d.on = v;
  });
  root.querySelector("#a-date").addEventListener("change", (e) => { if (e.target.value) { d.on = e.target.value; drawAdd(); } });
  if (!d.amount) amountEl.focus();
}

async function saveAdd(btn) {
  const d = draft;
  if (btn.classList.contains("disabled")) {
    (root.querySelector(!(Number(d.amount) > 0) ? "#a-amount" : !d.note.trim() ? "#a-note" : "#a-party"))?.focus();
    return;
  }
  const out = d.kind === "out";
  const v = Number(d.amount);
  const key = api.newKey();
  const body = {
    key, booked_on: d.on, amount: out ? -v : v, note: d.note.trim(), source: d.source,
    category: out ? (d.category || null) : "transfer_in", details: d.details.trim(),
    ...(out && !alone() ? whomBody(d.whom) : {}),
    ...(out && d.category === "other" && d.label.trim() ? { category_label: d.label.trim() } : {}),
  };
  if (d.source === "credit") body.party_name = d.party.trim();
  btn.classList.add("disabled");
  try {
    const res = await api.send("POST", "/api/transactions", body);
    remember("source", d.source === "credit" ? "cash" : d.source);
    // A handed-over expense is named after one trip's items, not a place to reuse.
    if (out && d.incoming !== "app") remember("shops", [d.note.trim(), ...recall("shops", []).filter((s) => s !== d.note.trim())].slice(0, 6));
    const what = `${f.exact(v)} «${d.note.trim()}»`;
    markRecorded(d.receipt);
    resetDraft();
    month = f.monthKey(body.booked_on);
    onlyReview = false;
    location.hash = "#/expenses";
    if (res.queued) {
      toast(`سُجّل ${what}، ويُرسل عند الاتصال`, () => { api.unqueue(key); render(); });
    } else {
      const id = res.transaction.id;
      const note = res.needs_review ? "، ويحتاج تصنيفًا" : "";
      toast(`سُجّل ${what}${note}`, async () => { await api.send("DELETE", `/api/transactions/${id}`); render(); });
    }
  } catch (err) {
    btn.classList.remove("disabled");
    toast(err.message);
  }
}

// ------------------------------------------------------------------ import --
// A statement from the bank (PDF or Excel), or any CSV. Wallets mostly give
// one screenshot or message per payment; those are read from «مصروف جديد».

const IMPORT_FROM = [["bop", "بنك فلسطين"], ["jawwalpay", "جوال باي"], ["palpay", "بال باي"]];
const imp = { source: recall("import-source", "bop"), file: null, busy: false, result: null, error: "" };

function importError(err) {
  const d = err.message || "";
  if (err.status === 0) return "تعذّر الوصول. حاول مرة أخرى بعد قليل.";
  if (err.status === 413) return "الملف أكبر من 5 ميغابايت. صدّر فترة أقصر، شهرًا مثلًا.";
  if (d.includes("picture")) return "هذه صورة. الفاتورة ولقطة الدفعة الواحدة تُقرآن من «تصوير فاتورة»؛ وهنا ملف PDF أو Excel.";
  if (d.includes("password")) return "ملف الـPDF مقفل بكلمة سر. صدّر الكشف بصيغة Excel، أو احفظ الـPDF دون كلمة سر.";
  if (d.includes("scan")) return "هذا الـPDF صورة ممسوحة لا نص فيها. صدّر الكشف بصيغة Excel إن أمكن.";
  return "لم تُقرأ أي حركات من هذا الملف. هل هو كشف حساب؟ صيغة Excel تُقرأ بأدق ما يمكن.";
}

function viewImport() {
  const t = root.querySelector(".toast");
  const r = imp.result;
  const close = `<div class="header"><button class="icon-btn" data-act="imp-close" aria-label="إغلاق">${ICON.close}</button><div class="title">استيراد كشف حساب</div><div style="width:44px"></div></div>`;

  if (r) {
    const lines = [
      r.auto_categorised ? `${f.count(r.auto_categorised, "حركة واحدة", "حركتان", "حركات", "حركة")} صُنّفت تلقائيًا` : "",
      r.needs_review ? `<span class="attn">${f.count(r.needs_review, "حركة واحدة تحتاج", "حركتان تحتاجان", "حركات تحتاج", "حركة تحتاج")} تصنيفًا</span>` : "",
      r.duplicates_skipped ? `${f.count(r.duplicates_skipped, "حركة واحدة كانت", "حركتان كانتا", "حركات كانت", "حركة كانت")} مسجّلة من قبل، فلم تُكرَّر` : "",
      r.transfers_linked ? `${f.count(r.transfers_linked, "تحويل واحد", "تحويلان", "تحويلات", "تحويلًا")} بين حساباتك، لا يُحسب مصروفًا` : "",
    ].filter(Boolean);
    const span = r.first_on ? (r.first_on === r.last_on ? f.dayLabel(r.first_on) : `من ${f.dayLabel(r.first_on)} إلى ${f.dayLabel(r.last_on)}`) : "";
    root.innerHTML = `${banner()}${close}
      <div class="scroll"><div class="pad stack gap-2 pt-6">
        <div class="body muted">${r.imported ? "أُضيف إلى المصاريف" : "لا جديد في هذا الكشف"}</div>
        <div class="amount num" style="font-size:48px;line-height:56px">${r.imported ? f.count(r.imported, "حركة واحدة", "حركتان", "حركات", "حركة") : "0"}</div>
        ${span ? `<div class="meta">${span}</div>` : ""}
        <div class="stack gap-2 pt-4">${lines.map((l) => `<div class="body">${l}</div>`).join("")}</div>
      </div></div>
      <div class="actions">
        ${r.needs_review ? '<button class="btn btn-primary" data-act="imp-review">تصنيف ما يحتاج</button>' : '<button class="btn btn-primary" data-act="imp-done">عرض المصاريف</button>'}
        <button class="btn-quiet" data-act="imp-again">استيراد كشف آخر</button>
      </div>`;
    placeToast(t);
    return;
  }

  const wallet = imp.source !== "bop";
  const file = imp.file;
  const size = file ? (file.size > 1048576 ? `${(file.size / 1048576).toFixed(1)} ميغابايت` : `${Math.max(1, Math.round(file.size / 1024))} كيلوبايت`) : "";
  const label = imp.busy ? "جارٍ قراءة الكشف…" : file ? "استيراد الكشف" : "اختيار ملف أولًا";
  root.innerHTML = `${banner()}${close}
    <div class="scroll">
      <div class="stack gap-2 pad pt-4">
        <div class="field-label">من أين الكشف؟</div>
        ${chips("imp-src", IMPORT_FROM, imp.source)}
        ${wallet ? '<div class="meta">إن أعطت المحفظة ملف PDF أو Excel فمكانه هنا. أما رسالة الدفع أو لقطتها فمن «مصروف جديد».</div>' : ""}
      </div>
      <div class="stack gap-2 pad pt-5">
        <div class="field-label">الملف</div>
        <button class="card outline" data-act="imp-pick" style="width:100%;text-align:start">
          <div class="label">${file ? f.esc(file.name) : "اختيار ملف الكشف"}</div>
          <div class="meta">${file ? size : "PDF أو Excel أو CSV، حتى 5 ميغابايت"}</div>
        </button>
        <input type="file" id="imp-file" accept=".pdf,.xlsx,.xls,.csv,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" style="display:none">
        ${imp.error ? `<div class="body attn" role="alert">${f.esc(imp.error)}</div>` : ""}
        <div class="meta pt-2">لا يُحفظ الملف نفسه، بل الحركات التي فيه. والحركات المسجّلة من قبل لا تتكرّر، فاستيراد الكشف نفسه مرتين آمن.</div>
      </div>
    </div>
    <div class="actions"><button class="btn btn-primary${file && !imp.busy ? "" : " disabled"}" data-act="imp-go">${label}</button></div>`;
  placeToast(t);

  wireChips(root, "imp-src", (v) => { imp.source = v; imp.error = ""; remember("import-source", v); viewImport(); });
  root.querySelector("#imp-file").addEventListener("change", (e) => {
    imp.file = e.target.files[0] || null;
    imp.error = imp.file && imp.file.size > 5 * 1048576 ? "الملف أكبر من 5 ميغابايت. صدّر فترة أقصر، شهرًا مثلًا." : "";
    viewImport();
  });
}

async function runImport() {
  if (!imp.file || imp.busy) return root.querySelector("#imp-file")?.click();
  imp.busy = true; imp.error = ""; viewImport();
  try {
    imp.result = await api.upload(`/api/import?source=${imp.source}`, imp.file);
    imp.file = null;
  } catch (err) {
    imp.error = importError(err);
  }
  imp.busy = false;
  viewImport();
}

function leaveImport(review) {
  const r = imp.result;
  Object.assign(imp, { file: null, result: null, error: "", busy: false });
  if (r?.last_on) month = f.monthKey(r.last_on);
  onlyReview = !!review;
  location.hash = "#/expenses";
}

// ----------------------------------------------------------------- router --

let startChecked = false;

startApp({
  home: "#/home",
  routes: { "#/home": viewHome, "#/expenses": viewExpenses, "#/add": viewAdd, "#/import": viewImport,
    "#/budgets": viewBudgets, "#/debts": viewDebts, "#/questions": viewQuestions, "#/receipts": viewReceipts, "#/settings": viewSettings },
  fallback: (route) => {
    if (route.startsWith("#/add?")) return () => takeIncoming(route.slice(6));
    const one = route.match(/^#\/(debts|receipts)\/(\d+)$/);
    if (one) return () => (one[1] === "debts" ? viewParty : viewReceipt)(one[2]);
    return route === "#/soon/debts" ? viewDebts : null; // an address from an older version
  },
  tabFor: (route) => (route === "#/expenses" ? "expenses" : route.startsWith("#/debts") ? "debts" : "home"),
  // Setup (who eats at home, the parcel, the week's meals) lives in «مطبخي».
  // A household that has not done it is sent there first, once.
  // An expense arriving from another app is not sent there: it would be lost.
  async before(route) {
    if (startChecked || route.startsWith("#/add?")) return false;
    startChecked = true;
    if (await needsStart()) {
      location.replace("/app/kitchen/#/start/welcome");
      return true;
    }
    return false;
  },
  acts: {
    ...budgetActs, ...debtActs, ...dashboardActs, ...settingsActs, ...receiptActs,
    scope: (a) => { scope = a.dataset.scope; render(); },
    message: () => messageSheet(),
    "add-more": () => { draft.open = true; drawAdd(); },
    month: (a) => { month = f.shiftMonth(month, Number(a.dataset.d)); if (month > f.monthKey()) month = f.monthKey(); onlyReview = false; render(); },
    "only-review": () => { onlyReview = !onlyReview; render(); },
    txn: (a) => { const t = txns.find((x) => x.id === Number(a.dataset.txn)); if (t) txnSheet(t); },
    "add-close": () => { if (draft.incoming) resetDraft(); history.length > 1 ? history.back() : (location.hash = "#/expenses"); },
    "add-save": (a) => saveAdd(a),
    "imp-pick": () => root.querySelector("#imp-file")?.click(),
    "imp-go": () => runImport(),
    "imp-close": () => { if (!imp.busy) leaveImport(false); },
    "imp-done": () => leaveImport(false),
    "imp-review": () => leaveImport(true),
    "imp-again": () => { Object.assign(imp, { file: null, result: null, error: "" }); viewImport(); },
  },
});

// New expense: the out/in switch, a recent place, a shop's tab.
root.addEventListener("click", (e) => {
  if (location.hash !== "#/add") return;
  const k = e.target.closest("[data-kind]");
  if (k) {
    draft.kind = k.dataset.kind;
    if (draft.kind === "in" && draft.source === "credit") draft.source = "cash";
    return drawAdd();
  }
  const n = e.target.closest("[data-note]");
  if (n) { draft.note = n.dataset.note; return drawAdd(); }
  const p = e.target.closest("[data-party]");
  if (p) { draft.party = p.dataset.party; return drawAdd(); }
});
