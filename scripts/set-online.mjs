// set-online.mjs — turn ALL allocated profiles online (or offline with --off)
// in one API call: POST /operator/setProfilesOnlineByIds {online, externalIds}
// This is the master switch from the UI dropdown. Profiles drop offline
// after ~2 min inactivity, so run this at shift start / during failover,
// then `pnpm run sender` to trigger invite senders.
import { apiGet, apiPost } from "../api-lib/api-client.mjs";

const off = process.argv.includes("--off");
const dry = process.argv.includes("--dry");
const profilesRaw = await apiGet("/operator/profiles");
const profiles = Array.isArray(profilesRaw) ? profilesRaw : profilesRaw.profiles || [];
const before = profiles.filter((p) => p.online).length;
console.log(`profiles=${profiles.length} onlineBefore=${before}/${profiles.length}`);
if (dry) { console.log(`[dry] would set online=${!off} for ${profiles.length} profiles`); process.exit(0); }
const res = await apiPost("/operator/setProfilesOnlineByIds", {
  online: !off,
  externalIds: profiles.map((p) => p.external_id),
});
console.log("setProfilesOnlineByIds ->", JSON.stringify(res).slice(0, 200));
const afterRaw = await apiGet("/operator/profiles");
const after = Array.isArray(afterRaw) ? afterRaw : afterRaw.profiles || [];
console.log(`onlineAfter=${after.filter((p) => p.online).length}/${after.length}`);
