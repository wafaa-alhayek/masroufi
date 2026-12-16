// Masroufi web app: Home, Kitchen (today, week, plan, cupboard) and the aid
// parcel, on the real API. Hash routes, no framework, no build step.

import * as api from "./api.js";
import * as f from "./fmt.js";

const root = document.getElementById("app");
const ws = () => f.weekStart();
let dishes = null; // cached dish library
let route = "";

// ---------------------------------------------------------------- helpers --

const ICON = {
  back: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  tick: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>',
  warn: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 8v5M12 16.5v.5"/><circle cx="12" cy="12" r="9"/></svg>',
  offline: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 4-2.4M19 13a10 10 0 0 0-2.3-1.6M2 8.8a15 15 0 0 1 4.3-2.6M22 8.8A15 15 0 0 0 11 5"/></svg>',
};

const TABS = [
  ["home", "#/home", "الرئيسية", '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'],
  ["expenses", "#/soon/expenses", "المصاريف", '<path d="M5 6h14M5 12h14M5 18h9"/>'],
  ["add"],
  ["kitchen", "#/kitchen/today", "المطبخ", '<path d="M4 11h16v2a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7zM9 4v4M12 3v5M15 4v4"/>'],
  ["debts", "#/soon/debts", "الدفتر", '<path d="M6 3.5h10a2 2 0 0 1 2 2v15l-3-2-3 2-3-2-3 2v-15a2 2 0 0 1 2-2zM9 8.5h6M9 12.5h6"/>'],
];

function tabbar(active) {
  return `<nav class="tabbar">${TABS.map((t) =>
    t[0] === "add"
      ? `<button class="tab-add" data-go="#/soon/add" aria-label="مصروف جديد"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>`
      : `<button class="tab${t[0] === active ? " on" : ""}" data-go="${t[1]}"><svg viewBox="0 0 24 24">${t[3]}</svg>${t[2]}</button>`
  ).join("")}</nav>`;
}

function banner() {
  const n = api.queued().length;
  if (navigator.onLine && !n) return "";
  const text = navigator.onLine ? "يُرسل ما سُجّل بدون اتصال…" : "بدون اتصال. كل ما يُسجَّل محفوظ ويُرسل لاحقًا.";
  return `<div class="banner">${ICON.offline}<div class="grow">${text}</div>${n ? `<div class="strong num">${n} بالانتظار</div>` : ""}</div>`;
}

// Redraws the screen. A toast survives the redraw: it usually reports the
// action that caused it.
function page(body, tab, after = "") {
  const t = root.querySelector(".toast");
  root.innerHTML = `${banner()}<div class="scroll">${body}</div>${after}${tab ? tabbar(tab) : ""}`;
  placeToast(t);
}

function loading(tab) {
  page('<div class="loading">جارٍ التحميل…</div>', tab);
}

function failed(err, tab) {
  page(`<div class="empty">${ICON.warn}<div class="title">تعذّر التحميل</div>
    <div class="meta">${navigator.onLine ? f.esc(err.message) : "لا يوجد اتصال، ولم تُحفظ نسخة من هذه الشاشة بعد."}</div>
    <button class="btn-quiet" data-act="reload">إعادة المحاولة</button></div>`, tab);
}

// A toast sits just above whatever is at the bottom: the tab bar, or a
// screen's own buttons, so it never covers the button that was just tapped.
function placeToast(el) {
  if (!el) return;
  if (!el.isConnected) root.appendChild(el);
  const bars = [...root.querySelectorAll(".scroll ~ .actions, .tabbar")];
  if (!bars.length) { el.style.bottom = ""; return; }
  const top = Math.min(...bars.map((b) => b.getBoundingClientRect().top));
  el.style.bottom = `${root.getBoundingClientRect().bottom - top + 12}px`;
}

let toastTimer;
function toast(text) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.innerHTML = `<span>${f.esc(text)}</span>`;
  placeToast(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

// A bottom sheet. `mount` wires its controls; tapping the scrim closes it.
function sheet(html, mount) {
  closeSheet();
  const scrim = document.createElement("div");
  scrim.className = "scrim";
  scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="stack" style="padding:10px 20px 0"><div class="grabber"></div></div>${html}</div>`;
  scrim.addEventListener("click", (e) => { if (e.target === scrim) closeSheet(); });
  root.appendChild(scrim);
  mount?.(scrim.querySelector(".sheet"));
}

function closeSheet() {
  root.querySelector(".scrim")?.remove();
}

function chips(name, options, selected) {
  return `<div class="chips" data-chips="${name}">${options.map(([value, label]) =>
    `<button class="chip${value === selected ? " on" : ""}" data-value="${f.esc(value)}">${f.esc(label)}</button>`).join("")}</div>`;
}

function wireChips(el, name, onChange) {
  el.querySelector(`[data-chips="${name}"]`)?.addEventListener("click", (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    el.querySelectorAll(`[data-chips="${name}"] .chip`).forEach((x) => x.classList.toggle("on", x === c));
    onChange(c.dataset.value);
  });
}

async function loadDishes() {
  if (!dishes) dishes = await api.get("/api/kitchen/dishes");
  return dishes;
}

function dishAr(nameEn) {
  return dishes?.find((d) => d.name_en === nameEn)?.name_ar || nameEn;
}

// Lines settled offline, shown as done until the server agrees.
const LOCAL = "masroufi.settled";
const settledLocally = () => JSON.parse(localStorage.getItem(LOCAL) || "{}");
function settleLocally(lineId, state) {
  const all = settledLocally();
  all[lineId] = state;
  localStorage.setItem(LOCAL, JSON.stringify(all));
}

const remember = (k, v) => localStorage.setItem("masroufi." + k, JSON.stringify(v));
const recall = (k, d) => JSON.parse(localStorage.getItem("masroufi." + k) || JSON.stringify(d));

// ------------------------------------------------------------------- home --

async function viewHome() {
  loading("home");
  const h = await api.get("/api/home");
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
      <button class="tile" data-go="#/kitchen/pantry" style="text-align:start">
        <div class="meta">المؤونة تكفي</div>
        <div class="heading num">${runway ? f.daysWord(runway.weeks_left * 7) : "—"}</div>
        <div class="meta">${runway ? `ينفد ${f.esc(runway.name_ar)} أولًا` : "تحتاج خطة أسبوع لحسابها"}</div>
      </button>
      <button class="tile" data-go="#/kitchen/pantry" style="text-align:start">
        <div class="meta">يُستعمل قريبًا</div>
        <div class="heading num${atRisk.length ? " attn" : ""}">${atRisk.length ? `${atRisk.length} أصناف` : "لا شيء"}</div>
        <div class="meta">${atRisk.slice(0, 3).map((a) => f.esc(a.name_ar)).join("، ") || "كل ما في المؤونة بخير"}</div>
      </button>
    </div></div>
    <div class="pad pt-2">
      <button class="card outline" data-go="#/kitchen/today" style="width:100%;text-align:start">
        <div class="inline between"><div class="stack"><div class="label" style="font-size:16px">قائمة اليوم</div><div class="meta">ما يُشترى اليوم، وكم يكلّف تقريبًا</div></div>${ICON.back.replace("M9 6l6 6-6 6", "M15 6l-6 6 6 6").replace("<svg", '<svg class="ic lg"')}</div>
      </button>
    </div>`, "home");
}

