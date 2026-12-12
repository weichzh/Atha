#!/usr/bin/env bash
# Repeatable reader checks for a selected change; no GUI or build.
set -euo pipefail

usage() { printf '%s\n' 'Usage: scripts/check-reader-scope.sh {interaction|messages|shelf}'; }
if [[ $# == 1 && ( $1 == --help || $1 == -h ) ]]; then usage; exit 0; fi
if (($# != 1)); then usage >&2; exit 2; fi
case "$1" in
  interaction) tests=(reader/web/{interaction,navigation,selection}.test.mjs) ;;
  messages) tests=(reader/web/{conversations,message-store}.test.mjs reader/app/tests/message-{annotations,doc,markdown}.test.ts reader/app/tests/notes-markdown.test.ts) ;;
  shelf) tests=(reader/app/tests/{library-organization,shelf-browse,shelf-reading,shelf-session}.test.ts) ;;
  *) usage >&2; exit 2 ;;
esac
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
mise exec -- node --test "${tests[@]}"
exec mise exec -- pnpm --dir reader/app check
