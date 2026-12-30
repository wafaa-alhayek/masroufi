// The questions, one at a time, the answer that settles most first
// (/api/questions orders them). Each kind is worded here from its params.

import * as api from "../../shared/js/api.js";
import * as f from "../../shared/js/fmt.js";
import { page, loading, toast, chips, wireChips, render, root } from "../../shared/js/ui.js";
import { CAT, BACK_ROW, cash, sourceName } from "./words.js";

const skipped = new Set(); // «لاحقًا», until the app is opened again
const times = (n) => f.count(n, "مرة واحدة", "مرتين", "مرات", "مرة");

function worded(q) {
  const p = q.params;
  switch (q.kind) {
    case "transfer": return { title: "هل هذا تحويل بين حساباتك؟", body: `خرج ${cash(p.amount, p.currency)} من ${sourceName(p.out_source)}، ودخل المبلغ نفسه إلى ${sourceName(p.in_source)}${p.days_apart ? ` بعد ${f.daysWord(p.days_apart)}` : " في اليوم نفسه"}.`, yes: "نعم، تحويل", no: "لا، حركتان مختلفتان" };
    case "debt_payment": return { title: `هل هذا سداد لـ${f.esc(p.party_name)}؟`, body: `دُفع ${cash(p.amount, p.currency)} ${f.dayLabel(p.booked_on)}، وعلينا له ${cash(p.owed, p.currency)}.`, yes: "نعم، سداد", no: "لا، مصروف عادي" };
    case "pattern": return p.by_amount_only
      ? { title: `ما هذا المبلغ: ${cash(p.amount, p.currency)}؟`, body: `تكرّر ${times(p.occurrences)}، كل ${f.daysWord(p.median_gap_days || 1)} تقريبًا، ولا وصف له.` }
      : { title: `«${f.esc(p.note_key)}»`, body: `${cash(p.amount, p.currency)}، تكرّر ${times(p.occurrences)}. ما تصنيفه؟` };
    case "vendor": return { title: `«${f.esc(p.vendor_name)}»`, body: `${f.count(q.settles, "حركة واحدة", "حركتان", "حركات", "حركة")} من هذا المكان${p.total ? `، مجموعها ${f.exact(p.total)}` : ""}. ما تصنيفه؟` };
    default: return { title: `«${f.esc(p.note)}»`, body: `${cash(p.amount, p.currency)} ${f.dayLabel(p.booked_on)}. ما تصنيفه؟` };
  }
}

async function answer(q, choice) {
  const p = q.params;
  if (choice === "no") return api.send("POST", "/api/questions/dismiss", { key: q.key });
  if (q.kind === "transfer") return api.send("POST", "/api/transfers/link", { out_id: p.out_id, in_id: p.in_id });
  if (q.kind === "debt_payment") return api.send("POST", "/api/questions/debt-payment", { transaction_id: p.transaction_id, party_id: p.party_id });
  if (q.kind === "pattern") return api.send("POST", "/api/patterns/confirm", { note_key: p.note_key, amount: p.amount, currency: p.currency, category: choice });
  if (q.kind === "vendor") return api.send("POST", `/api/vendors/${p.vendor_id}/confirm`, { category: choice });
  return api.send("PATCH", `/api/transactions/${p.transaction_id}/category`, { category: choice });
}

export async function viewQuestions() {
  loading("home");
  const { questions } = await api.get("/api/questions");
  const left = questions.filter((q) => !skipped.has(q.key));
  const q = left[0];
  if (!q) {
    return page(`${BACK_ROW("أسئلة قليلة", "#/home")}<div class="empty" style="padding-top:64px"><div class="title">${questions.length ? "الباقي مؤجَّل" : "لا أسئلة"}</div>
      <div class="meta">${questions.length ? "تعود الأسئلة المؤجَّلة حين يُفتح التطبيق من جديد." : "كل الحركات معروفة."}</div><button class="btn-quiet" data-go="#/expenses">عرض المصاريف</button></div>`, "home");
  }
  const w = worded(q);
  const guess = q.params.guess && q.params.guess !== "other" && CAT[q.params.guess] ? q.params.guess : "";
  const cats = Object.keys(CAT).filter((k) => k !== guess);
  page(`${BACK_ROW("أسئلة قليلة", "#/home")}
    <div class="pad stack gap-2 pt-4"><div class="meta">${f.count(left.length, "سؤال أخير", "سؤالان", "أسئلة", "سؤالًا")}${q.settles > 1 ? ` · هذا الجواب يكفي لـ${f.count(q.settles, "حركة", "حركتين", "حركات", "حركة")}` : ""}</div>
      <div class="heading">${w.title}</div><div class="body muted">${w.body}</div></div>
    ${w.yes ? "" : `<div class="stack gap-2 pad pt-5">${chips("answer", [...(guess ? [[guess, `${CAT[guess]}، غالبًا`]] : []), ...cats.map((k) => [k, CAT[k]])], "")}</div>`}`, "",
  `<div class="actions">${w.yes ? `<button class="btn btn-primary" data-answer="yes">${w.yes}</button><button class="btn btn-secondary" data-answer="no">${w.no}</button>` : ""}
    <button class="btn-quiet" data-later>لاحقًا</button></div>`);

  const go = async (choice) => {
    try {
      const out = await answer(q, choice);
      if (out.queued) skipped.add(q.key);
      const n = out.also_settled ?? out.settled ?? 0;
      toast(out.queued ? "حُفظ الجواب، ويُرسل عند الاتصال" : n > 1 ? `حُلّت ${f.count(n, "حركة", "حركتان", "حركات", "حركة")}` : "حُفظ الجواب");
      render();
    } catch (err) { toast(err.message); }
  };
  wireChips(root, "answer", go);
  root.querySelectorAll("[data-answer]").forEach((b) => b.addEventListener("click", () => go(b.dataset.answer)));
  root.querySelector("[data-later]").addEventListener("click", () => { skipped.add(q.key); render(); });
}
