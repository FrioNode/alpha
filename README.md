# alpha — alpha.date operator bots

Bots for the alpha.date operator shift. **Nothing here is tied to a
specific shift time** — wherever it says "shift start" or "shift end",
use your own hours. (The cron table in Step 5 is one example setup for a
16:00–00:00 EAT shift; move the times to match yours.) Private repo —
not open source, do not publish.

This is the only doc. Follow the steps **in order** and you will not get
stuck. The short version of a whole shift is one command:

```bash
pnpm run shift
```

That does: profiles online → start bots → trigger senders. (Authentication
is Step 1 below — cron does it before the shift; run it by hand first if
you are starting outside the schedule.)
Everything below explains each piece, how to keep it running, and how to
stop it cleanly.

---

## The bots

| Command | PM2 name (alpha / alpha2) | What it does |
|---|---|---|
| `pnpm run letter` | `api-letter` / `api-letter2` | Sends letters to men on the Letters list |
| `pnpm run chance` | `api-chance` / `api-chance2` | Re-engagement first messages to the Chance list |
| `pnpm run liker` | `api-watcher` / `api-watcher2` | API watcher: likes + winks get an opener (no browser) |
| `pnpm run watcher` | `watcher` / `watcher2` | Browser watcher: tray likes + profile views get an opener |
| `pnpm run sender` | — (one-time, no PM2) | Invite senders: see Step 4 |

Two accounts run the **same code** in two folders: `~/x/alpha` and
`~/x/alpha2`. The only difference is `alpha.env` (login) and the PM2 names
(alpha2 names end in `2`). Every command below is run **inside the account
folder** you mean. Do alpha first, then repeat in alpha2.

On alpha2, letter/chance/liker automatically **skip male models**
(`man_profile` flag). The sender does **not** skip them — their invite
templates target women.

---

## Step 0 — Setup (once per machine)

You need: Node, pnpm, PM2, Brave browser, Xvfb, curl.

```bash
git clone https://github.com/frionode/alpha.git ~/x/alpha
cd ~/x/alpha
pnpm install
cp config.example.json config.json   # fill in your values
```

Create `alpha.env` in the folder root (never committed, never shared):

```bash
ALPHA_EMAIL=OPxxxxxxxxxx@alpha.date
ALPHA_PASSWORD="your-password"
```

> ⚠️ If the password contains `#` or `&`, it **must** be in double quotes,
> otherwise it gets cut off at the `#` and login silently fails.

For the second account, copy the folder to `~/x/alpha2` and put that
account's login in its `alpha.env`.

**Shift hours are env config, not code.** Copy `alpha.env.example` to
`alpha.env` and set your own timezone + local shift times:

```bash
TIMEZONE=Africa/Nairobi
SHIFT_START=16:00
SHIFT_END=24:00
```

The team runs 3 shifts a day at the same absolute times from different
countries, so each operator converts once. For the 16:00–24:00 EAT shift:

| Country | TIMEZONE | SHIFT_START | SHIFT_END |
|---|---|---|---|
| Kenya | `Africa/Nairobi` | 16:00 | 24:00 |
| Nigeria | `Africa/Lagos` | 14:00 | 22:00 |
| India | `Asia/Kolkata` | 18:30 | 02:30 |
| Ukraine | `Europe/Kyiv` | 15:00 | 23:00 |

(Other shifts: add/subtract 8 hours. Ukraine: 16:00–24:00 in summer
daylight time. Minutes matter — India's half-hour offset is exactly why
times are HH:MM, and SHIFT_END can wrap past midnight.)

Chance sending windows and the liker's shift guard read these. Timezone
handling uses Node's built-in Intl IANA database — no extra package.
Restart the bots after changing them. `config.json` `shared.shift` still
works as a fallback; env wins.

