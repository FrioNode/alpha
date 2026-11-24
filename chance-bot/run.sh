#!/bin/bash
# chance-bot: re-engagement messages to men on the Chance list. Config in
# ../config.json (shared + chance sections); secrets from ../alpha.env (sourced,
# never printed). Env vars override config (PROXY, BROWSER_PATH, HEADLESS).
cd "$(dirname "$0")" || exit 1
set -a; source ../alpha.env; set +a
exec xvfb-run -a node chance.js
