#!/usr/bin/env bash
# Start the alpha API bots at shift start, 16:00 EAT. Run by cron at 16:00 EAT daily.
# Nagato connects directly (no proxy/tunnel). Verifies they come online. Idempotent.
export PATH=$HOME/.nvm/versions/node/v22.22.3/bin:$HOME/.local/share/pnpm/bin:$HOME/.local/bin:$PATH
set -u
LOG="$HOME/x/alpha/logs/start-shift.log"
mkdir -p "$(dirname "$LOG")"
{
  echo "$(date '+%Y-%m-%d %H:%M:%S %Z') shift start: starting api-letter, api-chance"
  pm2 start api-letter api-chance
  sleep 10
  for i in 1 2 3; do
    if pm2 list 2>/dev/null | grep -E "api-(letter|chance)" | grep -q "online"; then
      echo "$(date '+%Y-%m-%d %H:%M:%S %Z') verified online: api-letter api-chance"
      break
    fi
    echo "$(date '+%Y-%m-%d %H:%M:%S %Z') not online yet - retrying start (attempt $i)"
    pm2 start api-letter api-chance
    sleep 10
  done
  pm2 save
  echo "$(date '+%Y-%m-%d %H:%M:%S %Z') done"
} >> "$LOG" 2>&1
