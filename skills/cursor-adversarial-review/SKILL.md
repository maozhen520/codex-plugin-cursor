---
name: cursor-adversarial-review
description: Run a steerable read-only Cursor review that challenges design choices and assumptions.
disable-model-invocation: true
---

This command is review-only. Do not fix issues or apply patches.

Run this shell snippet exactly once and return the complete stdout verbatim.

```bash
plugin_root="${PLUGIN_ROOT:-}"
if [ -z "$plugin_root" ]; then
  plugin_root="$(ls -d "$HOME"/.codex/plugins/cache/cursor-companion-dev/cursor-companion/*/ 2>/dev/null | sort -V | tail -1)"
  plugin_root="${plugin_root%/}"
fi
if [ -z "$plugin_root" ] || [ ! -f "$plugin_root/scripts/cursor-companion.mjs" ]; then
  echo "Could not resolve PLUGIN_ROOT for cursor-companion" >&2
  exit 1
fi
node "$plugin_root/scripts/cursor-companion.mjs" adversarial-review
```

Append the user's arguments as separate argv elements, including any focus text. Never interpolate the raw argument string with `eval`.
