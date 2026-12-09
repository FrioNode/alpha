#!/bin/bash
# Run the API letter bot (no browser). Uses curl transport via api-client.
# Refresh credentials first if the token is expired: see ../api-lib/auth-refresh.mjs
export PATH=/home/frio/.nvm/versions/node/v22.22.3/bin:/home/frio/.local/share/pnpm/bin:/home/frio/.local/bin:/home/frio/.nvm/versions/node/v22.22.3/bin:/home/frio/.local/share/pnpm/bin:/home/frio/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/games
cd "."
node api-letter.mjs ""
