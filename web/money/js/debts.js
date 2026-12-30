// «الدفتر»: what is owed to shops and people, and what they owe. Goods on a
// shop's tab are entered as an expense («على الدفتر») and show here on their
// own; here money is borrowed, repaid, lent and collected.

import * as api from "../../shared/js/api.js";
import * as f from "../../shared/js/fmt.js";
import { page, loading, toast, sheet, closeSheet, chips, wireChips, render } from "../../shared/js/ui.js";
import { BACK_ROW, cash, cashes, typed } from "./words.js";

// kind: [what the button says, the form's title, the past tense in the list]
const KIND = {
  repay: ["سداد", "سداد دين علينا", "سُدّد"],
  borrow: ["استدانة", "دين جديد علينا", "استُدين"],
  collect: ["استلام", "استلام دين لنا", "استُلم"],
  lend: ["تسليف", "سلفة لشخص", "سُلّف"],
};
let parties = [];
let party = null;

const balanceWords = (p) => {
  const we = {}, they = {};
  for (const [c, v] of Object.entries(p.balance)) (v < 0 ? we : they)[c] = v;
  if (!Object.keys(p.balance).length) return { label: "لا شيء بينكم", amount: "", we: false };
  if (Object.keys(we).length && Object.keys(they).length) return { label: `له ${cashes(we)}، وعليه`, amount: cashes(they), we: true };
  return Object.keys(we).length ? { label: "علينا له", amount: cashes(we), we: true } : { label: "لنا عنده", amount: cashes(they), we: false };
};
const dueWords = (p) => (p.due_on && Object.keys(p.balance).length
  ? (p.overdue ? `<span class="attn">فات موعده، ${f.dayMonth(p.due_on)}</span>` : `الموعد ${f.dayLabel(p.due_on)}`) : "");

export async function viewDebts() {
  loading("debts");
  const d = await api.get("/api/debts?include_settled=true");
  parties = d.parties;
  const open = parties.filter((p) => Object.keys(p.balance).length);
  const settled = parties.filter((p) => !Object.keys(p.balance).length);
  const row = (p) => {
    const b = balanceWords(p);
    const meta = [p.kind === "shop" ? "دفتر محل" : "", dueWords(p) || (p.last_entry_on ? `آخر حركة ${f.dayLabel(p.last_entry_on)}` : "")].filter(Boolean).join(" · ");
    return `<button class="row" data-go="#/debts/${p.id}" style="width:100%"><div class="row-main" style="text-align:start"><div class="row-title">${f.esc(p.name)}</div><div class="row-meta">${meta}</div></div>
      <div class="stack" style="align-items:flex-end"><div class="row-meta">${b.label}</div><div class="label num" style="font-size:16px">${b.amount}</div></div></button>`;
  };
  page(`
    <div class="pad"><div class="heading">الدفتر</div></div>
    <div class="pad pt-4"><div class="tiles">
      <div class="tile"><div class="meta">علينا</div><div class="heading num">${cashes(d.we_owe)}</div></div>
      <div class="tile"><div class="meta">لنا</div><div class="heading num">${cashes(d.owed_to_us)}</div></div></div></div>
    ${open.length ? `<div class="pad pt-4"><div class="list">${open.map(row).join("")}</div></div>` : `<div class="empty" style="padding-top:32px"><div class="title">لا ديون مفتوحة</div>
      <div class="meta">ما يُشترى «على الدفتر» يظهر هنا وحده. والسلف بين الناس تُسجَّل من الزر.</div></div>`}
    ${settled.length ? `<div class="pad pt-5"><div class="meta strong">حسابات مقفلة</div><div class="list">${settled.map(row).join("")}</div></div>` : ""}`,
  "debts", '<div class="actions" style="padding-bottom:12px"><button class="btn btn-secondary" data-act="debt-new">تسجيل دين أو سداد</button></div>');
}

