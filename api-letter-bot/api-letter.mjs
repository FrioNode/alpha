// api-letter.mjs — API-based letter bot (no browser for the work itself).
// Replicates letter-bot/newletter.js exactly, but calls the alpha.date REST
// API through curl (see api-lib/api-client.mjs) instead of driving the UI.
// Flow per round:
//   1. chatListByUserID with CHAT_TYPE=CHANCE, limits=2  (= Letters filter)
//      paginated (page 1..loadMore+1), dedup by chat_uid.
//   2. Take the LAST 8 chats (bottom of list = least recently touched).
//   3. Drop any whose last activity (chat_last_update) is < 6 min ago.
//   4. For each: skip if letter_limit == 0; pick the next letter from the
//      persistent queue (never the same letter twice to the same man);
//      send via POST /api/chat/message; record in queue-state.json.
// Sends REAL messages (Benson: no dry run, send as long as context is good).
// Safety: a --limit N flag caps sends per run (default: unlimited in loop,
// but the end-to-end test uses --limit 2). Use --once to run a single round.
// State lives in queue-state.json next to this script — SEPARATE from the
// browser bot's queue-state.json, so the two never interfere.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { apiPost, apiGet, tokenExpiringSoon } from "../api-lib/api-client.mjs";
import messages from "../letter-bot/collect.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHATS_PER_ROUND = 8;
const MIN_MINUTES_SINCE_LAST = 6;
const LOAD_PAGES = 3; // page 1 + 2 extra (browser bot does loadMore=2)
const BETWEEN_LETTERS_MS = [10000, 20000];
const BETWEEN_ROUNDS_MS = [20000, 30000];
const QUEUE_STATE_FILE = path.join(__dirname, "queue-state.json");

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const randRange = ([a, b]) => rand(a, b);

// ---- CLI flags ----
const argv = process.argv.slice(2);
const ONCE = argv.includes("--once");
const limitIdx = argv.indexOf("--limit");
const SEND_LIMIT = limitIdx >= 0 ? parseInt(argv[limitIdx + 1], 10) : Infinity;

// ---- Letter queue (persistent, no repeats) — same logic as newletter.js ----
let queueState = { nextIndex: 0, sentTo: {} };
try {
  const parsed = JSON.parse(fs.readFileSync(QUEUE_STATE_FILE, "utf8"));
  if (typeof parsed.nextIndex === "number" && parsed.sentTo && typeof parsed.sentTo === "object") {
    queueState = parsed;
    console.log(`📬 Queue state loaded: nextIndex=${queueState.nextIndex}, men tracked=${Object.keys(queueState.sentTo).length}`);
  }
} catch { console.log("📬 No queue state file, starting fresh (index 0)."); }
function saveQueueState() {
  try { fs.writeFileSync(QUEUE_STATE_FILE, JSON.stringify(queueState)); }
  catch (e) { console.log(`⚠️ Could not save queue state: ${e.message}`); }
}
function manKey(name, age) {
  return `${name || "Man"}|${age !== undefined && age !== null ? String(age) : "?"}`;
}
function pickLetterIndex(key) {
  let sent = queueState.sentTo[key];
  if (!Array.isArray(sent)) { sent = []; queueState.sentTo[key] = sent; }
  const total = messages.length;
  if (sent.length >= total) { queueState.sentTo[key] = []; sent = queueState.sentTo[key]; console.log(`🔁 ${key} has all ${total} letters, resetting.`); }
  const sentSet = new Set(sent);
  let idx = queueState.nextIndex % total;
  for (let t = 0; t < total; t++) {
    const cand = (queueState.nextIndex + t) % total;
    if (!sentSet.has(cand)) { idx = cand; break; }
  }
  return idx;
}
function recordLetterSent(key, letterIndex) {
  if (!Array.isArray(queueState.sentTo[key])) queueState.sentTo[key] = [];
  if (!queueState.sentTo[key].includes(letterIndex)) queueState.sentTo[key].push(letterIndex);
  queueState.nextIndex = (letterIndex + 1) % messages.length;
  saveQueueState();
}

// ---- API helpers ----
// Letters filter: CHAT_TYPE=CHANCE + limits=2 (verified: clicking the Letters
// filter on /chance fires chatListByUserID with limits:2; all returned rows
// have letter_limit > 0).
async function fetchLetterChats() {
  const all = new Map();
  for (let page = 1; page <= LOAD_PAGES; page++) {
    const body = { user_id: "", chat_uid: false, page, freeze: true, limits: 2, ONLINE_STATUS: 1, SEARCH: "", CHAT_TYPE: "CHANCE", showHidden: 0, blockedByWoman: 0, blockedByMan: 0 };
    const res = await apiPost("/chatList/chatListByUserID", body);
    const rows = Array.isArray(res.response) ? res.response : [];
    for (const r of rows) if (!all.has(r.chat_uid)) all.set(r.chat_uid, r);
    if (rows.length === 0) break;
  }
  return [...all.values()];
}
// Batch user details (name, age, online) for a list of chat_uids.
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
// External IDs (sender/recipient) for a chat, from its message history.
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

// Pick the last N SENDABLE chats: first filter to chats whose sender
// (woman) is currently online — the API rejects sends as an offline
// profile with 409 — then take the last N of those, then drop any whose
// last activity is younger than minMinutes.
function pickEligibleChats(chats, profiles, lastN, minMinutes) {
  if (!chats.length) return [];
  const sendable = chats.filter(c => {
    const prof = profiles.get(c.female_id);
    return prof && prof.online === 1 && prof.man_profile !== 1;
  });
  console.log(`👩 Senders online: ${sendable.length}/${chats.length} chats have an online sender`);
  const tail = sendable.slice(-lastN);
  const eligible = [];
  for (const c of tail) {
    const mins = minutesSince(c.chat_last_update || c.updated_at);
    if (mins < minMinutes) {
      console.log(`⏭️  Skip ${c.chat_uid.slice(0, 8)} (last activity ≈ ${Math.round(mins)}m ago)`);
      continue;
    }
    eligible.push(c);
  }
  return eligible;
}