// ---------------------------------------------------------------- kitchen --

function kitchenTop(active, extra = "") {
  const seg = [["today", "اليوم"], ["week", "الأسبوع"], ["plan", "الخطة"], ["pantry", "المؤونة"]];
  return `<div class="pad stack gap-4">
    <div class="inline between"><div class="heading">المطبخ</div>${extra}</div>
    <div class="seg" role="tablist">${seg.map(([k, l]) => `<div role="tab" data-go="#/kitchen/${k}"${k === active ? ' class="on" aria-selected="true"' : ""}>${l}</div>`).join("")}</div>
  </div>`;
}

async function loadList() {
  const w = ws();
  const [list, cost, stock] = await Promise.all([
    api.get(`/api/kitchen/shopping-list?week_start=${w}&include_settled=true`),
    api.get(`/api/prices/shopping-list/cost?week_start=${w}`).catch(() => null),
    api.get("/api/pantry/stock").catch(() => null),
    loadDishes().catch(() => null),
  ]);
  const costs = new Map((cost?.lines || []).map((c) => [`${c.item_id}|${c.buy_on || ""}`, c]));
  const onHand = new Map();
  for (const s of stock?.items || []) if (s.condition !== "spoiled") onHand.set(s.item_id, (onHand.get(s.item_id) || 0) + s.quantity);
  const local = settledLocally();
  for (const l of [...Object.values(list.daily).flat(), ...list.weekly]) {
    if (l.state !== "pending") delete local[l.id];
    else if (local[l.id]) l.state = local[l.id];
  }
  localStorage.setItem(LOCAL, JSON.stringify(local));
  return { list, costs, onHand };
}

function lineCost(line, costs) {
  return costs.get(`${line.item_id}|${line.buy_on || ""}`);
}

function rangeOf(lines, costs) {
  let low = 0, high = 0, unpriced = 0;
  const stale = [];
  for (const l of lines) {
    if (l.state !== "pending") continue;
    const c = lineCost(l, costs);
    if (!c || c.cost == null || !c.estimate) { unpriced++; continue; }
    const e = c.estimate;
    low += c.cost * (e.low / e.price);
    high += c.cost * (e.high / e.price);
    if (e.stale) stale.push(l.item_name_ar);
  }
  return { low, high, unpriced, stale };
}

function lineRow(l, costs, onHand) {
  const c = lineCost(l, costs);
  const done = l.state !== "pending";
  const DONE = { purchased: "اشتُري", from_stock: "من المؤونة", unavailable: "غير متوفر", skipped: "تُخطّي" };
  let meta, end;
  if (done) {
    meta = DONE[l.state] || "";
    end = `<div class="row-end muted num">${c?.cost != null && l.state === "purchased" ? "" : ""}</div>`;
  } else if (onHand.get(l.item_id) >= l.quantity) {
    meta = `<span class="pos">في المؤونة ${f.qty(onHand.get(l.item_id), l.unit)}</span>`;
    end = `<button class="chip small" data-act="from-stock" data-line="${l.id}">من المؤونة</button>`;
  } else {
    const e = c?.estimate;
    meta = !e ? '<span class="attn">لا يوجد سعر بعد</span>'
      : e.stale ? `<span class="attn">تقريبًا، آخر سعر قبل ${f.daysWord(e.newest_days_old)}</span>`
      : "تقريبًا";
    if (l.for_dishes?.length) meta += ` · لـ${l.for_dishes.map(dishAr).map(f.esc).join("، ")}`;
    end = `<div class="row-end num">${c?.cost != null ? f.money(c.cost) : "—"}</div>`;
  }
  return `<div class="row"${done ? "" : ` data-act="buy" data-line="${l.id}"`}>
    <div class="check${done ? " on" : ""}">${done ? ICON.tick : ""}</div>
    <div class="row-main"><div class="row-title${done ? " struck" : ""}">${f.esc(l.item_name_ar)}، ${f.qty(l.quantity, l.unit)}</div><div class="row-meta">${meta}</div></div>
    ${end}</div>`;
}

let current = { lines: [], costs: new Map() };

