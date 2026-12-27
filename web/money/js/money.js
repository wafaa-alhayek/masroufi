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

setTabs([
  ["home", "#/home", "الرئيسية", '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'],
  ["expenses", "#/expenses", "المصاريف", '<path d="M5 6h14M5 12h14M5 18h9"/>'],
  ["add", "#/add", "مصروف جديد"],
  ["debts", "#/soon/debts", "الدفتر", '<path d="M6 3.5h10a2 2 0 0 1 2 2v15l-3-2-3 2-3-2-3 2v-15a2 2 0 0 1 2-2zM9 8.5h6M9 12.5h6"/>'],
  // Not a tab of this app: it opens «مطبخي».
  ["kitchen", "/app/kitchen/#/kitchen/today", "مطبخي", '<path d="M4 11h16v2a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7zM9 4v4M12 3v5M15 4v4"/>'],
]);

// ------------------------------------------------------------------- home --

async function viewHome() {
  loading("home");
  const [h, m] = await Promise.all([
    api.get(`/api/home?week_start=${f.weekStart()}`),
    api.get(`/api/summary?month=${f.monthKey()}`),
  ]);
  const s = h.spend;
  const runway = h.runway[0];
  const atRisk = h.at_risk;

  const estimate = s.estimate != null
    ? `والمتوقّع لبقية قائمة الأسبوع ${f.money(s.estimate)}${s.estimate_missing ? `، دون ${s.estimate_missing} أصناف لا سعر لها` : ""}`
    : "لا توجد قائمة تسوّق لهذا الأسبوع بعد";

  page(`
    <div class="pad stack gap-1 pt-4">
      <div class="body muted">مصروف البقالة هذا الأسبوع</div>
      <div class="inline gap-2" style="align-items:baseline"><div class="amount num" style="font-size:64px;line-height:72px">${Math.round(s.spent)}</div><div class="display muted" style="font-size:32px">₪</div></div>
      <div class="meta">${estimate}</div>
    </div>
    <div class="pad pt-6"><div class="tiles">
      <button class="tile" data-go="/app/kitchen/#/kitchen/pantry" style="text-align:start">
        <div class="meta">المؤونة تكفي</div>
        <div class="heading num">${runway ? f.daysWord(runway.weeks_left * 7) : "—"}</div>
        <div class="meta">${runway ? `ينفد ${f.esc(runway.name_ar)} أولًا` : "تحتاج خطة أسبوع لحسابها"}</div>
      </button>
      <button class="tile" data-go="/app/kitchen/#/kitchen/pantry" style="text-align:start">
        <div class="meta">يُستعمل قريبًا</div>
        <div class="heading num${atRisk.length ? " attn" : ""}">${atRisk.length ? `${atRisk.length} أصناف` : "لا شيء"}</div>
        <div class="meta">${atRisk.slice(0, 3).map((a) => f.esc(a.name_ar)).join("، ") || "كل ما في المؤونة بخير"}</div>
      </button>
    </div></div>
    <div class="pad pt-2">
      <button class="card" data-go="#/expenses" style="width:100%;text-align:start">
        <div class="inline between"><div class="stack"><div class="meta">صُرف هذا الشهر</div><div class="heading num">${f.exact(m.total_out)}</div>
        <div class="meta">${m.needs_review ? `<span class="attn">${m.needs_review} ${m.needs_review === 1 ? "مصروف يحتاج" : "مصاريف تحتاج"} تصنيفًا</span>` : "كل المصاريف مصنّفة"}</div></div>${ICON.back.replace("M9 6l6 6-6 6", "M15 6l-6 6 6 6").replace("<svg", '<svg class="ic lg"')}</div>
      </button>
    </div>
    <div class="pad pt-2">
      <button class="card outline" data-go="/app/kitchen/#/kitchen/today" style="width:100%;text-align:start">
        <div class="inline between"><div class="stack"><div class="label" style="font-size:16px">قائمة اليوم</div><div class="meta">ما يُشترى اليوم، وكم يكلّف تقريبًا</div></div>${ICON.back.replace("M9 6l6 6-6 6", "M15 6l-6 6 6 6").replace("<svg", '<svg class="ic lg"')}</div>
      </button>
    </div>`, "home");
}

