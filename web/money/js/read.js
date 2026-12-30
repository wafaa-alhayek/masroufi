// Reading a picture or a message on the phone itself. Nothing is uploaded:
// the photo is read here (web/vendor/ocr, Arabic and English), and only the
// text of a receipt goes to the app's own backend.

import * as f from "../../shared/js/fmt.js";

const OCR = new URL("../../vendor/ocr/", import.meta.url).href;

// A phone photo is far bigger than reading needs, and big ones run old phones
// out of memory. Grey helps faded thermal paper.
async function prepare(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("not an image")); img.src = url; });
    const scale = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const g = c.getContext("2d");
    g.filter = "grayscale(1) contrast(1.15)";
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

// The text in a picture. `progress` gets 0 to 1.
export async function readPicture(file, progress = () => {}) {
  const canvas = await prepare(file);
  const { default: Tesseract } = await import("../../vendor/ocr/tesseract.esm.min.js");
  const worker = await Tesseract.createWorker(["ara", "eng"], 1, {
    workerPath: `${OCR}worker.min.js`, corePath: `${OCR}tesseract-core-lstm.wasm.js`, langPath: OCR.replace(/\/$/, ""),
    workerBlobURL: false,
    logger: (m) => { if (m.status === "recognizing text") progress(m.progress); },
  });
  try {
    // One block of lines, as a receipt is printed.
    await worker.setParameters({ tessedit_pageseg_mode: "6" });
    return (await worker.recognize(canvas)).data.text;
  } finally { await worker.terminate(); }
}

const digits = (s) => s.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/٫/g, ".").replace(/٬/g, ",");
const CUR = [["ILS", "₪|شيكل|شيقل|شاقل|ils|nis"], ["JOD", "دينار|د\\.أ|jod"], ["USD", "دولار|\\$|usd"]];
const ANY = CUR.map(([, w]) => w).join("|");

// What a wallet or bank message says: amount, who, which wallet, in or out.
// The real wording varies, so it only ever fills in the screen, which the
// person checks before saving. Null when there is no amount in it.
export function readMessage(raw) {
  const text = digits(raw).replace(/[\u200e\u200f\u202a-\u202e]/g, "").replace(/\s+/g, " ").trim();
  const amounts = [...text.matchAll(new RegExp(`(?:(${ANY})\\s*)?(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${ANY})?`, "gi"))]
    .filter((m) => (m[1] || m[3]) && !/(رصيد|balance)[^\d]{0,20}$/i.test(text.slice(0, m.index)));
  if (!amounts.length) return null;
  const m = amounts[0];
  const word = (m[3] || m[1]).toLowerCase();
  const currency = CUR.find(([, w]) => new RegExp(`^(?:${w})$`, "i").test(word))[0];
  const incoming = /(استلم|استلام|وصلك|وارد|إيداع|ايداع|إلى حسابك|الى حسابك|received)/i.test(text);
  const stop = "(?=\\s+(?:عبر|بتاريخ|بنجاح|من حساب|رقم|بقيمة|بمبلغ|بواسطة|الرصيد|رصيد|في تاريخ|on|via)|[.،,:;\\n]|\\s\\d|$)";
  const who = text.match(new RegExp(`(?:^|\\s)(?:${incoming ? "من|from" : "إلى|الى|لصالح|لدى|to|at"})\\s+(.+?)${stop}`, "i"));
  const day = text.match(/(\d{1,2})[/-](\d{1,2})[/-](20\d{2})/) || text.match(/(20\d{2})-(\d{2})-(\d{2})/);
  let on = "";
  if (day) {
    const [y, mo, d] = day[1].length === 4 ? [day[1], day[2], day[3]] : [day[3], day[2], day[1]];
    const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
    if (!isNaN(new Date(`${iso}T12:00:00`)) && iso <= f.today()) on = iso;
  }
  return {
    amount: m[2].replace(/,/g, ""), currency, kind: incoming ? "in" : "out", on,
    note: who ? who[1].trim().slice(0, 80) : "",
    source: /(جوال ?باي|jawwal ?pay)/i.test(text) ? "jawwalpay" : /(بال ?باي|pal ?pay)/i.test(text) ? "palpay" : /(بنك فلسطين|bank of palestine|\bbop\b)/i.test(text) ? "bop" : "",
  };
}
