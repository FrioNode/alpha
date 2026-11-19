// Timestamp parser (shared by letter-bot + chance-bot): approx minutes
// since a chat's last message. Infinity if unparseable.
// NOTE: clock times ("8:22 pm") ignore the am/pm suffix. Known limitation,
// kept as-is — the sent-state / queue still prevents duplicates.
const MIN_PER_HOUR = 60;
const MIN_PER_DAY = 1440;
const MS_PER_MIN = 60000;

function parseLastMessageMinutes(timeStr) {
    if (!timeStr) return Infinity;
    const s = String(timeStr).toLowerCase().trim();
    if (!s) return Infinity;

    if (s.includes("just now") || s === "now" || s === "a moment ago") return 0;

    let m = s.match(/(\d+)\s*m(in|inute|inutes)?\b/);
    if (m) return parseInt(m[1], 10);

    m = s.match(/(\d+)\s*h(our|ours|r|rs)?\b/);
    if (m) return parseInt(m[1], 10) * MIN_PER_HOUR;

    m = s.match(/(\d+)\s*d(ay|ays)?\b/);
    if (m) return parseInt(m[1], 10) * MIN_PER_DAY;

    if (s.includes("yesterday")) return MIN_PER_DAY;

    m = s.match(/^(\d{1,2}):(\d{2})/);
    if (m) {
        const now = new Date();
        const then = new Date();
        then.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0);
        let diff = (now - then) / MS_PER_MIN;
        if (diff < 0) diff += MIN_PER_DAY;
        return diff;
    }

    return Infinity;
}

module.exports = { parseLastMessageMinutes };
