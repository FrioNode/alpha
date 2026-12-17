// api-sender.mjs — API invite-sender bot for alpha.date /sender.
// Every poll: for each allocated profile, make sure a chat invite template
// is saved (if blank, add one from templates.json, rotating), and if the
// profile is online with no active sender, start its saved template(s)
// via POST /sender/startStopSenders.
// Male profiles are NOT skipped: their templates target women, unlike the
// letter/chance/watcher bots. --dry (or DRY_RUN=1) logs actions only.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { apiGet, apiPost, tokenExpiringSoon } from "../api-lib/api-client.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DRY_RUN = process.argv.includes("--dry") || process.env.DRY_RUN === "1";
const POLL_MS = Number(process.env.POLL_MS || 300000);
const MAIL_TYPE = process.env.MAIL_TYPE || "chat";
const TEMPLATES = JSON.parse(fs.readFileSync(path.join(__dirname, "templates.json"), "utf8"));
const STATE_FILE = path.join(__dirname, "state.json");
const EVENTS_FILE = path.join(__dirname, "events.jsonl");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch { return { rotation: 0 }; }
}
function saveState(s) { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); }
function event(e) { fs.appendFileSync(EVENTS_FILE, JSON.stringify({ ts: new Date().toISOString(), dryRun: DRY_RUN, ...e }) + "\n"); }

async function cycle() {
  if (tokenExpiringSoon()) log("WARNING token expiring soon - refresh before next shift");
  const profilesRaw = await apiGet("/operator/profiles");
  const profiles = Array.isArray(profilesRaw) ? profilesRaw : profilesRaw.profiles || [];
  const sender = await apiPost("/sender/senderList", { external_id: profiles.map((p) => p.external_id) });
  const active = sender.response || [];
  const state = loadState();
  let added = 0, started = 0, skipped = 0;

  for (const p of profiles) {
    let templates = [];
    try {
      const r = await apiGet(`/sender/inviteList?external_id=${p.external_id}&mail_type=${MAIL_TYPE}`);
      templates = Array.isArray(r) ? r : r.inviteList || [];
    } catch (e) { log(`${p.name}: inviteList failed: ${e.message.slice(0, 100)}`); continue; }

    if (templates.length === 0) {
      const text = TEMPLATES[state.rotation % TEMPLATES.length];
      state.rotation += 1; saveState(state);
      log(`${p.name}: BLANK - ${DRY_RUN ? "would add" : "adding"} template: ${JSON.stringify(text)}`);
      event({ action: "addInvite", profile: p.name, external_id: p.external_id, text });
      if (!DRY_RUN) {
        const r = await apiPost("/sender/addInvite", {
          external_id: p.external_id, woman_id: p.id, message_content: text,
          message_type: "SENT_TEXT", sender_type: MAIL_TYPE, group_id: null,
        });
        log(`${p.name}: addInvite -> ${JSON.stringify(r).slice(0, 160)}`);
        const r2 = await apiGet(`/sender/inviteList?external_id=${p.external_id}&mail_type=${MAIL_TYPE}`);
        templates = Array.isArray(r2) ? r2 : r2.inviteList || [];
      }
      added += 1;
    }

    const mine = active.filter((s) => s.woman_external_id === p.external_id);
    if (mine.length > 0) { skipped += 1; continue; }
    if (p.man_profile === 1) { log(p.name + ": male model profile, skipping sender"); skipped += 1; continue; }
    if (!p.online) { log(`${p.name}: offline, template ready, not starting`); skipped += 1; continue; }
    if (templates.length === 0) { log(`${p.name}: online but no template id yet (dry-run add), cannot start`); continue; }

    const inviteIds = templates.map((t) => t.id);
    log(`${p.name}: online, no active sender - ${DRY_RUN ? "would start" : "starting"} inviteIds=${inviteIds.join(",")}`);
    event({ action: "startStopSenders:start", profile: p.name, external_id: p.external_id, inviteIds });
    if (!DRY_RUN) {
      const r = await apiPost("/sender/startStopSenders", {
        action: "start", targetType: "sender", womanId: p.id, inviteIds,
      });
      log(`${p.name}: start -> ${JSON.stringify(r).slice(0, 200)}`);
    }
    started += 1;
    await sleep(1500);
  }
  log(`cycle done: profiles=${profiles.length} activeBefore=${active.length} added=${added} started=${started} skipped=${skipped}${DRY_RUN ? " [DRY RUN]" : ""}`);
}

log(`api-sender one-time run (dryRun=${DRY_RUN}, templates=${TEMPLATES.length})`);
while (true) {
  try { await cycle(); } catch (e) { log("cycle failed:", e.message.slice(0, 200)); }
  if (process.env.LOOP !== "1") break; // one-time job by default; LOOP=1 to keep polling
  await sleep(POLL_MS);
}
