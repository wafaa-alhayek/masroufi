// Talking to the Masroufi API, with an offline queue.
//
// Reads go to the network and fall back to the service worker's cache.
// Writes carry a key made when the person taps, so a write that is queued
// offline and replayed later is recorded once (the server deduplicates on it).

const QUEUE = "masroufi.queue";
const listeners = new Set();

export function newKey() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

export function queued() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE) || "[]");
  } catch {
    return [];
  }
}

function save(queue) {
  localStorage.setItem(QUEUE, JSON.stringify(queue));
  listeners.forEach((fn) => fn(queue));
}

export function onQueueChange(fn) {
  listeners.add(fn);
}

// Which screen is asking. A read answered after the person has moved on never
// comes back, so a slow screen cannot draw itself over the one now open.
let screen = 0;
export function newScreen() { screen += 1; }

export async function get(path) {
  const asked = screen;
  const gone = () => asked !== screen;
  try {
    const out = await read(path);
    return gone() ? new Promise(() => {}) : out;
  } catch (err) {
    if (gone()) return new Promise(() => {});
    throw err;
  }
}

async function read(path) {
  const res = await fetch(path, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    const err = new Error(`${res.status} ${path}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function request(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = "";
    try {
      detail = (await res.json()).detail;
    } catch {}
    const err = new Error(typeof detail === "string" ? detail : `${res.status}`);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return {};
  return res.json();
}

// Take a write back out of the offline queue before it is sent: the undo for
// something recorded offline. Matches on the key the write was made with.
export function unqueue(key) {
  const queue = queued();
  const left = queue.filter((q) => q.body?.key !== key);
  if (left.length === queue.length) return false;
  save(left);
  return true;
}

// A write. When the server cannot be reached it is queued and
// { queued: true } comes back. A refusal from the server (4xx) is not queued:
// replaying it would only fail again.
//
// It is always tried first, even when the phone says it is offline: in the
// APK the server is on the phone itself, so "no internet" does not mean "no
// server". navigator.onLine only says whether there is a network.
export async function send(method, path, body, label = "") {
  const item = { method, path, body, label, at: Date.now() };
  try {
    return await request(method, path, body);
  } catch (err) {
    if (err.status) throw err;
    save([...queued(), item]);
    return { queued: true };
  }
}

let flushing = false;

// Send what was recorded offline, oldest first. Stops at the first network
// failure; drops an item the server refuses, so one bad write cannot block
// the rest. Returns how many were sent.
export async function flush() {
  if (flushing || !queued().length) return 0;
  flushing = true;
  let sent = 0;
  try {
    let queue = queued();
    while (queue.length) {
      const [first, ...rest] = queue;
      try {
        await request(first.method, first.path, first.body);
      } catch (err) {
        if (!err.status) break;
        // 409 "already purchased" and 404 "already deleted" after a replay
        // are success in disguise.
        if (err.status !== 409 && err.status !== 404) console.warn("Dropped queued write", first, err);
      }
      queue = rest;
      save(queue);
      sent += 1;
    }
  } finally {
    flushing = false;
  }
  return sent;
}

window.addEventListener("online", () => flush());
// The network can come back without an "online" event (a server restarted, a
// weak signal recovered), so a waiting queue is also retried every half minute.
setInterval(() => { if (queued().length) flush(); }, 30000);

// A file, sent as a form. Never queued: a statement is chosen again easily,
// and a queue of files would fill the phone's storage.
export async function upload(path, file) {
  const form = new FormData();
  form.append("file", file, file.name);
  let res;
  try {
    res = await fetch(path, { method: "POST", body: form, headers: { Accept: "application/json" } });
  } catch {
    const err = new Error("unreachable");
    err.status = 0;
    throw err;
  }
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json()).detail; } catch {}
    const err = new Error(typeof detail === "string" ? detail : `${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}
