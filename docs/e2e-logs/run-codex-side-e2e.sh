#!/usr/bin/env bash
# Real Codex-side E2E: each $cursor-* skill invoked via `codex exec`, Terminal screenshot.
set -euo pipefail

PLUGIN_REPO=/Users/maozhen/Documents/codex-plugin-cursor
WORKDIR="$PLUGIN_REPO/docs/e2e-fixture"
LOGS="$PLUGIN_REPO/docs/e2e-logs"
SHOTS="$PLUGIN_REPO/docs/e2e-screenshots/2026-07-15"
CACHE_ROOT=/Users/maozhen/.codex/plugins/cache/cursor-companion-dev/cursor-companion/0.1.0
export CODEX_CURSOR_DATA_DIR="$LOGS/data-codex-side"
export CODEX_CURSOR_SESSION_ID="e2e-codex-side-2026-07-15"
mkdir -p "$LOGS" "$SHOTS" "$CODEX_CURSOR_DATA_DIR"

# Keep installed plugin in sync
rsync -a --delete \
  --exclude '.git/' --exclude 'node_modules/' --exclude 'docs/e2e-logs/data/' --exclude 'docs/e2e-logs/data-codex-side/' --exclude 'docs/e2e-fixture/.git/' \
  "$PLUGIN_REPO/" "$CACHE_ROOT/"

run_codex_skill() {
  local name="$1"
  local prompt="$2"
  local log="$LOGS/codex-side-${name}.txt"
  local png="$SHOTS/${name}.png"
  local title="Codex E2E · ${name}"

  echo "==== ${name} ===="

  # Launch Terminal and run the real Codex invocation there so the screenshot is authentic.
  local cmd
  cmd=$(cat <<EOS
export CODEX_CURSOR_DATA_DIR=$(printf %q "$CODEX_CURSOR_DATA_DIR");
export CODEX_CURSOR_SESSION_ID=$(printf %q "$CODEX_CURSOR_SESSION_ID");
cd $(printf %q "$WORKDIR");
clear;
echo '=== ${title} ===';
echo;
codex exec --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox -m gpt-5.5 $(printf %q "$prompt") </dev/null 2>&1 | tee $(printf %q "$log");
echo;
echo '[capture window now]';
sleep 12;
exit
EOS
)

  osascript <<EOF
tell application "Terminal"
  activate
  set newTab to do script "${cmd//$'\n'/; }"
  set custom title of front window to "${title}"
end tell
EOF

  # Wait for log to appear and stabilize (command finished writes EXIT-ish content)
  local waited=0
  local max_wait=420
  while [[ $waited -lt $max_wait ]]; do
    if [[ -f "$log" ]] && rg -q "tokens used|^EXIT:|Status: ready|E2E_CURSOR_TASK_OK|Cursor Transfer|Cancelled |Verdict:|No finished|Active jobs|needs-attention|approve" "$log" 2>/dev/null; then
      # Prefer waiting for tokens used which marks Codex turn completion
      if rg -q "tokens used" "$log" 2>/dev/null; then
        sleep 3
        break
      fi
    fi
    sleep 3
    waited=$((waited + 3))
  done

  # Capture the front Terminal window via CGWindow list
  python3 - <<'PY' "$title" "$png"
import json, subprocess, sys
from pathlib import Path
title, out = sys.argv[1], sys.argv[2]
raw = subprocess.check_output(["python3", "-c", """
import Quartz
opts = Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements
wins = Quartz.CGWindowListCopyWindowInfo(opts, Quartz.kCGNullWindowID)
print([(int(w.get('kCGWindowNumber',0)), w.get('kCGWindowOwnerName',''), w.get('kCGWindowName','')) for w in wins if w.get('kCGWindowOwnerName')=='Terminal'])
"""], text=True)
# Fallback using screencapture + osascript bounds if Quartz helper fails
try:
    import Quartz
    opts = Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements
    wins = Quartz.CGWindowListCopyWindowInfo(opts, Quartz.kCGNullWindowID) or []
    candidates = []
    for w in wins:
        if w.get("kCGWindowOwnerName") != "Terminal":
            continue
        name = w.get("kCGWindowName") or ""
        wid = int(w.get("kCGWindowNumber") or 0)
        candidates.append((0 if title.split("·")[-1].strip() in name or title in name else 1, wid, name))
    candidates.sort()
    if not candidates:
        # any Terminal window
        for w in wins:
            if w.get("kCGWindowOwnerName") == "Terminal":
                candidates.append((1, int(w["kCGWindowNumber"]), w.get("kCGWindowName") or ""))
                break
    if not candidates:
        raise SystemExit("no Terminal window found")
    wid = candidates[0][1]
    subprocess.check_call(["screencapture", "-x", "-l", str(wid), out])
    print(f"wrote {out} window={wid}")
except Exception as e:
    # Last resort: capture front window via screencapture -W is interactive; use fullscreen of main display no.
    # Use osascript to tell Terminal to activate then screencapture selected window id from AppleScript.
    print("quartz capture failed:", e, file=sys.stderr)
    wid = subprocess.check_output([
        "osascript", "-e", 'tell application "Terminal" to id of front window'
    ], text=True).strip()
    # AppleScript id != CGWindowID on many macOS versions; try anyway then fall back to UI screenshot of Terminal app
    rc = subprocess.call(["screencapture", "-x", "-l", wid, out])
    if rc != 0 or not Path(out).exists() or Path(out).stat().st_size < 1000:
        # Capture all windows of Terminal using screencapture -l for each from Swift/python Quartz without pyobjc:
        # use `swift` one-liner if available
        swift = r'''
import Cocoa
import CoreGraphics
let opts = CGWindowListOption(arrayLiteral: .optionOnScreenOnly, .excludeDesktopElements)
let list = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as! [[String: Any]]
let term = list.filter { ($0["kCGWindowOwnerName"] as? String) == "Terminal" }
guard let first = term.first, let wid = first["kCGWindowNumber"] as? Int else {
  fputs("no terminal\n", stderr); exit(1)
}
let dest = CommandLine.arguments[1]
let img = CGWindowListCreateImage(.null, [.optionIncludingWindow], CGWindowID(wid), [.boundsIgnoreFraming, .bestResolution])
guard let img else { fputs("image nil\n", stderr); exit(2) }
let url = URL(fileURLWithPath: dest) as CFURL
guard let dest2 = CGImageDestinationCreateWithURL(url, kUTTypePNG, 1, nil) else { exit(3) }
CGImageDestinationAddImage(dest2, img, nil)
CGImageDestinationFinalize(dest2)
print("swift wrote \(dest) window=\(wid)")
'''
        subprocess.check_call(["swift", "-e", swift, out])
    print(f"wrote {out}")
PY

  # Close the finished terminal window to avoid clutter
  osascript -e 'tell application "Terminal" to close front window' || true
  sleep 1
}

