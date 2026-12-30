// What both apps share: the screen frame, toasts, sheets, chips, the router
// and offline handling. «مصروفي» (money) and «مطبخي» (kitchen) are two
// installable apps on one origin, so they also share the household, the
// offline queue and everything remembered on the phone.

import * as api from "./api.js";
import * as f from "./fmt.js";

export const root = document.getElementById("app");

// Old WebViews (before Chrome 84) ignore `gap` in flex rows and columns, and
// @supports says they know it, so it is measured. See css/compat.css.
(() => {
  const box = document.createElement("div");
  box.style.cssText = "display:flex;flex-direction:column;row-gap:1px;position:absolute";
  box.innerHTML = "<i></i><i></i>";
  document.body.appendChild(box);
  if (box.scrollHeight !== 1) document.documentElement.classList.add("no-gap");
  box.remove();
})();

// ---------------------------------------------------------------- helpers --

export const ICON = {
  back: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  tick: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7"/></svg>',
  warn: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 8v5M12 16.5v.5"/><circle cx="12" cy="12" r="9"/></svg>',
  offline: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 4-2.4M19 13a10 10 0 0 0-2.3-1.6M2 8.8a15 15 0 0 1 4.3-2.6M22 8.8A15 15 0 0 0 11 5"/></svg>',
};

// Each app sets its own tabs: [key, href, label, svg path], or ["add", href, label].
// An href starting with "/" opens the sister app.
let TABS = [];
export function setTabs(tabs) { TABS = tabs; }

export function tabbar(active) {
  if (!TABS.length) return "";
  return `<nav class="tabbar">${TABS.map((t) =>
    t[0] === "add"
      ? `<button class="tab-add" data-go="${t[1]}" aria-label="${t[2]}"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>`
      : `<button class="tab${t[0] === active ? " on" : ""}" data-go="${t[1]}"><svg viewBox="0 0 24 24">${t[3]}</svg>${t[2]}</button>`
  ).join("")}</nav>`;
}

export function banner() {
  const n = api.queued().length;
  // Only what is actually waiting. Offline with nothing waiting is not news:
  // in the APK everything is saved on the phone either way.
  if (!n) return "";
  const text = navigator.onLine ? "يُرسل ما سُجّل بدون اتصال…" : "بدون اتصال. كل ما يُسجَّل محفوظ ويُرسل لاحقًا.";
  return `<div class="banner">${ICON.offline}<div class="grow">${text}</div>${n ? `<div class="strong num">${n} بالانتظار</div>` : ""}</div>`;
}

// Redraws the screen. A toast survives the redraw: it usually reports the
// action that caused it.
export function page(body, tab, after = "") {
  const t = root.querySelector(".toast");
  root.innerHTML = `${banner()}<div class="scroll">${body}</div>${after}${tab ? tabbar(tab) : ""}`;
  placeToast(t);
}

export function loading(tab) {
  page('<div class="loading">جارٍ التحميل…</div>', tab);
}

export function failed(err, tab) {
  page(`<div class="empty">${ICON.warn}<div class="title">تعذّر التحميل</div>
    <div class="meta">${err.status ? f.esc(err.message) : "تعذّر الوصول، ولم تُحفظ نسخة من هذه الشاشة بعد."}</div>
    <button class="btn-quiet" data-act="reload">إعادة المحاولة</button></div>`, tab);
}

// A toast sits just above whatever is at the bottom: the tab bar, or a
// screen's own buttons, so it never covers the button that was just tapped.
export function placeToast(el) {
  if (!el) return;
  if (!el.isConnected) root.appendChild(el);
  // Room to scroll the last control out from under it.
  const scroll = root.querySelector(".scroll");
  if (scroll) scroll.style.paddingBottom = "88px";
  const bars = [...root.querySelectorAll(".scroll ~ .actions, .tabbar")];
  if (!bars.length) { el.style.bottom = ""; return; }
  const top = Math.min(...bars.map((b) => b.getBoundingClientRect().top));
  el.style.bottom = `${root.getBoundingClientRect().bottom - top + 12}px`;
}