// ---------------------------------------------------------------- kitchen --
// --------------------------------------------------------------- expenses --

// The backend's categories, in the words a household uses.
const CAT = {
  groceries: "طعام وبقالة", water: "مياه", cooking_gas: "غاز الطبخ", power_fuel: "كهرباء ووقود",
  transport: "مواصلات", housing: "سكن", health: "صحة ودواء", communication: "اتصالات وإنترنت",
  education: "تعليم", clothing: "ملابس", debt_repayment: "سداد دين", transfer_in: "دخل وحوالات",
  transfer_out: "حوالة لشخص", charity: "صدقة وزكاة", cash_withdrawal: "سحب نقدي",
  fees: "رسوم وعمولات", other: "أخرى",
};
// Shown first when recording: what a Gaza household pays for most days.
const COMMON = ["groceries", "water", "cooking_gas", "power_fuel", "transport", "health", "communication"];
const SOURCES = [["cash", "نقدًا"], ["jawwalpay", "جوال باي"], ["palpay", "بال باي"], ["bop", "بنك فلسطين"]];
const catName = (t) => (t.category === "other" && t.category_label) ? t.category_label : (CAT[t.category] || "");

let month = f.monthKey();
let txns = [];
let onlyReview = false;

// What was recorded offline and not sent yet, shown in the list as waiting.
function waiting() {
  return api.queued()
    .filter((q) => q.method === "POST" && q.path === "/api/transactions" && q.body?.booked_on?.startsWith(month))
    .map((q) => ({ ...q.body, waiting: true }));
}