**Windows / macOS:** supported. The browser is auto-detected
(Brave/Chrome standard install paths per OS) — set `BROWSER_PATH` in
`alpha.env` only if yours is unusual. `pnpm run refresh` handles Xvfb on
headless Linux and runs directly on Windows/macOS. Fresh machine:
`pnpm install`, fill `alpha.env`, then `pnpm run setup` once to create
the PM2 definitions. Windows 10+ ships curl, which the API client needs.
No black console windows: PM2 apps and curl run with `windowsHide`, and
the watcher browser is headless on Windows. To hide the login browser
too, set `HEADLESS=true` in `alpha.env` (if login then fails, remove it
— some accounts need the visible browser for the captcha check).

---

## Step 1 — Authentication (before every shift)

The API needs a login token (JWT, lasts **~9 hours**) plus a Cloudflare
cookie. Only a real browser login can mint the token, so this step opens a
headless browser, logs in (or reuses the saved session), and writes
`api-creds.json`.

```bash
cd ~/x/alpha
pnpm run refresh
```

Good output ends like this:

```
LOGIN OK            (or: ALREADY LOGGED IN)
WROTE .../api-creds.json
account: OPxxxxxxxxxx@alpha.date
token expires: 2026-12-12T22:20:08.000Z
```

**Check two things:** the `account:` line is the account you expect, and
`token expires` is after your shift ends (times shown are UTC — convert
to your timezone). The token lasts ~9 hours, so refresh shortly before
the shift, not hours ahead.
If the browser profile was logged into the *other* account, the script
detects the mismatch, wipes the session, and logs in fresh — it will never
write the wrong account's token.

Rules that matter:

- **Bots cache the token when they start.** If you refresh while bots are
  running, restart the bots or they keep using the old token.
- Cron can do this for you: schedule `scripts/refresh-token.sh` ~15
  minutes before shift start (3 retries built in). A safety copy on a
  second machine, a few minutes earlier, pushing fresh creds to the main
  host means a power cut does not kill authentication.
- Token expired mid-shift (bots logging 401/403)? Run `pnpm run refresh`,
  then `pnpm run stop && pnpm run bots`.

---

## Step 2 — Turn the profiles online

**If the profiles are offline, every bot is useless** — sends fail and
nobody sees the models. Profiles also drop offline automatically after
**~2 minutes of inactivity**, which is why this step exists.

```bash
pnpm run online
```

```
profiles=17 onlineBefore=10/17
setProfilesOnlineByIds -> {"status":true,...}
onlineAfter=17/17
```

One API call (`POST /operator/setProfilesOnlineByIds`) flips all profiles
on — the same as the master switch in the UI dropdown. `onlineAfter` must
equal the profile count. (`pnpm run offline` turns them all off.)

---

## Step 3 — Start the bots

```bash
pnpm run bots        # letter + chance + liker + watcher, under PM2
pm2 list             # verify: all four "online"
pm2 logs api-letter  # watch one bot's output (Ctrl+C to exit)
```

Or start them one at a time: `pnpm run letter`, `pnpm run chance`,
`pnpm run liker`, `pnpm run watcher`.

Bots run under **PM2 only** — never nohup, never a bare `node` in a
terminal you might close. PM2 names: alpha uses `api-letter`, `api-chance`,
`api-watcher`, `watcher`; alpha2 adds a `2` (`api-letter2`, …).

---

## Step 4 — Trigger the invite senders (one-time)

Senders are **not** a running bot. They are triggered once each time the
profiles are turned online:

```bash
pnpm run sender
```

For every profile it checks the saved invite templates:

- **Template saved + profile online + no sender running** → starts it.
- **Blank (no template)** → adds one from `api-sender-bot/templates.json`
  (rotating through the list), then starts it.
- **Already running** → skips. Safe to run again; it never double-starts.
- **Offline** → template is made ready, start waits until profiles are on.

Edit `api-sender-bot/templates.json` to change the precreated messages.
`pnpm run sender:dry` shows what it *would* do without sending anything.

**Every time you turn profiles on again, run `pnpm run sender` again.**

---

## Step 5 — The whole shift in one command

```bash
cd ~/x/alpha  && pnpm run shift
cd ~/x/alpha2 && pnpm run shift
```

