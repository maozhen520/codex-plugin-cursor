#!/usr/bin/env bash
# Run one Codex-side skill in Terminal.app and capture a real window screenshot.
set -euo pipefail

NAME="${1:?name e.g. 01-cursor-setup}"
PROMPT="${2:?prompt}"
PLUGIN_REPO=/Users/maozhen/Documents/codex-plugin-cursor
WORKDIR="$PLUGIN_REPO/docs/e2e-fixture"
LOGS="$PLUGIN_REPO/docs/e2e-logs"
SHOTS="$PLUGIN_REPO/docs/e2e-screenshots/2026-07-15"
SCRIPT="$LOGS/tmp-run-${NAME}.sh"
LOG="$LOGS/codex-side-${NAME}.txt"
PNG="$SHOTS/${NAME}.png"
TITLE="Codex E2E ${NAME}"
DONE="$LOGS/tmp-done-${NAME}"
PROMPT_FILE="$LOGS/tmp-prompt-${NAME}.txt"

export CODEX_CURSOR_DATA_DIR="${CODEX_CURSOR_DATA_DIR:-$LOGS/data-codex-side}"
export CODEX_CURSOR_SESSION_ID="${CODEX_CURSOR_SESSION_ID:-e2e-codex-side-2026-07-15}"
mkdir -p "$LOGS" "$SHOTS" "$CODEX_CURSOR_DATA_DIR"
rm -f "$DONE" "$LOG"
printf '%s' "$PROMPT" > "$PROMPT_FILE"

cat > "$SCRIPT" <<EOF
#!/usr/bin/env bash
set -uo pipefail
export CODEX_CURSOR_DATA_DIR=$(printf %q "$CODEX_CURSOR_DATA_DIR")
export CODEX_CURSOR_SESSION_ID=$(printf %q "$CODEX_CURSOR_SESSION_ID")
cd $(printf %q "$WORKDIR")
clear
echo "=== ${TITLE} ==="
echo
PROMPT=\$(cat $(printf %q "$PROMPT_FILE"))
set +e
codex exec --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox -m gpt-5.5 "\$PROMPT" </dev/null 2>&1 | tee $(printf %q "$LOG")
EC=\${PIPESTATUS[0]}
set -e
echo
echo "=== DONE exit=\$EC ==="
touch $(printf %q "$DONE")
sleep 45
EOF
chmod +x "$SCRIPT"

# Launch via open to avoid AppleScript quoting issues with Chinese locale Terminal
osascript -e 'tell application "Terminal" to activate'
osascript -e "tell application \"Terminal\" to do script \"exec $(printf %q "$SCRIPT")\""
sleep 1
osascript -e "tell application \"Terminal\" to set custom title of front window to \"${TITLE}\""

WAITED=0
MAX=540
while [[ $WAITED -lt $MAX ]]; do
  if [[ -f "$DONE" ]]; then
    break
  fi
  sleep 3
  WAITED=$((WAITED + 3))
done
if [[ ! -f "$DONE" ]]; then
  echo "timeout waiting for $NAME" >&2
  exit 1
fi

sleep 2
osascript -e 'tell application "Terminal" to activate' >/dev/null
sleep 1

WID=$(swift "$LOGS/find-terminal-window.swift" "$NAME" || true)
if [[ -z "${WID:-}" ]]; then
  WID=$(swift "$LOGS/find-terminal-window.swift" "Codex E2E" || true)
fi
if [[ -z "${WID:-}" ]]; then
  echo "could not find Terminal window" >&2
  exit 1
fi
echo "WID=$WID name=$NAME"
screencapture -x -l "$WID" "$PNG"
ls -la "$PNG" "$LOG"

osascript -e 'tell application "Terminal" to close front window saving no' >/dev/null 2>&1 || true
echo "OK $NAME"
