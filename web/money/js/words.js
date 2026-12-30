// Words and small pieces every money screen uses: categories, how it was
// paid, who it was for, and amounts in the currency they were in.

import * as api from "../../shared/js/api.js";
import * as f from "../../shared/js/fmt.js";
import { ICON, recall, remember } from "../../shared/js/ui.js";

// The backend's categories, in the words a household uses.
export const CAT = {
  groceries: "طعام وبقالة", water: "مياه", cooking_gas: "غاز الطبخ", power_fuel: "كهرباء ووقود",
  transport: "مواصلات", housing: "سكن", health: "صحة ودواء", communication: "اتصالات وإنترنت",
  education: "تعليم", clothing: "ملابس", debt_repayment: "سداد دين", transfer_in: "دخل وحوالات",
  transfer_out: "حوالة لشخص", charity: "صدقة وزكاة", cash_withdrawal: "سحب نقدي",
  fees: "رسوم وعمولات", other: "أخرى",
};
// Shown first when recording: what a Gaza household pays for most days.
export const COMMON = ["groceries", "water", "cooking_gas", "power_fuel", "transport", "health", "communication"];
// Money that only moves cannot have a budget.
export const BUDGETABLE = Object.keys(CAT).filter((k) => !["debt_repayment", "transfer_in", "transfer_out", "cash_withdrawal"].includes(k));
export const SOURCES = [["cash", "نقدًا"], ["jawwalpay", "جوال باي"], ["palpay", "بال باي"], ["bop", "بنك فلسطين"]];
export const sourceName = (slug) => (SOURCES.find(([k]) => k === slug) || ["", "حساب آخر"])[1];
export const catName = (t) => (t.category === "other" && t.category_label) ? t.category_label : (CAT[t.category] || "");

const SIGNS = { ILS: "₪", USD: "$", JOD: "د.أ", EGP: "ج.م" };
// An amount in its own currency: ₪12.5, $20, 15 د.أ.
export function cash(n, currency = "ILS") {
  if (currency === "ILS") return f.exact(n);
  const v = Math.abs(Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return currency === "USD" ? `$${v}` : `${v} ${SIGNS[currency] || currency}`;
}
// Several currencies on one line: «₪120 و15 د.أ».
export const cashes = (byCurrency) =>
  Object.entries(byCurrency).filter(([, v]) => v).map(([c, v]) => cash(v, c)).join(" و") || "₪0";

export const typed = (value) => value.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace("٫", ".").replace(/[^\d.]/g, "");

export const NEXT = ICON.back.replace("M9 6l6 6-6 6", "M15 6l-6 6 6 6").replace("<svg", '<svg class="ic lg"');
export const BACK_ROW = (title, back) => `<div class="header"><button class="icon-btn" data-go="${back}" aria-label="رجوع">${ICON.back}</button>
  <div class="title">${title}</div><div style="width:44px"></div></div>`;

// «بيت» or «لنفسه», and the people in it. Kept on the phone so a screen can
// draw before (or without) an answer from the server.
export const home = recall("home", { mode: null, people: [] });
export async function loadHome() {
  try {
    const [h, p] = await Promise.all([api.get("/api/kitchen/household"), api.get("/api/people")]);
    home.mode = h.mode;
    home.people = p;
    remember("home", home);
  } catch {}
  return home;
}
export const alone = () => home.mode === "alone";

// «لمين؟»: the house (the default), oneself, or someone in the family.
export const whomOptions = (current) => {
  const names = home.people.map((p) => p.name);
  if (current && current !== "__me" && !names.includes(current)) names.unshift(current);
  return [["", "للبيت"], ["__me", "لي"], ...names.map((n) => [n, n]), ["__new", "+ شخص"]];
};
export const whomBody = (whom) => ({ personal: whom === "__me", for_whom: whom === "__me" ? "" : whom || "" });
export const whomOf = (t) => (t.personal ? "__me" : t.for_whom || "");
