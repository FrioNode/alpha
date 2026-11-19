# letter-bot — alpha.date letters bot

Sends queued letters (350 in `collect.js`) to men on the Letters list.
One service of the alpha repo — see the root README for setup.

## How it works

- Loads letters from `collect.js` (queue mode, persistent `queue-state.json`).
- Collects online chats from All chats / Chance, applies the letters filter,
  sends one letter per man per round (8 chats/round, 6-min rule).
- Config: `config.json` (this service) + `../config.json` (shared).
  Env vars (`PROXY`, `BROWSER_PATH`, `HEADLESS`) override config.
- Secrets (`ALPHA_EMAIL`, `ALPHA_PASSWORD`) come from `../alpha.env`.

## Run

`./run.sh` (headed under Xvfb — the letters filter never loads headless).
In production it runs under PM2, started/stopped by the shift crontab.
