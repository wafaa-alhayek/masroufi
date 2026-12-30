// A photo of a receipt: read on the phone, matched to items by the backend
// (which also learns their prices), then recorded as one expense.

import * as api from "../../shared/js/api.js";
import * as f from "../../shared/js/fmt.js";
import { root, banner, page, loading, placeToast, toast, sheet, closeSheet, render, remember, recall } from "../../shared/js/ui.js";
import { BACK_ROW, cash, typed } from "./words.js";
import { readPicture, readMessage } from "./read.js";

let fill = () => {}; // set by money.js: opens «مصروف جديد» filled in
export const onFill = (fn) => { fill = fn; };

const st = { busy: false, progress: 0, error: "" };
let receipt = null;
const recorded = () => recall("receipts-recorded", []);
export function markRecorded(id) { if (id) remember("receipts-recorded", [id, ...recorded()].slice(0, 200)); }

export async function viewReceipts() {
  let list = [];
  if (!st.busy) list = await api.get("/api/receipts?limit=20").catch(() => []);
  const t = root.querySelector(".toast");
  const body = st.busy
    ? `<div class="empty"><div class="title">تُقرأ الصورة على الهاتف…</div><div class="meter" style="width:200px"><i data-bar style="width:${Math.round(st.progress * 100)}%"></i></div>
        <div class="meta">قد تأخذ دقيقة على هاتف قديم. لا تُرسل الصورة ولا تُحفظ.</div></div>`
    : `<div class="pad stack gap-3 pt-4">
        <label class="card outline" style="cursor:pointer"><div class="label">تصوير فاتورة</div><div class="meta">ورقة مستوية، وضوء جيد، والأسعار كلها ظاهرة</div>
          <input type="file" accept="image/*" capture="environment" data-photo class="offscreen"></label>
        <label class="card" style="cursor:pointer"><div class="label">صورة من الهاتف</div><div class="meta">فاتورة، أو لقطة شاشة لدفعة من المحفظة</div>
          <input type="file" accept="image/*" data-photo class="offscreen"></label>
        ${st.error ? `<div class="body attn" role="alert">${f.esc(st.error)}</div>` : ""}</div>
      ${list.length ? `<div class="pad pt-6"><div class="meta strong">فواتير سابقة</div><div class="list">${list.map((r) => `<button class="row" data-go="#/receipts/${r.id}" style="width:100%">
        <div class="row-main" style="text-align:start"><div class="row-title">${f.esc(r.shop || "فاتورة")}</div><div class="row-meta">${[f.dayLabel(r.bought_on), recorded().includes(r.id) ? "سُجّلت مصروفًا" : "", r.waiting ? `<span class="attn">${f.count(r.waiting, "سطر يسأل", "سطران يسألان", "أسطر تسأل", "سطرًا يسأل")}</span>` : ""].filter(Boolean).join(" · ")}</div></div>
        <div class="row-end wide num">${cash(r.total ?? r.lines_total, r.currency)}</div></button>`).join("")}</div></div>` : ""}`;
  root.innerHTML = `${banner()}${BACK_ROW("الفواتير", "#/add")}<div class="scroll">${body}</div>`;
  placeToast(t);
  root.querySelectorAll("[data-photo]").forEach((i) => i.addEventListener("change", (e) => { if (e.target.files[0]) take(e.target.files[0]); }));
}

async function take(file) {
  Object.assign(st, { busy: true, progress: 0, error: "" });
  viewReceipts();
  let to = null;
  try {
    const text = await readPicture(file, (p) => {
      st.progress = p;
      const bar = root.querySelector("[data-bar]");
      if (bar) bar.style.width = `${Math.round(p * 100)}%`;
    });
    if (!text.trim()) throw new Error("empty");
    try {
      const r = await api.send("POST", "/api/receipts", { text, captured_on: f.today(), key: api.newKey() });
      if (r.queued) toast("قُرئت الفاتورة، وتُطابق عند الاتصال"); else to = `#/receipts/${r.id}`;
    } catch (err) {
      if (err.status !== 422) throw err;
      // Not a receipt. A screenshot of one wallet payment reads as a message.
      const m = readMessage(text);
      if (!m) throw new Error("no lines");
      st.busy = false;
      return fill({ ...m, from: "message" });
    }
  } catch (err) {
    console.warn("receipt", err.message);
    st.error = err.message === "not an image" ? "هذا الملف ليس صورة." : "لم تُقرأ أسعار في هذه الصورة. تساعد صورة أقرب، والورقة مستوية ومضاءة، أو يُكتب المبلغ باليد.";
  }
  st.busy = false;
  if (to) location.hash = to; else if (location.hash === "#/receipts") viewReceipts();
}