let toastTimer;
// `undo`, when given, adds «تراجع» and runs it on tap. A toast with an undo
// stays longer, because reading it and deciding takes longer.
export function toast(text, undo) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.innerHTML = `<span>${f.esc(text)}</span>${undo ? '<b role="button" tabindex="0">تراجع</b>' : ""}`;
  if (undo) {
    el.querySelector("b").addEventListener("click", async () => {
      el.remove();
      try { await undo(); } catch (err) { toast(err.message); }
    });
  }
  placeToast(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), undo ? 7000 : 3500);
}

// A bottom sheet. `mount` wires its controls; tapping the scrim closes it.
export function sheet(html, mount) {
  closeSheet();
  document.querySelector(".toast")?.remove(); // it would cover the form
  const scrim = document.createElement("div");
  scrim.className = "scrim";
  scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="stack" style="padding:10px 20px 0"><div class="grabber"></div></div>${html}</div>`;
  scrim.addEventListener("click", (e) => { if (e.target === scrim) closeSheet(); });
  root.appendChild(scrim);
  mount?.(scrim.querySelector(".sheet"));
}

export function closeSheet() {
  root.querySelector(".scrim")?.remove();
}

export function chips(name, options, selected) {
  return `<div class="chips" data-chips="${name}">${options.map(([value, label]) =>
    `<button class="chip${value === selected ? " on" : ""}" data-value="${f.esc(value)}">${f.esc(label)}</button>`).join("")}</div>`;
}

export function wireChips(el, name, onChange) {
  el.querySelector(`[data-chips="${name}"]`)?.addEventListener("click", (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    el.querySelectorAll(`[data-chips="${name}"] .chip`).forEach((x) => x.classList.toggle("on", x === c));
    onChange(c.dataset.value);
  });
}

export const remember = (k, v) => localStorage.setItem("masroufi." + k, JSON.stringify(v));
export const recall = (k, d) => JSON.parse(localStorage.getItem("masroufi." + k) || JSON.stringify(d));

// ------------------------------------------------------------------ setup --

export const ONBOARDED = "masroufi.onboarded";

// Has this household already set the app up, on another phone or before the
// onboarding existed? Then do not ask again.
export async function needsStart() {
  if (localStorage.getItem(ONBOARDED)) return false;
  try {
    const [plan, stock] = await Promise.all([
      api.get(`/api/kitchen/plan?week_start=${f.weekStart()}`),
      api.get("/api/pantry/stock"),
    ]);
    if (plan.length || stock.items.length) {
      localStorage.setItem(ONBOARDED, "1");
      return false;
    }
  } catch {}
  return true;
}

// ----------------------------------------------------------------- router --

let app = null;

// Draw the screen for the current hash.
export async function render() {
  const route = location.hash || app.home;
  if (app.before && (await app.before(route))) return;
  const view = app.routes[route] || app.fallback?.(route) || app.routes[app.home];
  try {
    await view();
  } catch (err) {
    console.error(err);
    failed(err, app.tabFor?.(route) || "");
  }
}

// Start an app: `routes` maps a hash to a view, `acts` maps a data-act name to
// a handler (element, event). `before(route)` may redirect and return true.
export function startApp(options) {
  app = options;
  root.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) {
      const to = go.dataset.go;
      if (to.startsWith("/")) location.href = to; // the sister app
      else location.hash = to;
      return;
    }
    const a = e.target.closest("[data-act]");
    if (!a) return;
    if (a.dataset.act === "reload") return render();
    app.acts?.[a.dataset.act]?.(a, e);
  });
  window.addEventListener("hashchange", () => { api.newScreen(); closeSheet(); render(); });
  window.addEventListener("online", async () => { await api.flush(); render(); });
  window.addEventListener("offline", () => render());
  api.onQueueChange(() => {
    const b = root.querySelector(".banner");
    if (b && !api.queued().length) b.remove();
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
  const theme = new URLSearchParams(location.search).get("theme")
    || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.setAttribute("data-theme", theme);
  api.flush().finally(render);
}
