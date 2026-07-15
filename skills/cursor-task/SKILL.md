---
name: cursor-task
description: Delegate investigation, implementation, or follow-up work to the Cursor Agent CLI.
disable-model-invocation: true
---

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
node "$plugin_root/scripts/cursor-companion.mjs" task
```

Append the user's arguments as separate argv elements. Add `--write` unless the user explicitly requests read-only work. Never interpolate the raw argument string with `eval`.

For continuation requests (`--resume`, `--resume-last`), pass those flags through. For a fresh run, pass `--fresh`.
