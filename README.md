# alpha — alpha.date operator bots

Three bots for the alpha.date operator shift (16:00–00:00 EAT), each a
separate microservice. Private repo — not open source, do not publish.

## Layout

- `watcher/` — notification watcher: likes + profile views get a flirty opener.
- `letter-bot/` — sends queued letters (350) to men on the Letters list.
- `chance-bot/` — re-engagement first messages to men on the Chance list.
- `config.json` — shared config (base URL, proxy, browser, timeouts, tunnel, zoom, shared typing/delays).
- `package.json` — one shared manifest (all three services use the same deps).
- `lib/` — shared code: config loader + timestamp parser.
- `<service>/config.json` — per-service config (counts, delays, windows).
- `alpha.env` — secrets only (`ALPHA_EMAIL`, `ALPHA_PASSWORD`). Never committed.

## Setup

1. Copy the templates and fill in your values:
   `cp config.example.json config.json` (and the same in each service dir).
2. Put `alpha.env` at the repo root with `ALPHA_EMAIL` + `ALPHA_PASSWORD`.
3. Install deps once at the root: `npm install` (or `pnpm install`) from this directory.

## Run

Each service has a `run.sh` (sources `../alpha.env`, runs headed under Xvfb).
In production they run under PM2, started/stopped by the shift crontab.

## Config

Shared values live in the root `config.json`; per-service values in
`<service>/config.json` (overrides shared). Env vars override config.
Shared browser args, zoom, typing pauses and common delays live in the
root config — per-service files hold only per-service values.
No value is hardcoded in the `.js` files — if a number needs adjusting,
it lives in a config file.

## Notes

- The watcher uses `tunnel.sh` (SSH SOCKS tunnel to the home PC) as the
  backup route; the primary proxy is set in `config.json`.
- Runtime state (`*-state.json`, `events.jsonl`, browser profiles) is
  gitignored — it lives on the machine, not in the repo.
- The watcher is CommonJS (`watch.cjs`); the two bots are ESM (`.js`).
  The root `package.json` is `type: module`.
