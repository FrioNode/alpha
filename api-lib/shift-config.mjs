// shift-config.mjs — shift hours + timezone, configured per operator.
// Teams run 3 shifts a day at the same absolute times from Nigeria, Kenya,
// India, Ukraine... so each operator sets their own local values in
// alpha.env:
//   TIMEZONE=Asia/Kolkata        (any IANA name: Africa/Nairobi,
//                                 Africa/Lagos, Europe/Kyiv, Asia/Kolkata)
//   SHIFT_START=18:30            (local time, HH:MM; minutes matter for
//   SHIFT_END=02:30               half-hour timezones like India)
// Env wins over config.json shared.shift; defaults 16:00-24:00
// Africa/Nairobi. Timezone handling uses Node's built-in Intl support
// (full IANA database, no extra package to install).
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
dotenv.config({ path: path.join(ROOT, "alpha.env") });

let fileShift = {};
try {
  fileShift = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"))?.shared?.shift || {};
} catch { /* config optional; env/defaults still work */ }

function parseTime(value, fallbackMin) {
  if (value === undefined || value === null || value === "") return fallbackMin;
  if (typeof value === "number") return value * 60;
  const m = String(value).trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
  if (!m) throw new Error(`Bad shift time "${value}" - use HH:MM, e.g. SHIFT_START=18:30`);
  return parseInt(m[1], 10) * 60 + parseInt(m[2] || "0", 10);
}

const timezone = process.env.TIMEZONE || fileShift.timezone || "Africa/Nairobi";
try {
  new Intl.DateTimeFormat("en-US", { timeZone: timezone });
} catch {
  throw new Error(`Bad TIMEZONE "${timezone}" - use an IANA name like Africa/Nairobi, Africa/Lagos, Asia/Kolkata, Europe/Kyiv`);
}

export const SHIFT = {
  timezone,
  startMin: parseTime(process.env.SHIFT_START, parseTime(fileShift.startHour, 16 * 60)),
  endMin: parseTime(process.env.SHIFT_END, parseTime(fileShift.endHour, 24 * 60)),
};
const fmt = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
SHIFT.label = `${fmt(SHIFT.startMin)}-${SHIFT.endMin === 24 * 60 ? "24:00" : fmt(SHIFT.endMin)} ${SHIFT.timezone}`;

const dtf = new Intl.DateTimeFormat("en-GB", {
  timeZone: SHIFT.timezone, hour: "2-digit", minute: "2-digit", hour12: false,
  year: "numeric", month: "2-digit", day: "2-digit",
});
export function nowInShiftZone() {
  const parts = Object.fromEntries(dtf.formatToParts(new Date()).map((p) => [p.type, p.value]));
  return {
    minutes: (parseInt(parts.hour, 10) % 24) * 60 + parseInt(parts.minute, 10),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}
export function inShift() {
  const { minutes } = nowInShiftZone();
  const { startMin, endMin } = SHIFT;
  return endMin > startMin
    ? minutes >= startMin && minutes < endMin
    : minutes >= startMin || minutes < endMin; // wraps past midnight
}
// Hourly sending windows across the shift, e.g. 18:30-19:30, 19:30-20:30...
export function shiftWindows() {
  const span = (SHIFT.endMin - SHIFT.startMin + 24 * 60) % (24 * 60) || 24 * 60;
  const count = Math.ceil(span / 60);
  return Array.from({ length: count }, (_, i) => {
    const start = SHIFT.startMin + i * 60;
    const end = Math.min(start + 60, SHIFT.startMin + span);
    return { start, end, label: `${fmt(start)}-${end % (24 * 60) === 0 && end > start ? "24:00" : fmt(end)}` };
  });
}
export function currentWindowIndex(windows) {
  let { minutes } = nowInShiftZone();
  if (minutes < SHIFT.startMin) minutes += 24 * 60; // after-midnight part of a wrapping shift
  const rel = SHIFT.startMin + ((minutes - SHIFT.startMin + 24 * 60) % (24 * 60));
  const idx = windows.findIndex((w) => rel >= w.start && rel < w.end);
  return idx === -1 ? 0 : idx;
}