async function viewList(which) {
  loading("kitchen");
  const { list, costs, onHand } = await loadList();
  const day = f.today();
  const lines = which === "today" ? list.daily[day] || [] : list.weekly;
  current = { lines: [...Object.values(list.daily).flat(), ...list.weekly], costs };
  const anything = Object.keys(list.daily).length || list.weekly.length;

  if (!anything) {
    page(`${kitchenTop(which)}
      <div class="empty" style="padding-top:48px">${ICON.warn.replace('class="ic"', "")}
        <div class="title">لا توجد قائمة تسوّق لهذا الأسبوع</div>
        <div class="meta">تُبنى القائمة من خطة الأسبوع: الأطباق المخطّطة، ناقص ما في المؤونة.</div>
        <button class="btn btn-primary" style="width:100%;margin-top:16px" data-go="#/kitchen/plan">خطة الأسبوع</button>
      </div>`, "kitchen");
    return;
  }

  const r = rangeOf(lines, costs);
  const done = lines.filter((l) => l.state !== "pending").length;
  const dishesToday = [...new Set(lines.flatMap((l) => l.for_dishes || []))].map(dishAr);
  const heading = which === "today"
    ? (dishesToday.length ? `اليوم: ${dishesToday.map(f.esc).join("، ")}. التكلفة التقريبية` : "التكلفة التقريبية لقائمة اليوم")
    : "مشتريات تدوم، تُشترى مرة في الأسبوع";
  const notes = [];
  if (r.stale.length) notes.push(`${ICON.warn}<div class="meta attn">سعر ${f.esc(r.stale[0])}${r.stale.length > 1 ? ` و${r.stale.length - 1} غيره` : ""} قديم، وقد يكون تغيّر</div>`);
  if (r.unpriced) notes.push(`<div class="meta">دون ${r.unpriced} ${r.unpriced === 1 ? "صنف" : "أصناف"} لا سعر لها بعد.</div>`);

  page(`${kitchenTop(which)}
    ${lines.length ? `
    <div class="pad stack gap-1 pt-6">
      <div class="meta">${heading}</div>
      <div class="display num">${r.high ? f.moneyRange(r.low, r.high) : "—"}</div>
      ${notes.map((n) => `<div class="inline gap-2">${n}</div>`).join("")}
    </div>
    <div class="pad stack pt-6">
      <div class="section-head"><div class="label">${which === "today" ? "المطلوب اليوم" : "للشراء هذا الأسبوع"}</div><div class="meta">تمّ ${done} من ${lines.length}</div></div>
      <div class="list">${lines.map((l) => lineRow(l, costs, onHand)).join("")}</div>
    </div>` : `
    <div class="empty" style="padding-top:48px"><div class="title">${which === "today" ? "لا شيء للشراء اليوم" : "لا شيء في قائمة الأسبوع"}</div>
      <div class="meta">${which === "today" ? "قد تكون مشتريات اليوم في قائمة الأسبوع." : "كل ما يدوم موجود، أو لم تُبنَ القائمة بعد."}</div>
      <button class="btn-quiet" data-go="#/kitchen/${which === "today" ? "week" : "plan"}">${which === "today" ? "قائمة الأسبوع" : "خطة الأسبوع"}</button></div>`}
  `, "kitchen");
}

function buySheet(line) {
  const c = lineCost(line, current.costs);
  let quantity = line.quantity;
  let paid = c?.cost != null ? Math.round(c.cost) : "";
  const shops = recall("shops", []);
  let shop = shops[0] || "";
  let source = recall("source", "cash");
  const unitWord = line.unit === "g" ? "الكيلو" : line.unit === "ml" ? "اللتر" : "الحبة";
  const per = () => {
    const p = Number(paid);
    if (!p || !quantity) return "—";
    const unitQ = line.unit === "g" || line.unit === "ml" ? quantity / 1000 : quantity;
    return f.money(p / unitQ);
  };

  sheet(`
    <div class="inline between pad pt-4"><div class="title">${f.esc(line.item_name_ar)}</div>${c?.estimate ? `<div class="meta">آخر سعر ${f.money(c.estimate.price)} لـ${unitWord}</div>` : ""}</div>
    <div class="stack gap-2 pad pt-5">
      <label class="field-label" for="paid">المبلغ المدفوع</label>
      <div class="field focus big" style="height:64px"><input id="paid" inputmode="decimal" autocomplete="off" value="${paid}" placeholder="0"><span class="title muted">₪</span></div>
    </div>
    <div class="inline between pad pt-5">
      <div class="stack"><div class="field-label">الكمية</div><div class="meta">سعر ${unitWord}: <span class="strong num" data-per>${per()}</span></div></div>
      <div class="stepper"><button class="step" data-step="-1" aria-label="أقل">−</button><div class="value num" data-q>${f.qty(quantity, line.unit)}</div><button class="step" data-step="1" aria-label="أكثر">+</button></div>
    </div>
    <div class="stack gap-2 pad pt-5">
      <div class="field-label">من أين؟</div>
      ${chips("shop", [...shops.slice(0, 3).map((s) => [s, s]), ["__new", "+ مكان آخر"]], shop || "__new")}
      <div class="field" data-newshop style="${shop ? "display:none" : ""}"><input placeholder="اسم المحل، اختياري" data-shopname></div>
    </div>
    <div class="stack gap-2 pad pt-4">
      <div class="field-label">الدفع</div>
      ${chips("source", [["cash", "نقدًا"], ["jawwalpay", "جوال باي"], ["palpay", "بال باي"], ["bop", "بنك فلسطين"]], source)}
    </div>
    <div class="actions pt-5">
      <button class="btn btn-primary" data-act="confirm-buy"></button>
      <button class="btn-quiet" data-act="unavailable">غير متوفر؟</button>
    </div>`, (el) => {
    const btn = el.querySelector('[data-act="confirm-buy"]');
    const refresh = () => {
      el.querySelector("[data-q]").textContent = f.qty(quantity, line.unit);
      el.querySelector("[data-per]").textContent = per();
      const ok = Number(paid) > 0;
      btn.classList.toggle("disabled", !ok);
      btn.textContent = ok ? `تسجيل الشراء ${f.money(paid)}` : "ناقص المبلغ";
    };
    el.querySelector("#paid").addEventListener("input", (e) => { paid = e.target.value.replace(/[^\d.]/g, ""); refresh(); });
    el.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => {
      const s = f.step(line.unit, quantity) * Number(b.dataset.step);
      quantity = Math.max(f.step(line.unit, quantity), quantity + s);
      refresh();
    }));
    wireChips(el, "shop", (v) => { shop = v === "__new" ? "" : v; el.querySelector("[data-newshop]").style.display = shop ? "none" : ""; });
    wireChips(el, "source", (v) => { source = v; });
    el.querySelector('[data-act="unavailable"]').addEventListener("click", () => unavailableSheet(line));
    btn.addEventListener("click", async () => {
      if (!(Number(paid) > 0)) return el.querySelector("#paid").focus();
      const name = shop || el.querySelector("[data-shopname]").value.trim();
      if (name) remember("shops", [name, ...shops.filter((s) => s !== name)].slice(0, 6));
      remember("source", source);
      btn.classList.add("disabled");
      try {
        const out = await api.send("POST", `/api/kitchen/shopping-list/${line.id}/purchase`, {
          key: api.newKey(), paid: Number(paid), source, quantity,
          vendor_note: name || null, purchased_on: f.today(),
        });
        if (out.queued) settleLocally(line.id, "purchased");
        closeSheet();
        toast(out.queued ? `سُجّل شراء ${line.item_name_ar}، ويُرسل عند الاتصال` : `سُجّل شراء ${line.item_name_ar} ${f.money(paid)}`);
        render();
      } catch (err) {
        btn.classList.remove("disabled");
        toast(err.message);
      }
    });
    refresh();
  });
}

