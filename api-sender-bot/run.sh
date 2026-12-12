#!/bin/bash
# Run the API invite-sender bot. DRY_RUN=1 logs only; run.sh goes live.
export PATH=/home/frio/.nvm/versions/node/v22.22.3/bin:/home/frio/.local/share/pnpm/bin:/home/frio/.local/bin:/usr/local/bin:/usr/bin:/bin
cd "$(dirname "$0")" || exit 1
DRY_RUN=${DRY_RUN:-0} exec node api-sender.mjs
