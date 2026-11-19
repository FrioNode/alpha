#!/bin/bash
# letter-bot: alpha.date letters bot. All config in config.json (+ ../config.json);
# secrets come from ../alpha.env (sourced, never printed). Env vars still
# override config when set (PROXY, BROWSER_PATH, HEADLESS).
cd "$(dirname "$0")"
set -a; source ../alpha.env; set +a
exec xvfb-run -a node newletter.js