async function unavailableSheet(line) {
  let subs = [];
  try { subs = await api.get(`/api/kitchen/shopping-list/${line.id}/substitutes`); } catch {}
  let choice = subs[0]?.id ?? "";
  const label = () => {
    const s = subs.find((x) => x.id === Number(choice));
    return s ? `الاستبدال بـ${s.name_ar}` : "تسجيل أنه غير متوفر";
  };
  sheet(`
    <div class="stack gap-1 pad pt-4"><div class="title">${f.esc(line.item_name_ar)} غير متوفر</div>
      <div class="meta">${subs.length ? "بدائل من النوع نفسه:" : "لا توجد بدائل معروفة لهذا الصنف."}</div></div>
    <div class="pad pt-4"><div class="choices" data-subs>
      ${subs.slice(0, 4).map((s, i) => `<button class="choice${i === 0 ? " on" : ""}" data-value="${s.id}" style="align-items:flex-start;text-align:start">${f.esc(s.name_ar)}</button>`).join("")}
      <button class="choice${subs.length ? "" : " on"}" data-value="" style="align-items:flex-start;text-align:start">بدون بديل<small>تبقى الحاجة، ويُسجَّل أنه لم يكن متوفرًا</small></button>
    </div></div>
    <div class="actions pt-5"><button class="btn btn-primary" data-act="confirm-unavailable">${label()}</button></div>`, (el) => {
    const btn = el.querySelector("[data-act]");
    el.querySelector("[data-subs]").addEventListener("click", (e) => {
      const c = e.target.closest(".choice");
      if (!c) return;
      el.querySelectorAll("[data-subs] .choice").forEach((x) => x.classList.toggle("on", x === c));
      choice = c.dataset.value;
      btn.textContent = label();
    });
    btn.addEventListener("click", async () => {
      try {
        const out = await api.send("POST", `/api/kitchen/shopping-list/${line.id}/unavailable`, {
          key: api.newKey(), substitute_item_id: choice === "" ? null : Number(choice),
        });
        if (out.queued) settleLocally(line.id, "unavailable");
        closeSheet();
        toast(choice === "" ? `سُجّل أن ${line.item_name_ar} غير متوفر` : "أُضيف البديل إلى القائمة");
        render();
      } catch (err) { toast(err.message); }
    });
  });
}

async function fromStock(lineId) {
  const line = current.lines.find((l) => l.id === lineId);
  try {
    const out = await api.send("POST", `/api/kitchen/shopping-list/${lineId}/from-stock`, { key: api.newKey() });
    if (out.queued) settleLocally(lineId, "from_stock");
    toast(`${line?.item_name_ar || "الصنف"} من المؤونة، ولن يُشترى`);
    render();
  } catch (err) { toast(err.message); }
}

// ------------------------------------------------------------------- plan --

const SLOTS = { breakfast: "فطور", lunch: "غداء", dinner: "عشاء" };

async function viewPlan() {
  loading("kitchen");
  const w = ws();
  const [plan, gas] = await Promise.all([
    api.get(`/api/kitchen/plan?week_start=${w}`),
    api.get(`/api/kitchen/plan/gas?week_start=${w}`).catch(() => null),
    loadDishes(),
  ]);
  const byDay = {};
  for (const m of plan) (byDay[m.plan_date] ||= {})[m.slot] = m;
  const day0 = f.today();

  const days = Array.from({ length: 7 }, (_, i) => f.addDays(w, i)).map((d) => {
    const meals = byDay[d] || {};
    const slots = ["breakfast", "lunch", "dinner"].filter((s) => s !== "breakfast" || meals.breakfast);
    return `<div class="day">
      <div class="day-name">${d === day0 ? '<span class="today-tag">اليوم</span>' : ""}<b>${f.dayName(d)}</b><span>${f.dayMonth(d)}</span></div>
      <div class="meals">${slots.map((s) => meals[s]
        ? `<button class="meal" data-act="meal" data-meal="${meals[s].id}" data-date="${d}" data-slot="${s}"><div class="stack" style="text-align:start"><b>${f.esc(dishAr(meals[s].dish_name))}</b><span>${SLOTS[s]}</span></div></button>`
        : `<button class="meal empty-slot" data-act="pick" data-date="${d}" data-slot="${s}">+ ${SLOTS[s]}</button>`).join("")}
        ${meals.breakfast ? "" : `<button class="meal empty-slot" data-act="pick" data-date="${d}" data-slot="breakfast" style="min-height:36px;font-size:13px">+ فطور</button>`}
      </div></div>`;
  }).join("");

  const gasCard = gas && gas.total_kg > 0 ? `<div class="pad pt-4"><div class="card">
      <div class="inline between"><div class="label">غاز الأسبوع</div><div class="meta num">${gas.budget_kg ? `${gas.total_kg.toFixed(1)} من ${gas.budget_kg} كغ` : `${gas.total_kg.toFixed(1)} كغ تقريبًا`}</div></div>
      ${gas.budget_kg ? `<div class="meter"><i${gas.total_kg > gas.budget_kg ? ' class="neg"' : ""} style="width:${Math.min(100, (gas.total_kg / gas.budget_kg) * 100)}%"></i></div>` : ""}
    </div></div>` : "";

  page(`${kitchenTop("plan")}${gasCard}<div class="pad stack pt-2">${days}</div>`, "kitchen",
    plan.length ? `<div class="actions" style="padding-bottom:12px"><button class="btn btn-primary" data-act="build">بناء قائمة التسوّق</button></div>` : "");
}

