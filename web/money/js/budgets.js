// Budgets: how much a category may take, over a period the household picks.
// Every number comes from /api/budgets; this file only words it.

import * as api from "../../shared/js/api.js";
import * as f from "../../shared/js/fmt.js";
import { page, loading, toast, sheet, closeSheet, chips, wireChips, render } from "../../shared/js/ui.js";
import { CAT, BUDGETABLE, BACK_ROW, cash, typed, alone, loadHome } from "./words.js";

const PERIODS = [["week", "أسبوع"], ["fortnight", "أسبوعان"], ["month", "شهر"], ["days", "عدد أيام"]];
const SCOPES = [["all", "الكل"], ["household", "البيت"], ["personal", "لي"]];
const scopeName = (s) => ({ household: " · للبيت", personal: " · لي" })[s] || "";
const periodName = (b) => (b.period === "days" ? `كل ${f.daysWord(b.days)}` : `كل ${PERIODS.find(([k]) => k === b.period)[1].replace("أسبوعان", "أسبوعين")}`);
let list = [];

// One budget: the fill is what was spent, the tick is where an even pace would be.
export function budgetCard(b) {
  const pct = Math.min(100, Math.round((b.spent / b.amount) * 100));
  const mark = Math.min(100, Math.round((b.expected_by_now / b.amount) * 100));
  const tone = b.status === "over" ? "neg" : b.status === "fast" ? "attn" : "";
  const words = b.status === "over"
    ? `<span class="neg">زاد ${cash(b.left, b.currency)} عن الميزانية</span>`
    : `${b.status === "fast" ? '<span class="attn">أسرع من الأيام</span> · ' : ""}باقي ${cash(b.left, b.currency)}${b.per_day_left ? `، نحو ${cash(Math.floor(b.per_day_left), b.currency)} في اليوم` : ""}`;
  return `<button class="card" data-act="budget" data-id="${b.id}" style="width:100%;text-align:start">
    <div class="inline between"><div class="label">${f.esc(CAT[b.category] || b.category)}<span class="unit">${scopeName(b.scope)}</span></div>
      <div class="meta num">${cash(b.spent, b.currency)} من ${cash(b.amount, b.currency)}</div></div>
    <div class="meter marked"><i class="${tone}" style="width:${pct}%"></i><b style="inset-inline-start:${mark}%"></b></div>
    <div class="meta">${words}</div>
    <div class="meta">${periodName(b)} · ${b.days_left === 1 ? "ينتهي اليوم" : `باقي ${f.daysWord(b.days_left)}`}</div></button>`;
}

export async function viewBudgets() {
  loading("home");
  [list] = await Promise.all([api.get("/api/budgets"), loadHome()]);
  const body = list.length
    ? `<div class="pad stack gap-2 pt-4">${list.map(budgetCard).join("")}</div>
       <div class="pad pt-4"><div class="meta">الخط الرفيع هو أين يكون الصرف لو توزّع بالتساوي على الأيام.</div></div>`
    : `<div class="empty" style="padding-top:48px"><div class="title">لا ميزانية بعد</div>
        <div class="meta">مثلًا: ₪800 للطعام كل أسبوعين. يظهر الباقي، وكم يكفي في اليوم.</div></div>`;
  page(`${BACK_ROW("الميزانيات", "#/home")}${body}`, "home",
    '<div class="actions"><button class="btn btn-primary" data-act="budget-new">ميزانية جديدة</button></div>');
}

