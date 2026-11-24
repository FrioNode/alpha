#!/bin/bash
# letter-bot: queued letters to men on the Letters list. Config in
# ../config.json (shared + letter sections); secrets from ../alpha.env (sourced,
# never printed). Env vars override config (PROXY, BROWSER_PATH, HEADLESS).
cd "$(dirname "$0")" || exit 1
set -a; source ../alpha.env; set +a
exec xvfb-run -a node newletter.js
