// api-watcher.mjs — API-based watcher (no browser for the work itself).
// Replicates watcher/watch.cjs, but reads the alpha.date REST API through
// curl (see api-lib/api-client.mjs) instead of polling the Notifications
// panel in a browser.
//
// HOW IT DETECTS EVENTS (probe-verified 2026-12-09, live during shift):
// There is NO notifications-feed endpoint. The chat-list rows carry
// wink / male_like / female_like flags, so the watcher polls
// POST /chatList/chatListByUserID and treats a 0 -> 1 flip of male_like
// (man liked a profile) or wink (man sent a wink) as a new event.
// LIMITATION: "View profile" has NO flag in any chat-list row, so profile
// views CANNOT be detected over the API — views stay with the browser
// watcher. Verified live 2026-12-09: a "View profile" event for Andrew
// kole fired in the browser watcher at 14:47:36Z and his row's flags did
// not move (wink/male_like were already 1); only updated_at bumped, and
// updated_at bumps on ~6 rows per 5 min for other reasons too (bot sends,
// replies), so it is NOT a usable view signal. Likes + winks are what
// the API can see. In a 4.5-min live window no like/wink event occurred
// at all (browser log confirms), so no 0 -> 1 flip was observed — flips
// are rare (about 1 like per 90 min in the panel log), not broken.
//
// DOUBLE-SEND GUARD: a like/wink fires BOTH watchers (panel item +
// flag flip). Before sending, this bot reads the browser watcher's
// events.jsonl and skips any man it already sent an opener to in the
// last 10 min. Both watchers run on this box, so the read is local.
//
// FIRST-RUN SEEDING: the flags are current state, not events — many rows
// already have male_like=1 / wink=1. On first run (no seen-flags.json)
// the watcher saves the current flags as the baseline and sends NOTHING.
// Only flips seen on later polls trigger openers. Never skip this.
//
// Rules (same as the browser watcher, which keeps running — do NOT stop it):
//   - Runs ONLY during the shift (alpha.env TIMEZONE/SHIFT_START/
//     SHIFT_END, default 16:00-24:00 Africa/Nairobi), exact boundaries.
//     Outside the shift the loop sleeps; it does not exit.
//   - Targets: NEW / non-paying men who liked or winked. Blue users
//     ("please write him" suggestions) are panel-only items with no API
//     flag, so flag flips never fire on them — the rule holds by design.
//   - Skip men already in an ongoing chat (man has sent a real message,
//     or 4+ text messages exchanged) — opener mid-conversation looks bad
//     (Avinash report 2026-12-17).
//   - 10 predefined openers (5 likes / 5 views) from config.json, the
//     SAME pool as the browser watcher; personalised with {name}; nobody
//     gets the same opener twice (own sent-openers.json, separate from
//     the browser watcher's, so the two never interfere).
//   - Resend window: no 2nd opener to the same man within 10 min
//     (same as the browser watcher — one visit can raise two events).
// Sends REAL openers (Benson: no dry run). Safety: --limit N caps sends
// per run; --once runs a single poll. The sender (woman) MUST be online
// or the API rejects the send with 409 — filter by profiles first.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { apiPost, apiGet, tokenExpiringSoon } from "../api-lib/api-client.mjs";
import { SHIFT, inShift } from "../api-lib/shift-config.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const POLL_MS = 10000; // same as the browser watcher
const RESEND_WINDOW_MS = 10 * 60 * 1000;
const LOAD_PAGES = 30; // CHANCE list, like the chance bot
const SEEN_FILE = path.join(__dirname, "seen-flags.json");
const SENT_FILE = path.join(__dirname, "sent-openers.json");
const EVENTS_FILE = path.join(__dirname, "events.jsonl");

const argv = process.argv.slice(2);
const ONCE = argv.includes("--once");
const limitIdx = argv.indexOf("--limit");
const SEND_LIMIT = limitIdx >= 0 ? parseInt(argv[limitIdx + 1], 10) : Infinity;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---- Openers: same pool as the browser watcher, read from config.json ----
const CONFIG = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config.json"), "utf8"));
const LIKE_OPENERS = CONFIG.watcher.openers.like;
const VIEW_OPENERS = CONFIG.watcher.openers.view;

