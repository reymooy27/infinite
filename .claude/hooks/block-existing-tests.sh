#!/bin/bash
# PreToolUse hook for Edit|Write (Claude Code): block changes to tests that
# already exist on the base branch. New test files are fine.
path=$(jq -r '.tool_input.file_path')
rel=${path#"$CLAUDE_PROJECT_DIR"/}
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 2
base=main
git rev-parse --verify --quiet main >/dev/null || base=master
if [[ "$rel" =~ (^|/)(tests?|__tests__)/|\.(test|spec|check)\. ]] && git cat-file -e "$base:$rel" 2>/dev/null; then
  echo "Blocked: $rel is an existing test on $base. Add a new test file instead." >&2
  exit 2
fi