async function viewExpenses() {
  loading("expenses");
  const [list, sum] = await Promise.all([
    api.get(`/api/transactions?month=${month}&limit=1000`),
    api.get(`/api/summary?month=${month}`),
  ]);
  txns = list;
  const thisMonth = month === f.monthKey();
  const rows = [...waiting(), ...list].filter((t) => !onlyReview || t.needs_review);

  const cats = Object.entries(sum.by_category).slice(0, 4);
  const top = cats.length ? cats[0][1] : 0;
  const breakdown = cats.length ? `<div class="pad pt-5 stack gap-3">${cats.map(([k, v]) => `
      <div class="stack gap-1"><div class="inline between"><div class="body">${f.esc(CAT[k] || k)}</div><div class="label num">${f.exact(v)}</div></div>
      <div class="meter"><i style="width:${Math.max(4, Math.round((v / top) * 100))}%"></i></div></div>`).join("")}</div>` : "";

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
          t.for_whom ? `لـ${f.esc(t.for_whom)}` : "",
          t.excluded ? "لا يُحسب" : "",
        ].filter(Boolean).join(" · ");
    const amount = `<div class="row-end wide num${t.amount > 0 ? " pos" : ""}${t.excluded ? " struck" : ""}">${t.amount > 0 ? "+" : ""}${f.exact(t.amount)}</div>`;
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
    ${review}${onlyReview ? "" : breakdown}${listHtml}`, "expenses");
}

// One expense: put it in the right category, fix it, or take it out.
function txnSheet(t) {
  let amount = String(Math.abs(t.amount));
  let note = t.note;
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
    el.querySelector("#t-amount").addEventListener("input", (e) => { amount = e.target.value.replace(/[^\d.]/g, ""); });
    el.querySelector("#t-note").addEventListener("input", (e) => { note = e.target.value; });
    el.querySelector('[data-act="t-save"]').addEventListener("click", async () => {
      const v = Number(amount);
      if (!(v > 0) || !note.trim()) return toast("المبلغ والوصف مطلوبان");
      try {
        await api.send("PATCH", `/api/transactions/${t.id}`, { amount: t.amount < 0 ? -v : v, note: note.trim() });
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
      toast(`حُذف «${t.note}»`, async () => {
        await api.send("POST", "/api/transactions", {
          key: api.newKey(), booked_on: t.booked_on, amount: t.amount, note: t.note,
          category: t.category || null, category_label: t.category_label || "", for_whom: t.for_whom || "",
          details: t.details || "",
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
    source: recall("source", "cash"), party: "", on: f.today(), incoming: false,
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
  draft.incoming = true;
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
let parties = null;

async function viewAdd() {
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
      ${d.incoming ? '<div class="hint pad pt-2">معبّأ من تطبيق آخر. راجعه ثم سجّله.</div>' : ""}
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
  amountEl.addEventListener("input", (e) => { d.amount = e.target.value.replace(/[^\d.]/g, ""); refresh(); });
  root.querySelector("#a-note").addEventListener("input", (e) => { d.note = e.target.value; refresh(); });
  root.querySelector("#a-party")?.addEventListener("input", (e) => { d.party = e.target.value; refresh(); });
  wireChips(root, "cat", (v) => { if (v === "__more") d.more = true; else d.category = d.category === v ? "" : v; drawAdd(); });
  wireChips(root, "src", (v) => { d.source = v; drawAdd(); });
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
    category: out ? (d.category || null) : "transfer_in",
  };
  if (d.source === "credit") body.party_name = d.party.trim();
  btn.classList.add("disabled");
  try {
    const res = await api.send("POST", "/api/transactions", body);
    remember("source", d.source === "credit" ? "cash" : d.source);
    // A handed-over expense is named after one trip's items, not a place to reuse.
    if (out && !d.incoming) remember("shops", [d.note.trim(), ...recall("shops", []).filter((s) => s !== d.note.trim())].slice(0, 6));
    const what = `${f.exact(v)} «${d.note.trim()}»`;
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
// A statement from the bank (PDF or Excel), or any CSV. Wallets give
// screenshots instead; reading those comes with the on-phone OCR.

const IMPORT_FROM = [["bop", "بنك فلسطين"], ["jawwalpay", "جوال باي"], ["palpay", "بال باي"]];
const imp = { source: recall("import-source", "bop"), file: null, busy: false, result: null, error: "" };

function importError(err) {
  const d = err.message || "";
  if (err.status === 0) return "تعذّر الوصول. حاول مرة أخرى بعد قليل.";
  if (err.status === 413) return "الملف أكبر من 5 ميغابايت. صدّر فترة أقصر، شهرًا مثلًا.";
  if (d.includes("picture")) return "هذه صورة، وقراءة لقطات الشاشة لم تُضَف بعد. اختر ملف PDF أو Excel.";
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
        ${wallet ? '<div class="meta">تعطي المحفظة لقطات شاشة في الغالب، وقراءتها تأتي قريبًا. إن كان لديك منها ملف PDF أو Excel فاختره هنا.</div>' : ""}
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

// ------------------------------------------------------------------- soon --

function viewSoon(name) {
  const T = { expenses: "المصاريف", debts: "الدفتر", add: "مصروف جديد" };
  page(`<div class="empty" style="padding-top:80px">
      <div class="title">${T[name] || "قريبًا"}</div>
      <div class="meta">هذه الشاشة مصمّمة ولم تُربط بعد. المطبخ والمؤونة يعملان الآن في مطبخي.</div>
      <button class="btn-quiet" data-go="/app/kitchen/#/kitchen/today">فتح مطبخي</button>
    </div>`, name === "add" ? "" : name);
}

// ----------------------------------------------------------------- router --

let startChecked = false;

startApp({
  home: "#/home",
  routes: { "#/home": viewHome, "#/expenses": viewExpenses, "#/add": viewAdd, "#/import": viewImport },
  fallback: (route) => {
    if (route.startsWith("#/add?")) return () => takeIncoming(route.slice(6));
    return route.startsWith("#/soon/") ? () => viewSoon(route.slice(7)) : null;
  },
  tabFor: (route) => (route === "#/expenses" ? "expenses" : route.startsWith("#/soon/") ? route.slice(7) : "home"),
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