async function sendLetter(chat, userDetail, profiles) {
  const manName = userDetail?.name || "Man";
  const manAge = userDetail?.age;
  const key = manKey(manName, manAge);
  // Letters left: the API row carries letter_limit; 0 means skip.
  if ((chat.letter_limit || 0) === 0) {
    console.log(`⏭️  Skip ${manName} (0 letters left)`);
    return "skipped";
  }
  // Block check: never send to a blocked man.
  if (chat.male_block === 1 || chat.female_block === 1) {
    console.log(`⏭️  Skip ${manName} (blocked)`);
    return "skipped";
  }
  // Sender (woman) must be online or the API rejects with 409.
  const prof = profiles.get(chat.female_id);
  if (!prof) {
    console.log(`⚠️  Skip ${manName}: no model profile for female_id=${chat.female_id}`);
    return "skipped";
  }
  if (prof.online !== 1) {
    console.log(`⏭️  Skip ${manName} (sender ${prof.name} is offline)`);
    return "skipped";
  }
  const letterIndex = pickLetterIndex(key);
  const messageFn = messages[letterIndex];
  const message = typeof messageFn === "function" ? messageFn() : String(messageFn);
  const ids = await fetchChatExternalIds(chat.chat_uid);
  if (!ids) {
    console.log(`⚠️  Skip ${manName}: could not resolve recipient external ID (no message history)`);
    return false;
  }
  // Letters are 389-625 chars, all over the 300-symbol SENT_TEXT limit, so
  // they must go as SENT_MAIL (the letter type). SENT_TEXT rejects them
  // with 409 "Message max size 300 symbols".
  // Establish the chat connection first (the UI calls enableChat when a
  // chat is opened). Without it the send fails with 409 "no connection".
  try {
    await apiPost("/chat/enableChat", { chat_uid: chat.chat_uid });
  } catch (e) {
    console.log(`⚠️  enableChat failed for ${manName}: ${e.message.slice(0, 150)} (will still try to send)`);
  }
  const payload = { chat_uid: chat.chat_uid, sender_id: prof.external_id, recipient_id: ids.recipientId, message_content: message, message_type: "SENT_MAIL", filename: "" };
  let res;
  try {
    res = await apiPost("/chat/message", payload);
  } catch (e) {
    console.log(`❌ Send failed for ${manName}: ${e.message.slice(0, 200)}`);
    return false;
  }
  if (res && res.status === true) {
    console.log(`✅ Letter #${letterIndex + 1}/${messages.length} sent to ${manName}, ${manAge} (chat ${chat.chat_uid.slice(0, 8)})`);
    recordLetterSent(key, letterIndex);
    return true;
  }
  console.log(`❌ Send failed for ${manName}: ${JSON.stringify(res).slice(0, 200)}`);
  return false;
}

async function runRound() {
  const chats = await fetchLetterChats();
  console.log(`📥 Letters list: ${chats.length} chats`);
  if (!chats.length) return { success: 0, fail: 0, skipped: 0 };
  const profiles = await fetchProfiles();
  const eligible = pickEligibleChats(chats, profiles, CHATS_PER_ROUND, MIN_MINUTES_SINCE_LAST);
  console.log(`🎯 Eligible: ${eligible.length}`);
  if (!eligible.length) return { success: 0, fail: 0, skipped: 0 };
  const details = await fetchUserDetails(eligible.map(c => c.chat_uid));
  let success = 0, fail = 0, skipped = 0, sent = 0;
  for (let i = 0; i < eligible.length; i++) {
    if (sent >= SEND_LIMIT) { console.log(`⏹️  Send limit (${SEND_LIMIT}) reached, stopping round.`); break; }
    const chat = eligible[i];
    const ud = details.get(chat.chat_uid);
    console.log(`\n--- ${i + 1}/${eligible.length} - ${ud?.name || "?"} → chat ${chat.chat_uid.slice(0, 8)} ---`);
    const r = await sendLetter(chat, ud, profiles);
    if (r === true) { success++; sent++; }
    else if (r === "skipped") skipped++;
    else fail++;
    if (i < eligible.length - 1 && sent < SEND_LIMIT) {
      const d = randRange(BETWEEN_LETTERS_MS);
      console.log(`⏳ Waiting ${d / 1000}s before next...`);
      await sleep(d);
    }
  }
  console.log(`\n📊 Round: ✅ ${success} sent, ❌ ${fail} failed, ⏭️ ${skipped} skipped`);
  return { success, fail, skipped };
}

(async () => {
  if (tokenExpiringSoon()) {
    console.log("⚠️  API token expired or expiring soon — run auth-refresh.mjs first (node ../api-lib/auth-refresh.mjs under xvfb-run).");
    process.exit(1);
  }
  console.log("🚀 API LETTER BOT (no browser for the work; curl transport)");
  console.log(`Settings: chatsPerRound=${CHATS_PER_ROUND}, minMinutesSinceLast=${MIN_MINUTES_SINCE_LAST}, sendLimit=${SEND_LIMIT === Infinity ? "none" : SEND_LIMIT}`);
  console.log(`📬 Letters loaded: ${messages.length} (queue mode, nextIndex=${queueState.nextIndex})`);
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