export async function viewReceipt(id) {
  loading("");
  receipt = await api.get(`/api/receipts/${id}`);
  const r = receipt;
  const total = r.total ?? r.lines_total;
  const line = (l) => {
    const asks = l.state === "ask" || l.state === "unmatched";
    const meta = l.item ? `${f.esc(l.item.name_ar)}${l.quantity ? ` · ${f.qty(l.quantity, l.item.unit)}` : l.problem === "no_quantity" ? ' · <span class="attn">كم الكمية؟</span>' : ""}`
      : asks ? `<span class="attn">${l.state === "ask" ? "ما هذا الصنف؟" : "صنف غير معروف"}</span>` : "ليس صنفًا";
    return `<button class="row" data-act="r-line" data-id="${l.id}" style="width:100%"><div class="row-main" style="text-align:start"><div class="row-title">${f.esc(l.text)}</div><div class="row-meta">${meta}</div></div>
      <div class="row-end wide num">${cash(l.amount, r.currency)}</div></button>`;
  };
  page(`${BACK_ROW(f.esc(r.shop || "فاتورة"), "#/receipts")}
    <div class="pad stack gap-1 pt-4"><div class="amount num" style="font-size:48px;line-height:56px">${cash(total, r.currency)}</div>
      <div class="meta">${f.dayLabel(r.bought_on)}${r.date_from === "receipt" ? "" : " · لا تاريخ مقروءًا على الفاتورة"}</div>
      ${r.adds_up === false ? `<div class="body attn">مجموع الأسطر ${cash(r.lines_total, r.currency)}، ولا يساوي المجموع المطبوع. ربما فات سطر أو قُرئ رقم خطأ.</div>` : ""}</div>
    <div class="pad pt-4"><div class="list">${r.lines.map(line).join("")}</div></div>
    <div class="pad pt-2"><div class="meta">${r.priced ? `${f.count(r.priced, "سعر واحد أُضيف", "سعران أُضيفا", "أسعار أُضيفت", "سعرًا أُضيف")} إلى أسعار المطبخ. ` : ""}الضغط على سطر يصحّح الصنف.</div></div>`, "",
  recorded().includes(r.id) ? "" : `<div class="actions"><button class="btn btn-primary" data-act="r-record">تسجيلها مصروفًا ${cash(total, r.currency)}</button></div>`);
}

let items = null;
async function lineSheet(l) {
  if (!items) items = await api.get("/api/kitchen/items").catch(() => []);
  const d = { item: l.item || l.candidates[0] || null, qty: l.quantity ? String(l.quantity) : "" };
  const offers = [...(l.item ? [l.item] : []), ...l.candidates].filter((c, i, a) => a.findIndex((x) => x.item_id === c.item_id) === i).slice(0, 5);
  const unit = () => ({ g: "غ", ml: "مل", bunch: "ربطة" })[d.item?.unit] || "حبة";
  sheet(`<div class="pad pt-4"><div class="title">${f.esc(l.text)}</div><div class="meta">${cash(l.amount, receipt.currency)}</div></div>
    <div class="stack gap-2 pad pt-4"><div class="field-label">ما هذا الصنف؟</div><div class="chips" data-offers></div>
      <div class="field"><input data-find autocomplete="off" placeholder="بحث عن صنف آخر"></div></div>
    <div class="stack gap-2 pad pt-4"><label class="field-label" for="l-qty">الكمية <span class="meta">لحساب سعر الوحدة</span></label>
      <div class="field"><input id="l-qty" inputmode="decimal" value="${d.qty}"><span class="muted" data-unit></span></div></div>
    <div class="actions pt-5"><button class="btn btn-secondary" data-save>حفظ</button><button class="btn-quiet" data-none>ليس صنفًا يُشترى</button></div>`, (el) => {
    const box = el.querySelector("[data-offers]");
    const draw = (list) => {
      box.innerHTML = list.map((c) => `<button class="chip${d.item?.item_id === c.item_id ? " on" : ""}" data-item="${c.item_id}">${f.esc(c.name_ar)}</button>`).join("");
      el.querySelector("[data-unit]").textContent = unit();
    };
    let shown = offers;
    draw(shown);
    box.addEventListener("click", (e) => {
      const c = e.target.closest("[data-item]");
      if (!c) return;
      d.item = shown.find((x) => x.item_id === Number(c.dataset.item));
      draw(shown);
    });
    el.querySelector("[data-find]").addEventListener("input", (e) => {
      const q = e.target.value.trim();
      shown = q ? items.filter((i) => i.name_ar.includes(q)).slice(0, 8).map((i) => ({ item_id: i.id, name_ar: i.name_ar, unit: i.unit })) : offers;
      draw(shown);
    });
    el.querySelector("#l-qty").addEventListener("input", (e) => { d.qty = typed(e.target.value); });
    const save = async (body) => {
      try { await api.send("PUT", `/api/receipts/${receipt.id}/lines/${l.id}`, { ...body, key: api.newKey() }); closeSheet(); render(); } catch (err) { toast(err.message); }
    };
    el.querySelector("[data-save]").addEventListener("click", () => {
      if (!d.item) return toast("اختيار صنف أولًا");
      save({ item_id: d.item.item_id, quantity: Number(d.qty) > 0 ? Number(d.qty) : null });
    });
    el.querySelector("[data-none]").addEventListener("click", () => save({ item_id: null }));
  });
}

export const receiptActs = {
  "r-line": (a) => lineSheet(receipt.lines.find((l) => l.id === Number(a.dataset.id))),
  "r-record": () => {
    const r = receipt;
    const food = r.lines.filter((l) => l.item).length * 2 >= r.lines.length;
    fill({ amount: String(r.total ?? r.lines_total), currency: r.currency, kind: "out", note: r.shop || "فاتورة", on: r.bought_on, category: food ? "groceries" : "", receipt: r.id, from: "receipt" });
  },
};
