#!/usr/bin/env bash
# Capture a real Terminal.app window screenshot for one Codex-side command.
set -euo pipefail

TITLE="${1:?title}"
OUT_PNG="${2:?out png}"
CMD="${3:?command}"
WORKDIR="${4:?workdir}"

osascript <<EOF
tell application "Terminal"
  activate
  do script "clear; printf '\\n=== ${TITLE} ===\\n\\n'; cd $(printf %q "$WORKDIR"); ${CMD}; printf '\\n\\n[done] press return is not needed\\n'; sleep 8"
  delay 1
  set frontWindow to front window
  set custom title of frontWindow to "${TITLE}"
end tell
EOF

# Wait for command to produce output; caller should size this appropriately via sleep before calling,
# but give Terminal a moment to open.
sleep 2

# Find Terminal window id and capture it
WIN_ID=$(osascript -e 'tell application "Terminal" to id of front window' 2>/dev/null || true)
if [[ -n "${WIN_ID}" ]]; then
  # screencapture -l wants CGWindowID; AppleScript id may work on some macOS versions
  if ! screencapture -x -l "${WIN_ID}" "${OUT_PNG}" 2>/dev/null; then
    # Fallback: interactive-less whole screen cropped is unacceptable; try window name capture
    screencapture -x -o "${OUT_PNG}" || true
  fi
fi

echo "captured=${OUT_PNG}"
ls -la "${OUT_PNG}" || true
