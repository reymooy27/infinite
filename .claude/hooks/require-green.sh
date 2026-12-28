#!/bin/bash
# Stop hook (Claude Code): refuse to finish a turn while the repo is red.
# Reads the hook payload on stdin; exit 2 blocks the stop and feeds stderr back.
input=$(cat)
[ "$(echo "$input" | jq -r '.stop_hook_active')" = "true" ] && exit 0
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 2

# Every check this project owns (see AGENTS.md): checks, lint, typecheck.
if ! out=$(npm test 2>&1 && npm run lint 2>&1 && npm run typecheck 2>&1); then
  echo "Checks failed. Fix the code, not the tests." >&2
  echo "$out" | tail -30 >&2
  exit 2
fi