export async function viewParty(id) {
  loading("debts");
  party = await api.get(`/api/debts/parties/${id}`);
  const p = party;
  const b = balanceWords(p);
  const owes = Object.values(p.balance).some((v) => v > 0);
  const rows = [...p.entries].reverse().map((e) => {
    const after = e.balance_after === 0 ? "تعادل" : `${e.balance_after < 0 ? "علينا" : "لنا"} ${cash(e.balance_after, e.currency)}`;
    const what = e.transaction_id ? (e.kind === "borrow" ? "أُخذ على الدفتر" : "سُدّد") : KIND[e.kind][2];
    return `<button class="row" data-act="debt-entry" data-id="${e.id}" style="width:100%"><div class="row-main" style="text-align:start"><div class="row-title">${what} ${cash(e.amount, e.currency)}</div>
      <div class="row-meta">${[f.dayLabel(e.on), f.esc(e.note)].filter(Boolean).join(" · ")}</div></div><div class="row-meta num">${after}</div></button>`;
  }).join("");
  // A reminder the household sends itself, from its own WhatsApp.
  const share = owes ? `<a class="btn-quiet" style="display:flex;align-items:center;justify-content:center" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`مرحبا ${p.name}، تذكير بالحساب بيننا: ${b.amount}. شكرًا.`)}">إرسال تذكير بواتساب</a>` : "";
  page(`${BACK_ROW(f.esc(p.name), "#/debts")}
    <div class="pad stack gap-1 pt-4"><div class="body muted">${b.label}</div>
      ${b.amount ? `<div class="amount num" style="font-size:48px;line-height:56px">${b.amount}</div>` : ""}
      <div class="meta">${dueWords(p)}</div>
      <div><button class="btn-quiet" data-act="debt-rename">تعديل الاسم</button></div></div>
    <div class="pad pt-2"><div class="list">${rows}</div></div>`, "",
  `<div class="actions">
    ${Object.keys(p.balance).length ? `<button class="btn btn-primary" data-act="debt-add" data-kind="${owes ? "collect" : "repay"}">${owes ? "استلام مبلغ" : "سداد مبلغ"}</button>` : ""}
    <button class="btn btn-secondary" data-act="debt-add" data-kind="${owes ? "lend" : "borrow"}">${owes ? "تسليف مبلغ آخر" : "استدانة مبلغ"}</button>${share}</div>`);
}

function entrySheet(kind, who) {
  const d = { kind, name: "", amount: "", due: "", note: "" };
  const owed = who ? Math.abs(Object.values(who.balance)[0] || 0) : 0;
  const cur = who ? Object.keys(who.balance)[0] || "ILS" : "ILS";
  const settles = kind === "repay" || kind === "collect";
  sheet(`
    <div class="pad pt-4"><div class="title" data-title>${who ? `${KIND[kind][1]}: ${f.esc(who.name)}` : "دين أو سداد"}</div></div>
    ${who ? "" : `<div class="stack gap-2 pad pt-4"><div class="field-label">ماذا حدث؟</div>
      ${chips("kind", [["borrow", "استدنّا"], ["repay", "سدّدنا"], ["lend", "سلّفنا"], ["collect", "استلمنا"]], kind)}</div>
      <div class="stack gap-2 pad pt-4"><label class="field-label" for="d-who">مع من؟</label>
      <div class="field"><input id="d-who" autocomplete="off" placeholder="اسم الشخص أو المحل"></div>
      ${parties.length ? `<div class="chips">${parties.slice(0, 5).map((p) => `<button class="chip small" data-name="${f.esc(p.name)}">${f.esc(p.name)}</button>`).join("")}</div>` : ""}</div>`}
    <div class="stack gap-2 pad pt-4"><label class="field-label" for="d-amount">المبلغ</label>
      <div class="field"><input id="d-amount" inputmode="decimal" autocomplete="off" placeholder="0"><span class="muted">${cash(0, cur).replace("0", "").trim()}</span></div>
      ${settles && owed ? `<div class="chips"><button class="chip small" data-full>المبلغ كله ${cash(owed, cur)}</button></div>` : ""}</div>
    <div class="stack gap-2 pad pt-4" data-due style="${settles ? "display:none" : ""}"><label class="field-label" for="d-due">الموعد <span class="meta">اختياري</span></label>
      <div class="field"><input id="d-due" type="date"></div></div>
    <div class="stack gap-2 pad pt-4"><label class="field-label" for="d-note">ملاحظة <span class="meta">اختياري</span></label>
      <div class="field"><input id="d-note" autocomplete="off" maxlength="200"></div></div>
    <div class="pad pt-4"><div class="meta">لا يُحسب مصروفًا: مال ينتقل ويعود. ما يُشترى على الدفتر يُسجَّل من «مصروف جديد».</div></div>
    <div class="actions pt-4"><button class="btn btn-primary" data-save>تسجيل</button></div>`, (el) => {
    const $ = (s) => el.querySelector(s);
    wireChips(el, "kind", (v) => { d.kind = v; $("[data-due]").style.display = v === "repay" || v === "collect" ? "none" : ""; });
    $("#d-who")?.addEventListener("input", (e) => { d.name = e.target.value; });
    el.querySelectorAll("[data-name]").forEach((c) => c.addEventListener("click", () => { d.name = c.dataset.name; $("#d-who").value = d.name; }));
    $("#d-amount").addEventListener("input", (e) => { d.amount = typed(e.target.value); });
    $("[data-full]")?.addEventListener("click", () => { d.amount = String(owed); $("#d-amount").value = d.amount; });
    $("#d-due").addEventListener("change", (e) => { d.due = e.target.value; });
    $("#d-note").addEventListener("input", (e) => { d.note = e.target.value; });
    $("[data-save]").addEventListener("click", async (e) => {
      if (!who && !d.name.trim()) { $("#d-who").focus(); return toast("ناقص الاسم"); }
      if (!(Number(d.amount) > 0)) { $("#d-amount").focus(); return toast("ناقص المبلغ"); }
      e.target.classList.add("disabled");
      const body = { kind: d.kind, amount: Number(d.amount), currency: cur, note: d.note.trim(), on: f.today(), key: api.newKey() };
      if (who) body.party_id = who.id; else body.party_name = d.name.trim();
      if (d.due && (d.kind === "borrow" || d.kind === "lend")) body.due_on = d.due;
      try {
        const out = await api.send("POST", "/api/debts/entries", body);
        closeSheet();
        toast(out.queued ? "سُجّل، ويُرسل عند الاتصال" : `${KIND[d.kind][2]} ${cash(d.amount, cur)}`, async () => {
          if (out.queued) api.unqueue(body.key); else await api.send("DELETE", `/api/debts/entries/${out.entry.id}`);
          render();
        });
        render();
      } catch (err) { e.target.classList.remove("disabled"); toast(err.message); }
    });
  });
}