function dishPicker(date, slot) {
  const list = [...dishes].sort((a, b) => (b.default_slot === slot) - (a.default_slot === slot));
  const rows = (q) => list
    .filter((d) => !q || d.name_ar.includes(q) || d.name_en.toLowerCase().includes(q.toLowerCase()))
    .map((d) => `<button class="row" data-dish="${d.id}" style="width:100%"><div class="row-main" style="text-align:start"><div class="row-title">${f.esc(d.name_ar)}</div><div class="row-meta">${SLOTS[d.default_slot] || ""}</div></div></button>`)
    .join("") || '<div class="meta pt-4">لا يوجد طبق بهذا الاسم.</div>';
  sheet(`
    <div class="stack pad pt-4"><div class="meta">${f.dayName(date)}، ${SLOTS[slot]}</div><div class="title">اختيار طبق</div></div>
    <div class="pad pt-4"><div class="field focus"><input placeholder="بحث: مجدّرة، فول، شوربة…" data-q></div></div>
    <div class="pad"><div class="list" data-results>${rows("")}</div></div>`, (el) => {
    el.querySelector("[data-q]").addEventListener("input", (e) => { el.querySelector("[data-results]").innerHTML = rows(e.target.value.trim()); });
    el.querySelector("[data-results]").addEventListener("click", async (e) => {
      const b = e.target.closest("[data-dish]");
      if (!b) return;
      try {
        await api.send("POST", "/api/kitchen/plan", { plan_date: date, slot, dish_id: Number(b.dataset.dish) });
        closeSheet();
        render();
      } catch (err) { toast(err.message); }
    });
  });
}

function mealSheet(btn) {
  const { meal, date, slot } = btn.dataset;
  sheet(`
    <div class="stack pad pt-4"><div class="meta">${f.dayName(date)}، ${SLOTS[slot]}</div><div class="title">${btn.querySelector("b").textContent}</div></div>
    <div class="actions pt-5">
      <button class="btn btn-secondary" data-x="swap">طبق آخر</button>
      <button class="btn-quiet" data-x="remove" style="color:var(--color-negative)">إزالة من الخطة</button>
    </div>`, (el) => {
    el.querySelector('[data-x="swap"]').addEventListener("click", () => dishPicker(date, slot));
    el.querySelector('[data-x="remove"]').addEventListener("click", async () => {
      try {
        await api.send("DELETE", `/api/kitchen/plan/${meal}`);
        closeSheet();
        render();
      } catch (err) { toast(err.message); }
    });
  });
}

async function buildList(btn) {
  btn.classList.add("disabled");
  try {
    const out = await api.send("POST", `/api/kitchen/shopping-list?week_start=${ws()}`);
    if (out.queued) { toast("تُبنى القائمة عند الاتصال"); return; }
    toast(out.lines_created ? `في القائمة ${out.lines_created} أصناف جديدة` : "القائمة محدّثة");
    location.hash = "#/kitchen/today";
  } catch (err) {
    btn.classList.remove("disabled");
    toast(err.message);
  }
}

// ----------------------------------------------------------------- pantry --

let pantryRows = [];

async function viewPantry() {
  loading("kitchen");
  const [stock, home] = await Promise.all([api.get("/api/pantry/stock"), api.get("/api/home").catch(() => null)]);
  pantryRows = stock.items.filter((s) => s.condition !== "spoiled");
  const add = `<button class="icon-btn" data-go="#/kitchen/parcel" aria-label="تسجيل طرد غذائي">${ICON.plus}</button>`;

  if (!pantryRows.length) {
    page(`${kitchenTop("pantry")}
      <div class="empty" style="padding-top:56px">
        <svg viewBox="0 0 48 48"><path d="M8 18h32v20a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4zM6 12h36v6H6zM20 26h8"/></svg>
        <div class="title">لم يُسجَّل شيء في المؤونة بعد</div>
        <div class="meta">ما هو موجود في البيت لا يُشترى مرة ثانية، والاقتراحات تبدأ منه.</div>
      </div>`, "kitchen", `<div class="actions" style="padding-bottom:12px"><button class="btn btn-primary" data-go="#/kitchen/parcel">تسجيل طرد غذائي</button></div>`);
    return;
  }

  const soon = pantryRows.filter((s) => s.fraction_used >= 0.5).sort((a, b) => b.fraction_used - a.fraction_used);
  const lasting = pantryRows.filter((s) => s.fraction_used < 0.5);
  const runway = home?.runway?.[0];
  const SRC = { aid: "من طرد غذائي", purchased: "اشتُري", gift: "هدية", unknown: "" };

  const lifeRow = (s) => {
    const left = Math.max(0, 1 - s.fraction_used);
    const days = s.keeps_days - s.days_held;
    return `<button class="row" data-act="stock" data-stock="${s.id}" style="width:100%"><div class="row-main" style="text-align:start">
      <div class="inline between"><div class="row-title">${f.esc(s.name_ar)}</div><div class="strong num">${f.qty(s.quantity, s.unit)}</div></div>
      <div class="life"><div class="meter"><i class="${left < 0.25 ? "neg" : "attn"}" style="width:${Math.max(4, left * 100)}%"></i></div>
      <div class="meta ${left < 0.25 ? "neg" : "attn"}">${days > 0 ? `بقي ${f.daysWord(days)}` : "تجاوز مدته"}</div></div></div></button>`;
  };
  const plainRow = (s) => `<button class="row" data-act="stock" data-stock="${s.id}" style="width:100%"><div class="row-main" style="text-align:start"><div class="row-title">${f.esc(s.name_ar)}</div><div class="row-meta">${SRC[s.source] || ""}</div></div><div class="row-end wide num">${f.qty(s.quantity, s.unit)}</div></button>`;

  page(`${kitchenTop("pantry", add)}
    <div class="pad stack gap-1 pt-6">
      <div class="meta">تكفي المؤونة تقريبًا</div>
      <div class="display num">${runway ? f.daysWord(runway.weeks_left * 7) : "—"}</div>
      <div class="meta">${runway ? `ينفد ${f.esc(runway.name_ar)} أولًا.` : "تُحسب المدة من خطة الأسبوع، ولا توجد خطة بعد."}</div>
    </div>
    ${soon.length ? `<div class="pad stack pt-6"><div class="section-head"><div class="label">يُستعمل قريبًا</div></div><div class="list">${soon.map(lifeRow).join("")}</div></div>` : ""}
    ${lasting.length ? `<div class="pad stack pt-4"><div class="section-head"><div class="label">يدوم</div></div><div class="list">${lasting.map(plainRow).join("")}</div></div>` : ""}
  `, "kitchen", `<div class="actions" style="padding-bottom:12px;padding-top:12px"><button class="btn btn-primary" data-go="#/kitchen/parcel">تسجيل طرد غذائي</button></div>`);
}

