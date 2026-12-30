// Settings: whether this is for a household or one person, the family's
// names, and the goal.

import * as api from "../../shared/js/api.js";
import * as f from "../../shared/js/fmt.js";
import { page, loading, toast, sheet, closeSheet, chips, wireChips, render, root } from "../../shared/js/ui.js";
import { BACK_ROW, home, loadHome, alone } from "./words.js";
import { GOALS } from "./dashboard.js";

export async function viewSettings() {
  loading("");
  const [, d] = await Promise.all([loadHome(), api.get("/api/dashboard").catch(() => null)]);
  page(`${BACK_ROW("الإعدادات", "#/home")}
    <div class="stack gap-2 pad pt-4"><div class="field-label">المصروف لمن؟</div>
      ${chips("mode", [["household", "لبيت"], ["alone", "لي وحدي"]], home.mode || "household")}
      <div class="meta">${alone() ? "لا يظهر شيء عن بيت أو أفراد." : "كل مصروف للبيت، أو لك، أو لشخص من العائلة."}</div></div>
    ${alone() ? "" : `<div class="stack gap-2 pad pt-6"><div class="field-label">أفراد العائلة</div>
      <div class="meta">الاسم فقط، ليُعرف لمن كان المصروف.</div>
      <div class="chips">${home.people.map((p) => `<button class="chip" data-act="person" data-id="${p.id}">${f.esc(p.name)}</button>`).join("")}<button class="chip dash" data-act="person">+ شخص</button></div></div>`}
    <div class="stack gap-2 pad pt-6"><div class="field-label">الأهم الآن</div>${chips("goal", [...GOALS, ["", "لا شيء محدد"]], d?.goal || "")}
      <div class="meta">يغيّر البطاقات التي تظهر في الرئيسية.</div></div>
    <div class="stack gap-2 pad pt-6"><div class="field-label">البيانات</div><div class="meta">كل شيء محفوظ على هذا الهاتف وحده. الصور لا تُحفظ ولا تُرسل: تُقرأ على الهاتف ثم تُنسى.</div></div>`, "");
  wireChips(root, "mode", async (mode) => {
    try { await api.send("PATCH", "/api/kitchen/household", { mode }); home.mode = mode; render(); } catch (err) { toast(err.message); }
  });
  wireChips(root, "goal", async (goal) => {
    try { await api.send("PUT", "/api/dashboard/goal", { goal: goal || null }); toast("حُفظ"); } catch (err) { toast(err.message); }
  });
}

// Add a name, or correct one everywhere it was used. `done(name)` when saved.
export function personSheet(person, done) {
  let name = person?.name || "";
  sheet(`<div class="stack gap-2 pad pt-4"><label class="field-label" for="w-name">${person ? "تصحيح الاسم" : "من؟"}</label>
    <div class="field"><input id="w-name" maxlength="40" autocomplete="off" value="${f.esc(name)}" placeholder="مثلًا: إسراء"></div></div>
    <div class="actions pt-5"><button class="btn btn-secondary" data-save>حفظ</button></div>`, (el) => {
    const input = el.querySelector("#w-name");
    input.addEventListener("input", (e) => { name = e.target.value; });
    input.focus();
    el.querySelector("[data-save]").addEventListener("click", async () => {
      name = name.trim();
      if (!name) return toast("ناقص الاسم");
      try {
        const out = person ? await api.send("PATCH", `/api/people/${person.id}`, { name }) : await api.send("POST", "/api/people", { name });
        if (!person && !home.people.some((p) => p.name === name)) home.people.push({ id: out.id, name });
        closeSheet();
        done(name);
      } catch (err) { toast(err.status === 409 ? "هذا الاسم موجود" : err.message); }
    });
  });
}

export const settingsActs = {
  person: (a) => personSheet(home.people.find((p) => p.id === Number(a.dataset.id)), () => render()),
};
