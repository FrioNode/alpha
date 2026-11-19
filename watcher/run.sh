#!/bin/bash
# Run the alpha.date notification watcher headed under Xvfb.
# Config lives in config.json (+ ../config.json); secrets in ../alpha.env.
cd "$(dirname "$0")" || exit 1
if [ -f ../alpha.env ]; then set -a; . ../alpha.env; set +a; fi
exec xvfb-run -a node watch.js
