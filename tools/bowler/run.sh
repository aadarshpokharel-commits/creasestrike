#!/usr/bin/env bash
# usage: tools/bowler/run.sh <script.py> [args]   (needs BLENDER, BOWLER_WORK, BOWLER_ASSETS, BLENDER_USER_RESOURCES)
set -euo pipefail
script="$1"; shift
"${BLENDER:-blender}" -b --python-exit-code 1 -P "$(dirname "$0")/$script" -- "$@"