function stockSheet(id) {
  const s = pantryRows.find((x) => x.id === id);
  if (!s) return;
  sheet(`
    <div class="stack gap-1 pad pt-4"><div class="title">${f.esc(s.name_ar)}</div>
      <div class="meta">${f.qty(s.quantity, s.unit)} · منذ ${f.daysWord(s.days_held)}. يدوم في هذا الحر ${f.daysWord(s.keeps_days)} تقريبًا.</div></div>
    <div class="stack gap-2 pad pt-5"><div class="label">تغيّر شيء؟</div>
      <div class="chips"><button class="chip" data-x="spoiled">تلف</button><button class="chip" data-x="weary">عدم اقتراحه لفترة</button></div>
    </div>
    <div class="actions pt-5"><button class="btn-quiet" data-x="close">إغلاق</button></div>`, (el) => {
    el.querySelector('[data-x="close"]').addEventListener("click", closeSheet);
    el.querySelector('[data-x="spoiled"]').addEventListener("click", async () => {
      try {
        await api.send("PATCH", `/api/pantry/stock/${s.id}/condition`, { condition: "spoiled" });
        closeSheet(); toast(`سُجّل أن ${s.name_ar} تلف`); render();
      } catch (err) { toast(err.message); }
    });
    el.querySelector('[data-x="weary"]').addEventListener("click", async () => {
      try {
        await api.send("PUT", `/api/pantry/items/${s.item_id}/feeling`, { key: api.newKey(), feeling: "weary" });
        closeSheet(); toast(`لن يُقترح ${s.name_ar} لفترة`);
      } catch (err) { toast(err.message); }
    });
  });
}

// ----------------------------------------------------------------- parcel --

let parcel = null;
// Where the parcel screen goes back to: the cupboard, or the next onboarding step.
let parcelReturn = "#/kitchen/pantry";

async function viewParcel() {
  loading();
  const t = await api.get("/api/pantry/parcel/template");
  parcel = { label: recall("parcelLabel", "برنامج الأغذية العالمي"), lines: t.lines.map((l) => ({ ...l })), from: t.source };
  drawParcel();
}

function drawParcel() {
  const kept = parcel.lines.filter((l) => l.quantity > 0);
  const labels = ["برنامج الأغذية العالمي", "الأونروا", "جهة أخرى"];
  const t = root.querySelector(".toast");
  root.innerHTML = `${banner()}
    <div class="header"><div class="title">طرد غذائي</div><button class="icon-btn" data-go="${parcelReturn}" aria-label="إغلاق">${ICON.close}</button></div>
    <div class="scroll">
      <div class="pad stack gap-2"><div class="field-label">من أي جهة؟</div>${chips("label", labels.map((l) => [l, l]), parcel.label)}</div>
      <div class="pad pt-5"><div class="banner" style="border-radius:var(--radius-control);padding-inline:14px">
        <svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4"/></svg>
        <div>${parcel.from === "last_parcel" ? "معبّأ من الطرد السابق. يُعدَّل ما اختلف فقط." : "محتويات طرد معتاد. يُعدَّل ما اختلف فقط."}</div></div></div>
      <div class="pad stack pt-4"><div class="list">${parcel.lines.map((l, i) => `
        <div class="qty-row"${l.quantity ? "" : ' style="opacity:.45"'}><div class="grow row-title">${f.esc(l.name_ar)}</div>
          <div class="stepper"><button class="step" data-pq="${i}" data-d="-1" aria-label="أقل">−</button><div class="value num">${l.quantity ? f.qty(l.quantity, l.unit) : "لا شيء"}</div><button class="step" data-pq="${i}" data-d="1" aria-label="أكثر">+</button></div></div>`).join("")}
      </div></div>
    </div>
    <div class="actions">
      <button class="btn btn-primary${kept.length ? "" : " disabled"}" data-act="save-parcel">${kept.length ? `تسجيل الطرد، ${kept.length} أصناف` : "الطرد فارغ"}</button>
      <div class="meta" style="text-align:center">يُضاف إلى المؤونة، ولا يُحسب مصروفًا.</div>
    </div>`;
  placeToast(t);
  wireChips(root, "label", (v) => { parcel.label = v; });
}

async function saveParcel(btn) {
  const lines = parcel.lines.filter((l) => l.quantity > 0).map((l) => ({ item_id: l.item_id, quantity: l.quantity }));
  if (!lines.length) return;
  btn.classList.add("disabled");
  remember("parcelLabel", parcel.label);
  try {
    const out = await api.send("POST", "/api/pantry/parcel", { key: api.newKey(), received_on: f.today(), label: parcel.label, lines });
    toast(out.queued ? "حُفظ الطرد، ويُرسل عند الاتصال" : `أُضيف الطرد إلى المؤونة: ${lines.length} أصناف`);
    location.hash = parcelReturn;
    parcelReturn = "#/kitchen/pantry";
  } catch (err) {
    btn.classList.remove("disabled");
    toast(err.message);
  }
}

// -------------------------------------------------------------- first run --
//
// Four short screens, ending on a real shopping list. Only the household size
// really matters (it scales every quantity); the parcel and the meals can be
// left for later. Whether it has been done is kept on this phone: the server
// cannot tell, because it invents a two-adult household when none is set.

const ONBOARDED = "masroufi.onboarded";
const START = ["#/start/welcome", "#/start/people", "#/start/parcel", "#/start/meals"];
let people = null;
let chosen = new Set();

function finishStart(to = "#/home") {
  localStorage.setItem(ONBOARDED, "1");
  location.hash = to;
}

// Has this household already set the app up, on another phone or before the
// onboarding existed? Then do not ask again.
async function needsStart() {
  if (localStorage.getItem(ONBOARDED)) return false;
  try {
    const [plan, stock] = await Promise.all([
      api.get(`/api/kitchen/plan?week_start=${ws()}`),
      api.get("/api/pantry/stock"),
    ]);
    if (plan.length || stock.items.length) {
      localStorage.setItem(ONBOARDED, "1");
      return false;
    }
  } catch {}
  return true;
}