// ---- State: seen flags (chat_uid -> {wink, male_like, updated_at}) ----
let seenFlags = {};
let seededNow = false;
try {
  seenFlags = JSON.parse(fs.readFileSync(SEEN_FILE, "utf8"));
  log(`Seen-flags loaded: ${Object.keys(seenFlags).length} chats tracked`);
} catch {
  log("No seen-flags file — will seed baseline on first poll and send nothing that round.");
}
function saveSeenFlags() {
  try { fs.writeFileSync(SEEN_FILE, JSON.stringify(seenFlags)); } catch (e) { log("Could not save seen-flags:", e.message); }
}

// ---- State: sent openers per man (manKey "Name|age" -> [opener indexes]) ----
let sentOpeners = {};
try { sentOpeners = JSON.parse(fs.readFileSync(SENT_FILE, "utf8")); } catch { /* fresh */ }
function saveSentOpeners() {
  try { fs.writeFileSync(SENT_FILE, JSON.stringify(sentOpeners)); } catch { /* non-fatal */ }
}
// Same pick logic as watcher/watch.cjs: like -> like pool, everything else
// (wink) -> view pool; avoid templates already sent to this man.
function pickOpener(kind, manName, manAge) {
  const pool = kind === "like" ? LIKE_OPENERS : VIEW_OPENERS;
  const manKey = `${manName}|${manAge}`;
  const used = sentOpeners[manKey] || [];
  let available = pool.map((_, i) => i).filter((i) => !used.includes(i));
  if (available.length === 0) available = pool.map((_, i) => i); // pool exhausted, start over
  const idx = available[Math.floor(Math.random() * available.length)];
  sentOpeners[manKey] = [...used, idx].slice(-10);
  saveSentOpeners();
  return pool[idx].replace("{name}", manName);
}

// ---- Shift guard: alpha.env TIMEZONE/SHIFT_START/SHIFT_END ----
// (see api-lib/shift-config.mjs; inShift imported from there)

// ---- API helpers (same shapes as api-letter-bot) ----
async function fetchChats() {
  // Parallel page fetch: sequential paging on slow internet took ~19s for
  // 10 pages (300 chats) and likes beyond page 10 were never seen.
  // 30 pages in parallel covers ~900 chats in a few seconds.
  const pages = await Promise.all(
    Array.from({ length: LOAD_PAGES }, (_, i) => i + 1).map(async (page) => {
      const body = { user_id: "", chat_uid: false, page, freeze: true, limits: null, ONLINE_STATUS: 0, SEARCH: "", CHAT_TYPE: "CHANCE", showHidden: 0, blockedByWoman: 0, blockedByMan: 0 };
      try {
        const res = await apiPost("/chatList/chatListByUserID", body);
        return Array.isArray(res.response) ? res.response : [];
      } catch { return []; }
    })
  );
  const all = new Map();
  for (const rows of pages) for (const r of rows) if (!all.has(r.chat_uid)) all.set(r.chat_uid, r);
  return [...all.values()];
}
async function fetchUserDetails(chatUids) {
  if (!chatUids.length) return new Map();
  const res = await apiPost("/chatList/userDetail", { chat_uid: chatUids });
  const map = new Map();
  for (const u of (Array.isArray(res.response) ? res.response : [])) map.set(u.chat_uid, u);
  return map;
}
async function fetchProfiles() {
  const res = await apiGet("/operator/profiles");
  const map = new Map();
  for (const p of (Array.isArray(res) ? res : [])) map.set(p.id, p);
  return map;
}
async function fetchChatExternalIds(chatUid) {
  const res = await apiPost("/chatList/chatHistory", { chat_id: chatUid, page: 1 });
  const msgs = Array.isArray(res.response) ? res.response : [];
  const texts = msgs.filter(m => (m.message_content || "").trim() && String(m.message_type || "").includes("TEXT"));
  const senders = new Set(texts.map(m => String(m.sender_external_id)));
  for (const m of msgs) {
    if (m.sender_external_id && m.recipient_external_id) {
      return { senderId: m.sender_external_id, recipientId: m.recipient_external_id, ongoing: texts.length >= 4 || senders.size >= 2 };
    }
  }
  return null;
}
function manKey(name, age) {
  return `${name || "Man"}|${age !== undefined && age !== null ? String(age) : "?"}`;
}

