#!/bin/bash
# chance-bot: all settings in config.json; secrets from ../alpha.env.
cd "$(dirname "$0")"
set -a; source ../alpha.env; set +a
exec xvfb-run -a node chance.js
