#!/usr/bin/env bash
# Refresh the alpha API token (real browser login) before the shift,
# so the token (~9h) covers 16:00-00:00 EAT. Creds stay on nagato.
# xvfb-run -a picks a free display (plain xvfb-run failed Dec 11-12 when
# the default display was taken). Retries: a single browser wait timeout
# must not leave an expired token for the shift.
set -u
DIR="$HOME/x/alpha"
LOG="$DIR/logs/token-refresh.log"
mkdir -p "$DIR/logs"
export PATH=$HOME/.nvm/versions/node/v22.22.3/bin:$HOME/.local/share/pnpm/bin:$HOME/.local/bin:$PATH
{
  echo "$(date '+%Y-%m-%d %H:%M:%S %Z') token refresh (alpha): running auth-refresh"
  cd "$DIR" || exit 1
  ok=0
  for i in 1 2 3; do
    if xvfb-run -a node api-lib/auth-refresh.mjs; then ok=1; break; fi
    echo "$(date '+%Y-%m-%d %H:%M:%S %Z') attempt $i failed, retrying in 20s"
    sleep 20
  done
  if [ "$ok" = 1 ]; then
    echo "$(date '+%Y-%m-%d %H:%M:%S %Z') new token expires: $(python3 -c 'import json; print(json.load(open("api-creds.json")).get("token_expires_at"))')"
    echo "$(date '+%Y-%m-%d %H:%M:%S %Z') done"
  else
    echo "$(date '+%Y-%m-%d %H:%M:%S %Z') FAILED after 3 attempts - token NOT refreshed"
  fi
} >> "$LOG" 2>&1