# 01 setup already done in prior run — re-run for authentic Terminal screenshot
run_codex_skill "01-cursor-setup" \
  'Invoke the skill $cursor-setup exactly once. Follow its instructions and return the complete command stdout verbatim with no summary.'

run_codex_skill "02-cursor-review" \
  'Invoke the skill $cursor-review exactly once with arguments: --wait --scope working-tree. Return the complete command stdout verbatim.'

run_codex_skill "03-cursor-adversarial-review" \
  'Invoke the skill $cursor-adversarial-review exactly once with arguments: --wait --scope working-tree. Return the complete command stdout verbatim.'

run_codex_skill "04-cursor-task" \
  'Invoke the skill $cursor-task exactly once with arguments: --write Do not modify any files. Reply with exactly this single token and nothing else: E2E_CURSOR_TASK_OK. Return the complete command stdout verbatim.'

run_codex_skill "05-cursor-transfer" \
  "Invoke the skill \$cursor-transfer exactly once with arguments: --source $LOGS/sample-codex-session.jsonl. Return the complete command stdout verbatim."

run_codex_skill "06-cursor-status" \
  'Invoke the skill $cursor-status exactly once with no extra arguments. Return the complete command stdout verbatim.'

run_codex_skill "07-cursor-result" \
  'Invoke the skill $cursor-result exactly once with no extra arguments. Return the complete command stdout verbatim.'

# Cancel: start background job via companion directly under Codex session env, then cancel via skill
BG_OUT="$LOGS/codex-side-08-cancel-start.txt"
(
  cd "$WORKDIR"
  PLUGIN_ROOT="$CACHE_ROOT" node "$CACHE_ROOT/scripts/cursor-companion.mjs" task --background --write \
    "Spend a long time carefully re-reading app.js repeatedly. Eventually reply CANCEL_SHOULD_NOT_COMPLETE. Do not finish quickly." \
    | tee "$BG_OUT"
)
BG_ID=$(python3 - <<'PY'
import json, os
from pathlib import Path
root = Path(os.environ["CODEX_CURSOR_DATA_DIR"]) / "state"
jobs = []
for p in root.rglob("state.json"):
    try:
        jobs.extend(json.loads(p.read_text()).get("jobs") or [])
    except Exception:
        pass
active = [j for j in jobs if j.get("status") in ("queued", "running")]
print(active[0]["id"] if active else "")
PY
)
echo "BG_ID=$BG_ID" | tee -a "$BG_OUT"
if [[ -z "$BG_ID" ]]; then
  echo "failed to start background job" >&2
  exit 1
fi
run_codex_skill "08-cursor-cancel" \
  "Invoke the skill \$cursor-cancel exactly once with argument: ${BG_ID}. Return the complete command stdout verbatim."

echo "ALL_DONE"
ls -la "$SHOTS"/0*.png
