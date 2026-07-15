---
name: cursor-setup
description: Check the local Cursor Agent CLI, authentication, and optional review-gate configuration.
disable-model-invocation: true
---

Run this shell snippet exactly once. Resolve the plugin root first, then invoke the companion runtime. Return the complete stdout verbatim.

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
node "$plugin_root/scripts/cursor-companion.mjs" setup
```

Append each user argument as a separate argv element after `setup`. Never interpolate the raw argument string with `eval`. Do not install packages unless the runtime output explicitly asks the user to do so.
