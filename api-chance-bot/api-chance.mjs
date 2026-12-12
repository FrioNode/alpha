// api-chance.mjs — API-based chance bot (no browser for the work itself).
// Replicates chance-bot/chance.js exactly, but calls the alpha.date REST
// API through curl (see api-lib/api-client.mjs) instead of driving the UI.
// Flow per round:
//   1. chatListByUserID with CHAT_TYPE=CHANCE, limits=null (= Messages view)
//      paginated (page 1..5), dedup by chat_uid.
//   2. Take the LAST 5 chats (bottom of list = least recently touched).
//   3. Drop any whose last activity (chat_last_update) is < 7 min ago.
//   4. Drop any already messaged in the current 1h window (sent-state.json).
//   5. Only text if the man is online (userDetail online flag). No age
//      cutoff: the browser bot deliberately targets the least-active men.
//   6. Send a RANDOM message from messages.js via POST /api/chat/message;
//      record the man in the current window's sent list.
// Sends REAL messages (Benson: no dry run, send as long as context is good).
// Safety: a --limit N flag caps sends per run. Use --once for a single round.
// State lives in sent-state.json next to this script — SEPARATE from the
// browser bot's sent-state.json, so the two never interfere.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { apiPost, apiGet, tokenExpiringSoon } from "../api-lib/api-client.mjs";
import messages from "../chance-bot/messages.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHATS_PER_ROUND = 5;
const MIN_MINUTES_SINCE_LAST = 7;
const LOAD_PAGES = 5; // page 1 + 4 extra (browser bot does loadMore=4)
const BETWEEN_MESSAGES_MS = [10000, 20000];
const BETWEEN_ROUNDS_MS = [30000, 40000];
const SENT_STATE_FILE = path.join(__dirname, "sent-state.json");
// Shift hours live in config.json (shared.shift) so other operators on
// different hours only edit config. Defaults: 16:00-24:00 Africa/Nairobi.
const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config.json"), "utf8"));
const SHIFT = { timezone: "Africa/Nairobi", startHour: 16, endHour: 24, ...(CONFIG.shared?.shift || {}) };
const TIMEZONE = SHIFT.timezone;
const WINDOWS = (() => {
  const span = (SHIFT.endHour - SHIFT.startHour + 24) % 24 || 24;
  return Array.from({ length: span }, (_, i) => {
    const start = (SHIFT.startHour + i) % 24;
    const end = start + 1;
    const fmt = (h) => `${String(h % 24).padStart(2, "0")}:00`;
    return { start, end, label: `${fmt(start)}-${end === 24 ? "24:00" : fmt(end)}` };
  });
})();

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const randRange = ([a, b]) => rand(a, b);

const argv = process.argv.slice(2);
const ONCE = argv.includes("--once");
const limitIdx = argv.indexOf("--limit");
const SEND_LIMIT = limitIdx >= 0 ? parseInt(argv[limitIdx + 1], 10) : Infinity;

// ---- Sent state (persistent, per-window, no repeats) — same as chance.js ----
const WINDOW_KEYS = WINDOWS.map((_, i) => String(i));
function todayEAT() { return new Date().toLocaleDateString("en-CA", { timeZone: TIMEZONE }); }
function eatHour() { return parseInt(new Date().toLocaleString("en-US", { timeZone: TIMEZONE, hour: "numeric", hour12: false }), 10) % 24; }
function currentWindow() {
  const h = eatHour();
  const idx = WINDOWS.findIndex(w => h >= w.start && h < w.end);
  return idx === -1 ? 0 : idx;
}
let sentState = { shiftDate: todayEAT(), windows: Object.fromEntries(WINDOW_KEYS.map(k => [k, []])) };
try {
  const parsed = JSON.parse(fs.readFileSync(SENT_STATE_FILE, "utf8"));
  if (parsed.shiftDate === todayEAT() && parsed.windows && typeof parsed.windows === "object") {
    sentState.windows = { ...Object.fromEntries(WINDOW_KEYS.map(k => [k, []])), ...parsed.windows };
    for (const k of WINDOW_KEYS) if (!Array.isArray(sentState.windows[k])) sentState.windows[k] = [];
    const total = WINDOW_KEYS.reduce((n, k) => n + sentState.windows[k].length, 0);
    console.log(`📬 Sent state loaded: ${total} men messaged this shift (${sentState.shiftDate}), window ${currentWindow()} (${WINDOWS[currentWindow()].label})`);
  } else {
    console.log(`📬 New shift (${todayEAT()}), sent list reset.`);
  }
} catch { console.log("📬 No sent state file, starting fresh."); }
function saveSentState() {
  try { fs.writeFileSync(SENT_STATE_FILE, JSON.stringify(sentState)); }
  catch (e) { console.log(`⚠️ Could not save sent state: ${e.message}`); }
}
let lastWindowIdx = currentWindow();
function currentWindowIdx() {
  const w = currentWindow();
  if (w !== lastWindowIdx) { console.log(`🔄 New sending window (${WINDOWS[w].label} ${TIMEZONE}).`); lastWindowIdx = w; }
  if (!Array.isArray(sentState.windows[String(w)])) sentState.windows[String(w)] = [];
  return w;
}
function manKey(name) { return (name || "Man").toLowerCase().trim(); }
function hasMessaged(name) { return (sentState.windows[String(currentWindowIdx())] || []).includes(manKey(name)); }
function recordMessaged(name) {
  const key = manKey(name);
  const w = String(currentWindowIdx());
  if (!Array.isArray(sentState.windows[w])) sentState.windows[w] = [];
  if (!sentState.windows[w].includes(key)) { sentState.windows[w].push(key); saveSentState(); }
}