// ---- Coordination with the browser watcher (same box, still running) ----
// A like/wink fires BOTH watchers: the browser one sees the panel item,
// this one sees the flag flip. Without coordination the man gets TWO
// openers. Before sending, check the browser watcher's own events log
// (../watcher/events.jsonl) — if it already sent an opener to this man
// (name match, case-insensitive — ages can differ by 1 between the panel
// and userDetail, e.g. Andrew kole 58 vs 57) within the resend window,
// skip. File read is local; a missing/unreadable log means "no info",
// never a reason to block.
const BROWSER_EVENTS_FILE = path.join(__dirname, "..", "watcher", "events.jsonl");
function browserWatcherRecentlySent(manName) {
  try {
    const lines = fs.readFileSync(BROWSER_EVENTS_FILE, "utf8").trim().split("\n");
    const now = Date.now();
    const want = (manName || "").trim().toLowerCase();
    for (let i = lines.length - 1; i >= 0; i--) {
      let e;
      try { e = JSON.parse(lines[i]); } catch { continue; }
      if (e.sent !== true) continue;
      const ts = new Date(e.ts).getTime();
      if (isNaN(ts) || now - ts > RESEND_WINDOW_MS) {
        if (!isNaN(ts) && now - ts > RESEND_WINDOW_MS) break; // log is chronological
        continue;
      }
      if ((e.name || "").trim().toLowerCase() === want) return true;
    }
  } catch { /* log missing — treat as no info */ }
  return false;
}

// ---- Send one opener (SENT_TEXT — openers are all < 300 chars) ----
async function sendOpener(chat, userDetail, profiles, kind) {
  const manName = userDetail?.name || "Man";
  const manAge = userDetail?.age;
  if (chat.male_block === 1 || chat.female_block === 1) {
    log(`Skip ${manName} (blocked)`);
    return "skipped";
  }
  const prof = profiles.get(chat.female_id);
  if (!prof) { log(`Skip ${manName}: no model profile for female_id=${chat.female_id}`); return "skipped"; }
  if (prof.man_profile === 1) { log("Skip " + manName + " (male model profile)"); return "skipped"; }
  if (prof.online !== 1) { log(`Skip ${manName} (sender ${prof.name} is offline)`); return "skipped"; }
  const ids = await fetchChatExternalIds(chat.chat_uid);
  if (ids && ids.ongoing) { log("Skip " + manName + " (ongoing chat, no opener mid-conversation)"); return "skipped"; }
  const opener = pickOpener(kind, manName, manAge);
  if (!ids) { log(`Skip ${manName}: could not resolve recipient external ID (no message history)`); return false; }
  try {
    await apiPost("/chat/enableChat", { chat_uid: chat.chat_uid });
  } catch (e) {
    log(`enableChat failed for ${manName}: ${e.message.slice(0, 120)} (will still try to send)`);
  }
  const payload = { chat_uid: chat.chat_uid, sender_id: prof.external_id, recipient_id: ids.recipientId, message_content: opener, message_type: "SENT_TEXT", filename: "" };
  let res;
  try {
    res = await apiPost("/chat/message", payload);
  } catch (e) {
    log(`Send failed for ${manName}: ${e.message.slice(0, 200)}`);
    return false;
  }
  if (res && res.status === true) {
    log(`Opener (${kind}) sent to ${manName}, ${manAge}: "${opener}"`);
    return true;
  }
  log(`Send failed for ${manName}: ${JSON.stringify(res).slice(0, 200)}`);
  return false;
}

