// Formatting: quantities, money, dates. Arabic text, Western digits (as on
// receipts and statements in Gaza).

const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function trim(n) {
  return Number(n.toFixed(n < 10 ? 2 : 1)).toString();
}

// 1500 g -> "1.5 كغ"; 250 ml -> "250 مل"; 30 piece -> "30 حبة".
export function qty(quantity, unit) {
  const q = Number(quantity) || 0;
  switch (unit) {
    case "g":
      return q >= 1000 ? `${trim(q / 1000)} كغ` : `${trim(q)} غ`;
    case "ml":
      return q >= 1000 ? `${trim(q / 1000)} لتر` : `${trim(q)} مل`;
    case "bunch":
      return `${trim(q)} ربطة`;
    default:
      return `${trim(q)} حبة`;
  }
}

// A sensible step for a quantity stepper.
export function step(unit, quantity) {
  if (unit === "g" || unit === "ml") return quantity >= 2000 ? 500 : 250;
  return 1;
}

export function money(n) {
  const v = Math.abs(Number(n) || 0);
  return `₪${v >= 10 ? Math.round(v) : Number(v.toFixed(1))}`;
}

// A range reads right to left in Arabic: "₪24 إلى ₪31".
export function moneyRange(low, high) {
  if (Math.round(low) === Math.round(high)) return money(low);
  return `${money(low)} <span class="unit">إلى</span> ${money(high)}`;
}

export function iso(d) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}

export function today() {
  return iso(new Date());
}

export function addDays(isoDate, n) {
  const d = new Date(isoDate + "T12:00:00");
  d.setDate(d.getDate() + n);
  return iso(d);
}

// The week starts on Saturday, as the working week does in Gaza.
export function weekStart(isoDate = today()) {
  const d = new Date(isoDate + "T12:00:00");
  const back = (d.getDay() + 1) % 7; // Sat=0 … Fri=6
  return addDays(isoDate, -back);
}

export function dayName(isoDate) {
  return DAYS[new Date(isoDate + "T12:00:00").getDay()];
}

export function dayMonth(isoDate) {
  const [, m, d] = isoDate.split("-");
  return `${Number(d)}/${Number(m)}`;
}

export function daysWord(n) {
  n = Math.max(0, Math.round(n));
  if (n === 0) return "أقل من يوم";
  if (n === 1) return "يوم";
  if (n === 2) return "يومان";
  if (n <= 10) return `${n} أيام`;
  return `${n} يومًا`;
}

// An exact amount for a record: ₪12.5, ₪1,240.
// An Arabic count: «حركة واحدة»، «حركتان»، «3 حركات»، «11 حركة».
export function count(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}

export function exact(n) {
  const v = Math.abs(Number(n) || 0);
  return `₪${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

// Month names as they are said in Palestine.
const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];

export function monthKey(isoDate = today()) {
  return isoDate.slice(0, 7);
}

export function monthName(key) {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function shiftMonth(key, n) {
  let [y, m] = key.split("-").map(Number);
  m += n;
  while (m < 1) { m += 12; y -= 1; }
  while (m > 12) { m -= 12; y += 1; }
  return `${y}-${String(m).padStart(2, "0")}`;
}

// "اليوم", "أمس", or "الأحد 7/12".
export function dayLabel(isoDate) {
  if (isoDate === today()) return "اليوم";
  if (isoDate === addDays(today(), -1)) return "أمس";
  return `${dayName(isoDate)} ${dayMonth(isoDate)}`;
}
