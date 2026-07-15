---
name: cursor-cli-runtime
description: Internal helper contract for calling the cursor-companion runtime from Codex task delegation.
user-invocable: false
---

Use this skill only when delegating work to Cursor through `$cursor-task`.

Resolve plugin root, then invoke exactly one task call:

```bash
plugin_root="${PLUGIN_ROOT:-}"
if [ -z "$plugin_root" ]; then
  plugin_root="$(ls -d "$HOME"/.codex/plugins/cache/cursor-companion-dev/cursor-companion/*/ 2>/dev/null | sort -V | tail -1)"
  plugin_root="${plugin_root%/}"
fi
node "$plugin_root/scripts/cursor-companion.mjs" task
```

Rules:
- Invoke exactly one `task` call per delegation.
- Default to `--write` unless the user explicitly requests read-only behavior.
- Strip `--background` and `--wait` from the natural-language task text; pass them as flags.
- Map `--resume` to `--resume-last`.
- Return stdout unchanged.