function startShell(step, body, actions) {
  const t = root.querySelector(".toast");
  const back = step > 0
    ? `<button class="icon-btn" data-go="${START[step - 1]}" aria-label="رجوع">${ICON.back}</button>`
    : '<div style="width:44px"></div>';
  const dots = step > 0
    ? `<div class="steps" role="img" aria-label="الخطوة ${step} من 3">${[1, 2, 3].map((i) => `<i${i <= step ? ' class="on"' : ""}></i>`).join("")}</div>`
    : "";
  root.innerHTML = `${banner()}<div class="header">${back}${dots}<div style="width:44px"></div></div>
    <div class="scroll">${body}</div><div class="actions">${actions}</div>`;
  placeToast(t);
}

function viewWelcome() {
  const point = (path, text) => `<div class="inline gap-3" style="align-items:flex-start">
    <svg class="ic lg" viewBox="0 0 24 24" style="flex-shrink:0">${path}</svg><div class="body">${text}</div></div>`;
  startShell(0, `
    <div class="pad stack gap-2 pt-6">
      <div class="brand-mark" aria-hidden="true">₪</div>
      <div class="display">مصروفي</div>
      <div class="body muted">مصروف البيت والمطبخ، في مكان واحد.</div>
    </div>
    <div class="pad stack gap-5 pt-8">
      ${point('<path d="M5 6h14M5 12h14M5 18h9"/>', "أين يذهب المصروف، أسبوعًا بأسبوع.")}
      ${point('<path d="M4 11h16v2a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7zM9 4v4M12 3v5M15 4v4"/>', "قائمة تسوّق من خطة الطبخ، بأسعار السوق وتاريخ كل سعر.")}
      ${point('<path d="M4 9h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM3 6h18v3H3zM10 13h4"/>', "ما في البيت أولًا: لا يُشترى ما هو موجود.")}
      ${point('<path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 4-2.4M19 13a10 10 0 0 0-2.3-1.6"/>', "يعمل بدون اتصال، ويُرسل ما سُجّل حين يعود الاتصال.")}
    </div>
    <div class="pad pt-8"><div class="meta">لا يُطلب اسم ولا رقم هوية ولا رقم هاتف.</div></div>`,
    `<button class="btn btn-primary" data-go="#/start/people">البدء</button>`);
}

async function viewPeople() {
  if (!people) {
    try { people = await api.get("/api/kitchen/household"); } catch { people = { adults: 2, children: 0, child_portion_ratio: 0.6 }; }
    if (!localStorage.getItem("masroufi.peopleSet")) { people.adults = Math.max(1, people.adults); }
  }
  const eq = people.adults + people.children * (people.child_portion_ratio || 0.6);
  const row = (key, title, meta, min) => `<div class="qty-row" style="padding-block:14px">
      <div class="grow stack"><div class="row-title">${title}</div><div class="row-meta">${meta}</div></div>
      <div class="stepper"><button class="step" data-people="${key}" data-d="-1" aria-label="أقل"${people[key] <= min ? " disabled" : ""}>−</button>
      <div class="value num" style="min-width:48px;font-size:20px">${people[key]}</div>
      <button class="step" data-people="${key}" data-d="1" aria-label="أكثر">+</button></div></div>`;
  startShell(1, `
    <div class="pad stack gap-2 pt-4">
      <div class="heading">كم شخصًا يأكل في البيت؟</div>
      <div class="body muted">لتُحسب الكميات على قدر الأسرة، فلا يُشترى أكثر من الحاجة.</div>
    </div>
    <div class="pad pt-6"><div class="list">
      ${row("adults", "بالغون", "ومعهم اليافعون، فهم يأكلون مثل البالغين", 1)}
      ${row("children", "أطفال", "دون 12 سنة تقريبًا", 0)}
    </div></div>
    <div class="pad pt-4"><div class="meta">تُحسب الكميات على قدر <span class="strong num">${Number(eq.toFixed(1))}</span> من البالغين تقريبًا.</div></div>`,
    `<button class="btn btn-primary" data-act="save-people">متابعة</button>`);
}

async function savePeople(btn) {
  btn.classList.add("disabled");
  try {
    await api.send("PATCH", "/api/kitchen/household", { adults: people.adults, children: people.children });
    localStorage.setItem("masroufi.peopleSet", "1");
    location.hash = "#/start/parcel";
  } catch (err) {
    btn.classList.remove("disabled");
    toast(err.message);
  }
}

function viewStartParcel() {
  startShell(2, `
    <div class="pad stack gap-2 pt-4">
      <div class="heading">هل وصل طرد غذائي مؤخرًا؟</div>
      <div class="body muted">ما في البيت لا يُضاف إلى قائمة التسوّق. يكفي تسجيل الطرد مرة واحدة، وتأتي محتويات الطرد المعتاد معبّأة مسبقًا.</div>
    </div>
    <div class="pad pt-6"><div class="card">
      <div class="label">مثل: طحين، أرز، عدس، حمص، زيت، سكر، معلّبات</div>
      <div class="meta">يُعدَّل ما اختلف فقط، ولا يُحسب مصروفًا.</div>
    </div></div>`,
    `<button class="btn btn-primary" data-act="start-parcel">تسجيل الطرد</button>
     <button class="btn-quiet" data-go="#/start/meals">لا، لاحقًا</button>`);
}

const SLOT_ORDER = { lunch: 0, dinner: 1, breakfast: 2 };

async function viewMeals() {
  loading();
  const all = (await loadDishes()).filter((d) => !d.needs_review);
  const list = [...all].sort((a, b) => SLOT_ORDER[a.default_slot] - SLOT_ORDER[b.default_slot]);
  chosen = new Set([...chosen].filter((id) => list.some((d) => d.id === id)));
  drawMeals(list);
}