`shift` = `online` → `bots` → `sender`, in that order. (Authentication is
Step 1 — cron handles it before the shift, or run `pnpm run refresh`
first if you are starting by hand.)

Example daily automation for a 16:00–00:00 EAT shift — shift every time
by the same offset for different hours:

| When | What |
|---|---|
| ~25 min before shift | Safety token refresh on second machine (both accounts) |
| ~15 min before shift | Token refresh alpha, then alpha2 a few minutes later |
| Shift start | `scripts/start-bots-shift.sh` starts the bots |
| Shift end (+5 min repeat) | `scripts/stop-bots-midnight.sh` stops them |

---

## Keeping it online during the shift

Check these when something feels off, in this order:

1. **Profiles online?** `pnpm run online` — if the count dropped, this
   fixes it; then `pnpm run sender` to re-trigger senders.
2. **Bots alive?** `pm2 list` — all `online`, restart counts not climbing.
3. **Bots actually sending?** `pm2 logs api-letter --lines 30` — look for
   recent sends, not repeated errors.
4. **Token still valid?** Check `token_expires_at` in `api-creds.json`.
   Expired → Step 1, then restart bots.

### Power outage / failover

Nagato is the primary host; Azure and penguin are failover only.

1. Confirm nagato is really down (bots must never run in two places at
   once — that double-sends).
2. On the failover host, in each account folder:
   `pnpm run refresh && pnpm run shift`
3. Profiles drop offline every ~2 idle minutes, so while failover is
   being set up, repeat `pnpm run online && pnpm run sender` as needed.
4. **When power returns:** stop the failover copies first
   (`pnpm run stop`), then start nagato (`pnpm run shift`).

---

## Stopping at the end of the shift

```bash
cd ~/x/alpha  && pnpm run stop && pnpm run offline
cd ~/x/alpha2 && pnpm run stop && pnpm run offline
pm2 list   # verify: all stopped
```

Cron stops the bots at shift end, but if you started anything by hand,
stop it by hand and verify with `pm2 list`. Stopped means stopped — do
not leave test runs running.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Bots log 401/403, nothing sends | Token expired → `pnpm run refresh`, then `pnpm run stop && pnpm run bots` |
| `xvfb-run: Xvfb failed to start` | Always use `xvfb-run -a` (the `refresh` command already does) |
| Sends fail, profiles show offline | `pnpm run online`, then `pnpm run sender` |
| Sender starts 0 | Everything already running, or profiles offline — check Step 2 |
| `409 no connection with this user` | Normal per-chat noise, ignore |
| Wrong `account:` after refresh | Script self-heals; if it errors, delete the `/tmp/alpha*-api-probe` browser profile and refresh again |
| Login fails with correct password | Password with `#`/`&` not double-quoted in `alpha.env` |
| PM2 shows duplicate bots | `pm2 delete <name>` the extra, keep one of each |

---

## Layout

- `api-letter-bot/`, `api-chance-bot/`, `api-watcher/`, `watcher/` — the bots
- `api-sender-bot/` — one-time sender job + `templates.json`
- `api-lib/` — shared API client (curl transport; Node fetch is blocked by
  Cloudflare) + `auth-refresh.mjs`
- `scripts/` — `set-online.mjs`, token refresh + shift start/stop scripts
- `config.json` — shared config; per-bot `config.json` overrides it
- `alpha.env`, `api-creds.json` — secrets, gitignored, never commit/share
- Runtime state (`*-state.json`, `events.jsonl`, browser profiles) lives
  on the machine, not in git

## Rules

- Adults only. No asking men for money. No minors, ever.
- Red (new) men: flirting only, no erotic media/words, decline
  off-platform contact. Blue/green (ongoing/VIP): erotic OK.
- Letters: everyone on the Letters list is eligible; never the same
  letter twice to the same man; skip blocked men instantly.
- Verified code changes get committed and pushed so any host can pull:
  `git pull` on penguin/Azure before running there.