// ---- API helpers ----
// Messages view on /chance: CHAT_TYPE=CHANCE, limits=null.
async function fetchChanceChats() {
  const all = new Map();
  for (let page = 1; page <= LOAD_PAGES; page++) {
    const body = { user_id: "", chat_uid: false, page, freeze: true, limits: null, ONLINE_STATUS: 1, SEARCH: "", CHAT_TYPE: "CHANCE", showHidden: 0, blockedByWoman: 0, blockedByMan: 0 };
    const res = await apiPost("/chatList/chatListByUserID", body);
    const rows = Array.isArray(res.response) ? res.response : [];
    for (const r of rows) if (!all.has(r.chat_uid)) all.set(r.chat_uid, r);
    if (rows.length === 0) break;
  }
  return [...all.values()];
}
async function fetchUserDetails(chatUids) {
  if (!chatUids.length) return new Map();
  const res = await apiPost("/chatList/userDetail", { chat_uid: chatUids });
  const map = new Map();
  for (const u of (Array.isArray(res.response) ? res.response : [])) map.set(u.chat_uid, u);
  return map;
}
// Model profiles, keyed by internal id: { external_id, online, name }.
// The sender (woman) MUST be online or the API rejects the send with 409
// "the profile is currently offline".
async function fetchProfiles() {
  const res = await apiGet("/operator/profiles");
  const map = new Map();
  for (const p of (Array.isArray(res) ? res : [])) map.set(p.id, p);
  return map;
}
async function fetchChatExternalIds(chatUid) {
  const res = await apiPost("/chatList/chatHistory", { chat_id: chatUid, page: 1 });
  const msgs = Array.isArray(res.response) ? res.response : [];
  for (const m of msgs) {
    if (m.sender_external_id && m.recipient_external_id) {
      return { senderId: m.sender_external_id, recipientId: m.recipient_external_id };
    }
  }
  return null;
}
function minutesSince(iso) {
  if (!iso) return Infinity;
  const t = new Date(iso).getTime();
  if (isNaN(t)) return Infinity;
  return (Date.now() - t) / 60000;
}

function pickEligibleChats(chats, details, profiles, lastN, minMinutes) {
  if (!chats.length) return [];
  // First filter to chats whose sender (woman) is currently online — the
  // API rejects sends as an offline profile with 409 — then take the last
  // N of those.
  const sendable = chats.filter(c => {
    const prof = profiles.get(c.female_id);
    return prof && prof.online === 1;
  });
  console.log(`👩 Senders online: ${sendable.length}/${chats.length} chats have an online sender`);
  const tail = sendable.slice(-lastN);
  const eligible = [];
  for (const c of tail) {
    const ud = details.get(c.chat_uid);
    const name = ud?.name || "?";
    const mins = minutesSince(c.chat_last_update || c.updated_at);
    if (mins < minMinutes) {
      console.log(`⏭️  Skip ${name} (last activity ≈ ${Math.round(mins)}m ago)`);
      continue;
    }
    if (hasMessaged(name)) {
      console.log(`⏭️  Skip ${name} (already messaged this window)`);
      continue;
    }
    // Only text if the man is online.
    if (ud && ud.online !== 1) {
      console.log(`⏭️  Skip ${name} (offline)`);
      continue;
    }
    // NOTE: no "active in last few days" cutoff — the browser bot has none.
    // It deliberately targets the least-active men (the tail of the list),
    // some of whom last wrote weeks ago. A 3-day cutoff would make it send
    // nothing, which is not the browser bot's behaviour.
    if (c.male_block === 1 || c.female_block === 1) {
      console.log(`⏭️  Skip ${name} (blocked)`);
      continue;
    }
    eligible.push(c);
  }
  return eligible;
}