function changeSheet(e) {
  if (e.transaction_id) {
    return toast(e.kind === "borrow" ? "هذا مصروف على الدفتر، ويُعدَّل من المصاريف" : "هذه حركة في المصاريف، وتُعدَّل من هناك");
  }
  let amount = String(e.amount);
  sheet(`<div class="pad pt-4"><div class="title">${KIND[e.kind][2]} ${cash(e.amount, e.currency)}</div><div class="meta">${f.dayLabel(e.on)}${e.note ? ` · ${f.esc(e.note)}` : ""}</div></div>
    <div class="stack gap-2 pad pt-4"><label class="field-label" for="e-amount">المبلغ</label><div class="field"><input id="e-amount" inputmode="decimal" value="${amount}"></div></div>
    <div class="actions pt-5"><button class="btn btn-secondary" data-save>حفظ التعديل</button><button class="btn-quiet" data-remove>حذف هذه الحركة</button></div>`, (el) => {
    el.querySelector("#e-amount").addEventListener("input", (x) => { amount = typed(x.target.value); });
    el.querySelector("[data-save]").addEventListener("click", async () => {
      if (!(Number(amount) > 0)) return toast("ناقص المبلغ");
      try { await api.send("PATCH", `/api/debts/entries/${e.id}`, { amount: Number(amount) }); closeSheet(); toast("حُفظ التعديل"); render(); } catch (err) { toast(err.message); }
    });
    el.querySelector("[data-remove]").addEventListener("click", async () => {
      try {
        await api.send("DELETE", `/api/debts/entries/${e.id}`);
        closeSheet();
        toast("حُذفت الحركة", async () => {
          await api.send("POST", "/api/debts/entries", { party_id: e.party_id, kind: e.kind, amount: e.amount, currency: e.currency, on: e.on, due_on: e.due_on, note: e.note, key: api.newKey() });
          render();
        });
        render();
      } catch (err) { toast(err.message); }
    });
  });
}

function renameSheet() {
  const d = { name: party.name, kind: party.kind };
  sheet(`<div class="stack gap-2 pad pt-4"><label class="field-label" for="p-name">الاسم</label><div class="field"><input id="p-name" maxlength="40" value="${f.esc(d.name)}"></div>
    ${chips("pkind", [["shop", "محل"], ["person", "شخص"]], d.kind)}</div>
    <div class="actions pt-5"><button class="btn btn-secondary" data-save>حفظ</button></div>`, (el) => {
    el.querySelector("#p-name").addEventListener("input", (e) => { d.name = e.target.value; });
    wireChips(el, "pkind", (v) => { d.kind = v; });
    el.querySelector("[data-save]").addEventListener("click", async () => {
      if (!d.name.trim()) return toast("ناقص الاسم");
      try { await api.send("PATCH", `/api/debts/parties/${party.id}`, { name: d.name.trim(), kind: d.kind }); closeSheet(); render(); } catch (err) { toast(err.status === 409 ? "هذا الاسم مستعمل لحساب آخر" : err.message); }
    });
  });
}

export const debtActs = {
  "debt-new": () => entrySheet("borrow", null),
  "debt-add": (a) => entrySheet(a.dataset.kind, party),
  "debt-entry": (a) => changeSheet(party.entries.find((e) => e.id === Number(a.dataset.id))),
  "debt-rename": () => renameSheet(),
};