export function budgetSheet(b) {
  const taken = (cat, scope) => list.some((x) => x.category === cat && x.scope === scope);
  const d = b
    ? { category: b.category, scope: b.scope, amount: String(b.amount), period: b.period, days: b.days || 10, starts: b.starts_on }
    : { category: BUDGETABLE.find((c) => !taken(c, "all")) || "groceries", scope: "all", amount: "", period: "month", days: 10, starts: `${f.monthKey()}-01` };
  sheet(`
    <div class="pad pt-4"><div class="title">${b ? `ميزانية ${f.esc(CAT[b.category])}` : "ميزانية جديدة"}</div></div>
    ${b ? "" : `<div class="stack gap-2 pad pt-4"><div class="field-label">على ماذا؟</div>${chips("cat", BUDGETABLE.map((k) => [k, CAT[k]]), d.category)}</div>
    ${alone() ? "" : `<div class="stack gap-2 pad pt-4"><div class="field-label">أي مصروف؟</div>${chips("scope", SCOPES, d.scope)}</div>`}`}
    <div class="stack gap-2 pad pt-4"><label class="field-label" for="b-amount">المبلغ</label>
      <div class="field"><input id="b-amount" inputmode="decimal" autocomplete="off" value="${d.amount}" placeholder="0"><span class="muted">₪</span></div></div>
    <div class="stack gap-2 pad pt-4"><div class="field-label">كل كم؟</div>${chips("period", PERIODS, d.period)}
      <div class="field" data-days style="${d.period === "days" ? "" : "display:none"}"><input id="b-days" inputmode="numeric" value="${d.days}"><span class="muted">يومًا</span></div></div>
    <div class="stack gap-2 pad pt-4"><label class="field-label" for="b-starts">تبدأ من <span class="meta">يوم الراتب أو المساعدة مثلًا</span></label>
      <div class="field"><input id="b-starts" type="date" value="${d.starts}"></div></div>
    <div class="actions pt-5"><button class="btn btn-primary" data-save>${b ? "حفظ التعديل" : "حفظ الميزانية"}</button>
      ${b ? '<button class="btn-quiet" data-remove>حذف الميزانية</button>' : ""}</div>`, (el) => {
    wireChips(el, "cat", (v) => { d.category = v; });
    wireChips(el, "scope", (v) => { d.scope = v; });
    wireChips(el, "period", (v) => { d.period = v; el.querySelector("[data-days]").style.display = v === "days" ? "" : "none"; });
    el.querySelector("#b-amount").addEventListener("input", (e) => { d.amount = typed(e.target.value); });
    el.querySelector("#b-days").addEventListener("input", (e) => { d.days = Number(typed(e.target.value)); });
    el.querySelector("#b-starts").addEventListener("change", (e) => { if (e.target.value) d.starts = e.target.value; });
    el.querySelector("[data-save]").addEventListener("click", async () => {
      if (!(Number(d.amount) > 0)) { el.querySelector("#b-amount").focus(); return toast("ناقص المبلغ"); }
      if (d.period === "days" && !(d.days >= 1 && d.days <= 366)) return toast("عدد الأيام من 1 إلى 366");
      if (!b && taken(d.category, d.scope)) return toast(`لـ«${CAT[d.category]}» ميزانية من قبل. تُعدَّل بالضغط عليها.`);
      const body = { amount: Number(d.amount), period: d.period, starts_on: d.starts };
      if (d.period === "days") body.days = d.days;
      try {
        const out = b
          ? await api.send("PATCH", `/api/budgets/${b.id}`, body)
          : await api.send("POST", "/api/budgets", { ...body, category: d.category, scope: d.scope, key: api.newKey() });
        closeSheet(); toast(out.queued ? "حُفظت، وتُرسل عند الاتصال" : "حُفظت الميزانية"); render();
      } catch (err) { toast(err.message); }
    });
    el.querySelector("[data-remove]")?.addEventListener("click", async () => {
      try {
        await api.send("DELETE", `/api/budgets/${b.id}`);
        closeSheet();
        toast("حُذفت الميزانية", async () => {
          await api.send("POST", "/api/budgets", { key: api.newKey(), category: b.category, scope: b.scope, amount: b.amount, period: b.period, days: b.days, starts_on: b.starts_on });
          render();
        });
        render();
      } catch (err) { toast(err.message); }
    });
  });
}

export const budgetActs = {
  "budget-new": () => budgetSheet(null),
  budget: (a) => { const b = list.find((x) => x.id === Number(a.dataset.id)); b ? budgetSheet(b) : (location.hash = "#/budgets"); },
};
