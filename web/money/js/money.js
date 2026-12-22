// «مصروفي»: the money app. Home, expenses, the tab («الدفتر»). Its sister app
// «مطبخي» (../kitchen/) holds the kitchen side; both write to the same
// household, so a purchase recorded there is an expense here.
// Hash routes, no framework, no build step.

import * as api from "../../shared/js/api.js";
import * as f from "../../shared/js/fmt.js";
import {
  root, ICON, page, loading, toast, sheet, closeSheet, chips, wireChips,
  remember, recall, render, setTabs, startApp, needsStart,
} from "../../shared/js/ui.js";

setTabs([
  ["home", "#/home", "الرئيسية", '<path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z"/>'],
  ["expenses", "#/soon/expenses", "المصاريف", '<path d="M5 6h14M5 12h14M5 18h9"/>'],
  ["add", "#/soon/add", "مصروف جديد"],
  ["debts", "#/soon/debts", "الدفتر", '<path d="M6 3.5h10a2 2 0 0 1 2 2v15l-3-2-3 2-3-2-3 2v-15a2 2 0 0 1 2-2zM9 8.5h6M9 12.5h6"/>'],
  // Not a tab of this app: it opens «مطبخي».
  ["kitchen", "/app/kitchen/#/kitchen/today", "مطبخي", '<path d="M4 11h16v2a7 7 0 0 1-7 7h-2a7 7 0 0 1-7-7zM9 4v4M12 3v5M15 4v4"/>'],
]);

// ------------------------------------------------------------------- home --

async function viewHome() {
  loading("home");
  const h = await api.get(`/api/home?week_start=${f.weekStart()}`);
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
      <button class="card outline" data-go="/app/kitchen/#/kitchen/today" style="width:100%;text-align:start">
        <div class="inline between"><div class="stack"><div class="label" style="font-size:16px">قائمة اليوم</div><div class="meta">ما يُشترى اليوم، وكم يكلّف تقريبًا</div></div>${ICON.back.replace("M9 6l6 6-6 6", "M15 6l-6 6 6 6").replace("<svg", '<svg class="ic lg"')}</div>
      </button>
    </div>`, "home");
}

// ---------------------------------------------------------------- kitchen --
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
  routes: { "#/home": viewHome },
  fallback: (route) => (route.startsWith("#/soon/") ? () => viewSoon(route.slice(7)) : null),
  tabFor: (route) => (route.startsWith("#/soon/") ? route.slice(7) : "home"),
  // Setup (who eats at home, the parcel, the week's meals) lives in «مطبخي».
  // A household that has not done it is sent there first, once.
  async before() {
    if (startChecked) return false;
    startChecked = true;
    if (await needsStart()) {
      location.replace("/app/kitchen/#/start/welcome");
      return true;
    }
    return false;
  },
});
