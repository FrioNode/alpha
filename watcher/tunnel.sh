#!/bin/bash
# SOCKS tunnel: route the watcher's traffic out via the home PC so
# alpha.date's Cloudflare check passes. Reconnects itself if the link drops.
# Settings come from ../config.json (shared.tunnel.*).
CFG="$(dirname "$0")/../config.json"
read -r HOST PORT USER LPORT SAI SACM DELAY <<EOF
$(node -e "const c=require(process.argv[1]).shared.tunnel;console.log([c.host,c.port,c.user,c.localPort,c.serverAliveInterval,c.serverAliveCountMax,c.reconnectDelaySec].join(' '))" "$CFG")
EOF
while true; do
  ssh -D "127.0.0.1:$LPORT" -N -o "ServerAliveInterval=$SAI" -o "ServerAliveCountMax=$SACM" -o ExitOnForwardFailure=yes -o StrictHostKeyChecking=accept-new -p "$PORT" "$USER@$HOST"
  sleep "$DELAY"
done
