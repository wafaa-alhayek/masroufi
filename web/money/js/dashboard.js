// «لكم هذا الشهر»: at most two cards, chosen by /api/dashboard. Each kind has
// one fixed sentence here. It states what the numbers say and never what the
// household ought to do.

import * as api from "../../shared/js/api.js";
import * as f from "../../shared/js/fmt.js";
import { toast, render } from "../../shared/js/ui.js";
import { CAT, cash } from "./words.js";

export const GOALS = [["save", "نوفّر مبلغًا"], ["where", "نعرف أين يذهب المال"], ["cut", "نلاقي أين يمكن التوفير"]];
const cat = (k) => `«${CAT[k] || k}»`;

const TEXT = {
  top_category: (p) => ["أكبر بند هذا الشهر", `${cat(p.category)}: ${f.exact(p.amount)}، أي ${Math.round(p.share * 100)}% من المصروف.`],
  risen: (p) => ["زاد عن الشهر الماضي", `${cat(p.category)}: ${f.exact(p.now)}، وكان ${f.exact(p.before)} في الأيام نفسها.`],
  in_out: (p) => ["الداخل والخارج هذا الشهر", `دخل ${f.exact(p.in)} وخرج ${f.exact(p.out)}. ${p.left >= 0 ? `بقي ${f.exact(p.left)}.` : `خرج أكثر مما دخل بـ${f.exact(p.left)}.`}`],
  small_often: (p) => ["مبالغ صغيرة تتكرّر", `«${f.esc(p.note)}»: ${f.count(p.times, "مرة", "مرتان", "مرات", "مرة")} في 30 يومًا، مجموعها ${f.exact(p.amount)}.`],
  cut_idea: (p) => ["مكان ممكن للتوفير", `${cat(p.category)}: ${f.exact(p.amount)} في 30 يومًا. لو نقص الربع، يبقى نحو ${f.exact(p.saves)}.`],
  debt_due: (p) => [p.overdue ? "فات موعده" : "موعد قريب", `${p.we_owe ? `علينا لـ${f.esc(p.name)}` : `لنا عند ${f.esc(p.name)}`} ${cash(p.amount, p.currency)}، ${f.dayLabel(p.due_on)}.`],
};

export function dashboardHtml(d) {
  if (!d) return "";
  if (d.state === "learning") {
    if (!d.progress) return "";
    return `<div class="pad pt-2"><div class="card"><div class="label">يتعرّف التطبيق على مصروفكم</div>
      <div class="meter"><i style="width:${(d.progress / d.needed) * 100}%"></i></div>
      <div class="meta">${d.progress} من ${d.needed} حركات. بعدها تظهر هنا بطاقات تخصّ هذا البيت.</div></div></div>`;
  }
  const ask = d.state === "ask_goal" ? `<div class="card outline"><div class="label">ما الأهم الآن؟</div>
    <div class="chips">${GOALS.map(([k, l]) => `<button class="chip" data-act="goal" data-goal="${k}">${l}</button>`).join("")}</div>
    <button class="btn-quiet" data-act="goal" data-goal="">ليس الآن</button></div>` : "";
  const cards = d.cards.filter((c) => TEXT[c.kind]).map((c) => {
    const [title, body] = TEXT[c.kind](c.params);
    const tools = c.kind === "debt_due"
      ? `<button class="btn-quiet" style="text-align:start" data-go="#/debts/${c.params.party_id}">فتح الحساب</button>`
      : `<div class="inline gap-4"><button class="btn-quiet" data-act="card" data-kind="${c.kind}" data-useful="1">مفيد</button><button class="btn-quiet" data-act="card" data-kind="${c.kind}" data-useful="">لا يهمّ</button></div>`;
    return `<div class="card"><div class="meta">${title}</div><div class="body">${body}</div>${tools}</div>`;
  }).join("");
  if (!ask && !cards) return "";
  return `<div class="pad pt-5 stack gap-2"><div class="meta strong">لكم هذا الشهر</div>${ask}${cards}</div>`;
}

export const dashboardActs = {
  goal: async (a) => {
    try { await api.send("PUT", "/api/dashboard/goal", { goal: a.dataset.goal || null }); render(); } catch (err) { toast(err.message); }
  },
  card: async (a) => {
    const useful = !!a.dataset.useful;
    try {
      await api.send("POST", "/api/dashboard/feedback", { kind: a.dataset.kind, useful });
      toast(useful ? "تظهر بطاقات مثلها أكثر" : "تظهر بطاقات مثلها أقل");
      render();
    } catch (err) { toast(err.message); }
  },
};