// ---- One poll: diff flags, send openers for 0 -> 1 flips ----
const lastSentTo = new Map(); // manKey -> ms of last successful opener
async function runPoll() {
  const chats = await fetchChats();
  const events = []; // {chat, kind}
  for (const c of chats) {
    const prev = seenFlags[c.chat_uid];
    const cur = { wink: c.wink === 1 ? 1 : 0, male_like: c.male_like === 1 ? 1 : 0, updated_at: c.updated_at || null };
    if (!prev) {
      // New row: on the seeding poll, record it only. After seeding, a newly
      // appearing liked row is a brand-new like — send an opener for it.
      if (!seededNow && cur.male_like === 1) events.push({ chat: c, kind: "like" });
      else if (!seededNow && cur.wink === 1) events.push({ chat: c, kind: "wink" });
      seenFlags[c.chat_uid] = cur;
      continue;
    }
    if (prev.male_like === 0 && cur.male_like === 1) events.push({ chat: c, kind: "like" });
    else if (prev.wink === 0 && cur.wink === 1) events.push({ chat: c, kind: "wink" });
    seenFlags[c.chat_uid] = cur;
  }
  // Drop rows that vanished from the list.
  const live = new Set(chats.map(c => c.chat_uid));
  for (const uid of Object.keys(seenFlags)) if (!live.has(uid)) delete seenFlags[uid];
  saveSeenFlags();
  if (seededNow) {
    log(`Baseline seeded: ${chats.length} chats, 0 events sent this poll (first run).`);
    seededNow = false;
    return { success: 0, fail: 0, skipped: 0 };
  }
  if (!events.length) return { success: 0, fail: 0, skipped: 0 };
  log(`${events.length} new flag flip(s): ${events.map(e => e.kind).join(", ")}`);
  const profiles = await fetchProfiles();
  const details = await fetchUserDetails(events.map(e => e.chat.chat_uid));
  let success = 0, fail = 0, skipped = 0, sent = 0;
  for (const { chat, kind } of events) {
    if (sent >= SEND_LIMIT) { log(`Send limit (${SEND_LIMIT}) reached.`); break; }
    const ud = details.get(chat.chat_uid);
    const key = manKey(ud?.name, ud?.age);
    const lastSent = lastSentTo.get(key) || 0;
    if (Date.now() - lastSent < RESEND_WINDOW_MS) {
      log(`Skip ${ud?.name || "?"} — opener already sent ${Math.round((Date.now() - lastSent) / 1000)}s ago (duplicate event)`);
      continue;
    }
    if (browserWatcherRecentlySent(ud?.name)) {
      log(`Skip ${ud?.name || "?"} — browser watcher already sent this man an opener (coordination check)`);
      continue;
    }
    const r = await sendOpener(chat, ud, profiles, kind);
    const rec = { ts: new Date().toISOString(), kind, sent: r === true, name: ud?.name, age: ud?.age, chat_uid: chat.chat_uid };
    try { fs.appendFileSync(EVENTS_FILE, JSON.stringify(rec) + "\n"); } catch { /* non-fatal */ }
    if (r === true) { success++; sent++; lastSentTo.set(key, Date.now()); }
    else if (r === "skipped") skipped++;
    else fail++;
    if (sent < SEND_LIMIT) await sleep(5000);
  }
  log(`Poll: ${success} sent, ${fail} failed, ${skipped} skipped`);
  return { success, fail, skipped };
}

(async () => {
  if (tokenExpiringSoon()) {
    log("API token expired or expiring soon — run auth-refresh.mjs first (node ../api-lib/auth-refresh.mjs under xvfb-run).");
    process.exit(1);
  }
  if (Object.keys(seenFlags).length === 0) seededNow = true;
  log("API WATCHER (no browser for the work; curl transport)");
  log(`Settings: pollMs=${POLL_MS}, lists=CHANCE/ONLINE_STATUS=0, openers like=${LIKE_OPENERS.length} view=${VIEW_OPENERS.length}, sendLimit=${SEND_LIMIT === Infinity ? "none" : SEND_LIMIT}`);
  let polls = 0;
  for (;;) {
    polls++;
    if (!inShift()) {
      if (polls % 30 === 1) log(`Outside shift (${SHIFT.label}), sleeping...`);
      await sleep(60000);
      if (ONCE) break;
      continue;
    }
    try {
      await runPoll();
      if (polls % 10 === 0) log(`heartbeat: poll #${polls}, ${Object.keys(seenFlags).length} chats tracked`);
    } catch (e) {
      log(`Poll failed: ${e.message.slice(0, 200)}`);
      await sleep(30000);
    }
    if (ONCE) break;
    await sleep(POLL_MS);
  }
  log("Done.");
})().catch(e => { console.error("FATAL:", e.message); process.exit(1); });
