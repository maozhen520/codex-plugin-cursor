---
name: cursor-result-handling
description: Render Cursor job statuses and results without losing findings, errors, or resume commands.
user-invocable: false
---

When presenting `$cursor-status` or `$cursor-result` output:
- Preserve job IDs, status, phase, summaries, and follow-up commands.
- Do not summarize away review findings or file paths.
- Include `agent resume <chat-id>` when a Cursor chat ID is present.
