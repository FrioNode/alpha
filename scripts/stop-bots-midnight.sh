#!/usr/bin/env bash
# Stop the alpha API bots at midnight EAT (00:00). Run by cron at 00:00 EAT daily.
# Ensures api-letter and api-chance never keep working past midnight.
# Idempotent: safe to run twice (stopping already-stopped bots is a no-op).
export PATH=$HOME/.nvm/versions/node/v22.22.3/bin:$HOME/.local/share/pnpm/bin:$HOME/.local/bin:$PATH
set -u
LOG="$HOME/x/alpha/logs/stop-midnight.log"
mkdir -p "$(dirname "$LOG")"
{
  echo "$(date '+%Y-%m-%d %H:%M:%S %Z') midnight stop: stopping api-letter api-chance"
  pm2 stop api-letter api-chance
  sleep 5
  for i in 1 2 3; do
    if ! pm2 list 2>/dev/null | grep -E "api-(letter|chance)" | grep -q "online"; then
      echo "$(date '+%Y-%m-%d %H:%M:%S %Z') verified stopped"
      break
    fi
    echo "$(date '+%Y-%m-%d %H:%M:%S %Z') still online - stopping again (attempt $i)"
    pm2 stop api-letter api-chance
    sleep 5
  done
  pm2 save
  echo "$(date '+%Y-%m-%d %H:%M:%S %Z') done"
} >> "$LOG" 2>&1
