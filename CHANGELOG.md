# Changelog

## 0.1.0

- Initial Cursor Companion plugin for Codex.
- Skills: setup, review, adversarial-review, task, transfer, status, result, cancel.
- Shared Node.js runtime backed by the local Cursor Agent CLI (`agent`).
- Codex rollout JSONL → Cursor chat transfer via `agent create-chat` / `agent resume`.
- Tracked background jobs with cancel support under `~/.codex/cursor-companion/`.
- Resilient `PLUGIN_ROOT` resolution in skills for Codex plugin cache installs.
- Codex-side E2E evidence with real Terminal screenshots under `docs/e2e-screenshots/`.
