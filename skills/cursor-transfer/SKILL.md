---
name: cursor-transfer
description: Hand the current Codex conversation off to a resumable Cursor Agent chat.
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
node "$plugin_root/scripts/cursor-companion.mjs" transfer
```

Append `--source <codex-rollout.jsonl>` when the user supplies an explicit transcript path. Never interpolate the raw argument string with `eval`. Preserve the `agent resume <chat-id>` command in the returned output.