function drawMeals(list) {
  const n = chosen.size;
  startShell(3, `
    <div class="pad stack gap-2 pt-4">
      <div class="heading">ماذا يُطبخ هذا الأسبوع؟</div>
      <div class="body muted">اختيار بضعة أطباق، وتُوزَّع على الأيام القادمة. يمكن تغييرها لاحقًا في الخطة.</div>
    </div>
    <div class="pad pt-5"><div class="dish-grid" data-dishes>
      ${list.map((d) => `<button class="choice${chosen.has(d.id) ? " on" : ""}" data-dish-id="${d.id}" aria-pressed="${chosen.has(d.id)}">
        ${f.esc(d.name_ar)}<small>${SLOTS[d.default_slot] || ""}</small></button>`).join("")}
    </div></div>`,
    `<button class="btn btn-primary${n ? "" : " disabled"}" data-act="start-build">${n ? `بناء قائمة التسوّق، ${n} ${n <= 2 ? (n === 1 ? "طبق" : "طبقان") : n <= 10 ? "أطباق" : "طبقًا"}` : "اختيار طبق واحد على الأقل"}</button>
     <button class="btn-quiet" data-act="finish-start">لاحقًا</button>`);
  root.querySelector("[data-dishes]").addEventListener("click", (e) => {
    const b = e.target.closest("[data-dish-id]");
    if (!b) return;
    const id = Number(b.dataset.dishId);
    chosen.has(id) ? chosen.delete(id) : chosen.add(id);
    drawMeals(list);
  });
}

// Each chosen dish goes on the next free day for its meal, starting today.
async function buildFromStart(btn) {
  if (!chosen.size) return;
  btn.classList.add("disabled");
  btn.textContent = "تُبنى القائمة…";
  const next = { breakfast: 0, lunch: 0, dinner: 0 };
  const weeks = new Set();
  let queued = false;
  try {
    for (const id of chosen) {
      const d = dishes.find((x) => x.id === id);
      const slot = d.default_slot;
      const date = f.addDays(f.today(), next[slot]++);
      weeks.add(f.weekStart(date));
      const out = await api.send("POST", "/api/kitchen/plan", { plan_date: date, slot, dish_id: id });
      queued ||= !!out.queued;
    }
    for (const w of weeks) {
      const out = await api.send("POST", `/api/kitchen/shopping-list?week_start=${w}`);
      queued ||= !!out.queued;
    }
    chosen = new Set();
    toast(queued ? "حُفظت الخطة، وتُبنى القائمة عند الاتصال" : "قائمة التسوّق جاهزة");
    finishStart("#/kitchen/week");
  } catch (err) {
    btn.classList.remove("disabled");
    toast(err.message);
    drawMeals((dishes || []).filter((d) => !d.needs_review));
  }
}

// ------------------------------------------------------------------- soon --

function viewSoon(name) {
  const T = { expenses: "المصاريف", debts: "الدفتر", add: "مصروف جديد" };
  page(`<div class="empty" style="padding-top:80px">
      <div class="title">${T[name] || "قريبًا"}</div>
      <div class="meta">هذه الشاشة مصمّمة ولم تُربط بعد. المطبخ والمؤونة يعملان الآن.</div>
      <button class="btn-quiet" data-go="#/kitchen/today">إلى المطبخ</button>
    </div>`, name === "add" ? "" : name);
}

// ----------------------------------------------------------------- router --

const ROUTES = {
  "#/home": viewHome,
  "#/kitchen/today": () => viewList("today"),
  "#/kitchen/week": () => viewList("week"),
  "#/kitchen/plan": viewPlan,
  "#/kitchen/pantry": viewPantry,
  "#/kitchen/parcel": viewParcel,
  "#/start/welcome": viewWelcome,
  "#/start/people": viewPeople,
  "#/start/parcel": viewStartParcel,
  "#/start/meals": viewMeals,
};

let startChecked = false;

async function render() {
  route = location.hash || "#/home";
  // The first time the app opens, it starts with the onboarding.
  if (!startChecked) {
    startChecked = true;
    if (!route.startsWith("#/start/") && route !== "#/kitchen/parcel" && (await needsStart())) {
      location.replace("#/start/welcome");
      return;
    }
  }
  const view = ROUTES[route] || (route.startsWith("#/soon/") ? () => viewSoon(route.slice(7)) : viewHome);
  try {
    await view();
  } catch (err) {
    console.error(err);
    failed(err, route.startsWith("#/kitchen") ? "kitchen" : "home");
  }
}

root.addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (go) { location.hash = go.dataset.go; return; }
  const a = e.target.closest("[data-act]");
  if (!a) return;
  const act = a.dataset.act;
  if (act === "reload") render();
  else if (act === "from-stock") { e.stopPropagation(); fromStock(Number(a.dataset.line)); }
  else if (act === "buy") { const l = current.lines.find((x) => x.id === Number(a.dataset.line)); if (l) buySheet(l); }
  else if (act === "pick") dishPicker(a.dataset.date, a.dataset.slot);
  else if (act === "meal") mealSheet(a);
  else if (act === "build") buildList(a);
  else if (act === "stock") stockSheet(Number(a.dataset.stock));
  else if (act === "save-parcel") saveParcel(a);
  else if (act === "save-people") savePeople(a);
  else if (act === "start-parcel") { parcelReturn = "#/start/meals"; location.hash = "#/kitchen/parcel"; }
  else if (act === "start-build") buildFromStart(a);
  else if (act === "finish-start") finishStart();
});

// Household steppers.
root.addEventListener("click", (e) => {
  const b = e.target.closest("[data-people]");
  if (!b || !people) return;
  const key = b.dataset.people;
  people[key] = Math.max(key === "adults" ? 1 : 0, Math.min(20, people[key] + Number(b.dataset.d)));
  viewPeople();
});

// Parcel steppers redraw the sheet in place.
root.addEventListener("click", (e) => {
  const b = e.target.closest("[data-pq]");
  if (!b || !parcel) return;
  const l = parcel.lines[Number(b.dataset.pq)];
  const s = f.step(l.unit, l.quantity || 1000);
  l.quantity = Math.max(0, (l.quantity || 0) + s * Number(b.dataset.d));
  drawParcel();
});

window.addEventListener("hashchange", () => { closeSheet(); render(); });
window.addEventListener("online", async () => { await api.flush(); render(); });
window.addEventListener("offline", () => render());
api.onQueueChange(() => {
  const b = root.querySelector(".banner");
  if (b && !api.queued().length && navigator.onLine) b.remove();
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});

const theme = new URLSearchParams(location.search).get("theme")
  || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
document.documentElement.setAttribute("data-theme", theme);

api.flush().finally(render);
