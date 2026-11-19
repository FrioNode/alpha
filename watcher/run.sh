#!/bin/bash
# watcher: likes + profile views get a flirty opener. Config in config.json
# (+ ../config.json); secrets from ../alpha.env (sourced, never printed).
cd "$(dirname "$0")" || exit 1
set -a; source ../alpha.env; set +a
exec xvfb-run -a node watch.cjs