async function sendMessage(chat, userDetail, profiles) {
  const name = userDetail?.name || "Man";
  // Sender (woman) must be online or the API rejects with 409.
  const prof = profiles.get(chat.female_id);
  if (!prof) {
    console.log(`⚠️  Skip ${name}: no model profile for female_id=${chat.female_id}`);
    return false;
  }
  if (prof.online !== 1) {
    console.log(`⏭️  Skip ${name} (sender ${prof.name} is offline)`);
    return false;
  }
  const ids = await fetchChatExternalIds(chat.chat_uid);
  if (!ids) {
    console.log(`⚠️  Skip ${name}: could not resolve recipient external ID`);
    return false;
  }
  const messageFn = messages[Math.floor(Math.random() * messages.length)];
  const message = typeof messageFn === "function" ? messageFn() : String(messageFn);
  // Establish the chat connection first (the UI calls enableChat when a
  // chat is opened). Without it the send fails with 409 "no connection".
  try {
    await apiPost("/chat/enableChat", { chat_uid: chat.chat_uid });
  } catch (e) {
    console.log(`⚠️  enableChat failed for ${name}: ${e.message.slice(0, 150)} (will still try to send)`);
  }
  const payload = { chat_uid: chat.chat_uid, sender_id: prof.external_id, recipient_id: ids.recipientId, message_content: message, message_type: "SENT_TEXT", filename: "" };
  let res;
  try {
    res = await apiPost("/chat/message", payload);
  } catch (e) {
    console.log(`❌ Send failed for ${name}: ${e.message.slice(0, 200)}`);
    return false;
  }
  if (res && res.status === true) {
    console.log(`✅ Message sent to ${name} (chat ${chat.chat_uid.slice(0, 8)})`);
    recordMessaged(name);
    return true;
  }
  console.log(`❌ Send failed for ${name}: ${JSON.stringify(res).slice(0, 200)}`);
  return false;
}

async function runRound() {
  const chats = await fetchChanceChats();
  console.log(`📥 Chance list: ${chats.length} chats`);
  if (!chats.length) return { success: 0, fail: 0 };
  const profiles = await fetchProfiles();
  const sendable = chats.filter(c => {
    const prof = profiles.get(c.female_id);
    return prof && prof.online === 1;
  });
  const tail = sendable.slice(-CHATS_PER_ROUND);
  const details = await fetchUserDetails(tail.map(c => c.chat_uid));
  const eligible = pickEligibleChats(chats, details, profiles, CHATS_PER_ROUND, MIN_MINUTES_SINCE_LAST);
  console.log(`🎯 Eligible: ${eligible.length}`);
  if (!eligible.length) return { success: 0, fail: 0 };
  let success = 0, fail = 0, sent = 0;
  for (let i = 0; i < eligible.length; i++) {
    if (sent >= SEND_LIMIT) { console.log(`⏹️  Send limit (${SEND_LIMIT}) reached, stopping round.`); break; }
    const chat = eligible[i];
    const ud = details.get(chat.chat_uid);
    console.log(`\n--- ${i + 1}/${eligible.length} - ${ud?.name || "?"} (chat ${chat.chat_uid.slice(0, 8)}) ---`);
    const ok = await sendMessage(chat, ud, profiles);
    if (ok) { success++; sent++; } else fail++;
    if (i < eligible.length - 1 && sent < SEND_LIMIT) {
      const d = randRange(BETWEEN_MESSAGES_MS);
      console.log(`⏳ Waiting ${d / 1000}s before next...`);
      await sleep(d);
    }
  }
  console.log(`\n📊 Round: ✅ ${success} sent, ❌ ${fail} failed`);
  return { success, fail };
}

(async () => {
  if (tokenExpiringSoon()) {
    console.log("⚠️  API token expired or expiring soon — run auth-refresh.mjs first (node ../api-lib/auth-refresh.mjs under xvfb-run).");
    process.exit(1);
  }
  console.log("🚀 API CHANCE BOT (no browser for the work; curl transport)");
  console.log(`Settings: chatsPerRound=${CHATS_PER_ROUND}, minMinutesSinceLast=${MIN_MINUTES_SINCE_LAST}, sendLimit=${SEND_LIMIT === Infinity ? "none" : SEND_LIMIT}`);
  console.log(`📬 Messages loaded: ${messages.length} (random pick per send)`);
  let round = 0;
  while (true) {
    round++;
    console.log(`\n${"█".repeat(60)}`);
    console.log(`🔄 ROUND ${round} — ${new Date().toLocaleString()}`);
    try {
      await runRound();
    } catch (e) {
      console.log(`❌ Round failed: ${e.message}`);
      await sleep(30000);
    }
    if (ONCE) break;
    const pause = randRange(BETWEEN_ROUNDS_MS);
    console.log(`\n⏸️  Round ${round} complete. Next round in ${pause / 1000}s...`);
    await sleep(pause);
  }
  console.log("Done.");
})().catch(e => { console.error("FATAL:", e.message); process.exit(1); });
