# Cursor Companion for Codex — End-to-end verification (Codex-side)

Date: 2026-07-15 (Asia/Shanghai)

This report records **real Codex-side invocations**: each `$cursor-*` skill was
triggered through `codex exec` inside Terminal.app against the installed plugin
`cursor-companion@cursor-companion-dev`. Screenshots are **live Terminal window
captures** (`screencapture -l`), not rendered mockups.

## Environment

| Item | Value |
| --- | --- |
| Codex CLI | 0.143.0 |
| Model for exec | `gpt-5.5` |
| Cursor Agent CLI | `2026.07.09-a3815c0` (authenticated) |
| Plugin | `cursor-companion@cursor-companion-dev` → `~/.codex/plugins/cache/.../0.1.0` |
| Workdir | `docs/e2e-fixture` |
| Job state | `docs/e2e-logs/data-codex-side` (`CODEX_CURSOR_DATA_DIR`) |
| Session id | `e2e-codex-side-2026-07-15` |

## Adversarial-review remediation

The first adversarial pass (earlier companion-only run) reported a **critical**
off-by-one in `docs/e2e-fixture/app.js` (`return a + b + 1`). That was fixed to:

```js
function add(a, b) {
  return a + b;
}
```

`greet` empty-name handling was narrowed from `!name` to
`name == null || name === ""`.

The Codex-side adversarial re-run after the fix returned **`Verdict: approve`**
with no material findings ([03](03-cursor-adversarial-review.png)).

## Command results

| Skill | Codex-side result | Evidence |
| --- | --- | --- |
| `$cursor-setup` | Passed. Status **ready**; Cursor CLI authenticated. | [01](01-cursor-setup.png) · [log](../../e2e-logs/codex-side-01-cursor-setup.txt) |
| `$cursor-review` | Passed. Live Ask-mode review of working-tree diff. | [02](02-cursor-review.png) · [log](../../e2e-logs/codex-side-02-cursor-review.txt) |
| `$cursor-adversarial-review` | Passed after fix. **`Verdict: approve`**, no material findings. | [03](03-cursor-adversarial-review.png) · [log](../../e2e-logs/codex-side-03-cursor-adversarial-review.txt) |
| `$cursor-task` | Passed. Returned `E2E_CURSOR_TASK_OK`. | [04](04-cursor-task.png) · [log](../../e2e-logs/codex-side-04-cursor-task.txt) |
| `$cursor-transfer` | Passed. Imported 3 messages; chat `ca189cad-47aa-4305-8e92-0b280d89155b`; printed `agent resume …`. | [05](05-cursor-transfer.png) · [log](../../e2e-logs/codex-side-05-cursor-transfer.txt) |
| `$cursor-status` | Passed. Listed completed/cancelled jobs for the session. | [06](06-cursor-status.png) · [log](../../e2e-logs/codex-side-06-cursor-status.txt) |
| `$cursor-result` | Passed. Stored task output `E2E_CURSOR_TASK_OK`. | [07](07-cursor-result.png) · [log](../../e2e-logs/codex-side-07-cursor-result.txt) |
| `$cursor-cancel` | Passed. Cancelled background job `task-mrlv0wq1-ql53hc`. | [08](08-cursor-cancel.png) · [log](../../e2e-logs/codex-side-08-cursor-cancel.txt) |

## How screenshots were captured

1. Install/enable plugin: `codex plugin marketplace add <repo>` then
   `codex plugin add cursor-companion@cursor-companion-dev`
2. For each skill, open Terminal.app and run
   `codex exec --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox -m gpt-5.5 '<invoke $cursor-…>'`
3. After `tokens used` / `DONE exit=0`, capture the Terminal window with
   `screencapture -l <CGWindowID>`
4. Helper scripts live under `docs/e2e-logs/run-one-codex-shot.sh` and
   `docs/e2e-logs/find-terminal-window.swift`

## Scope note

- This suite covers **Codex → Cursor** only.
- Reciprocal **Cursor → Codex** evidence remains in
  `/Users/maozhen/Documents/cursor-plugin-codex/docs/e2e-screenshots/2026-07-15/`.
- Transfer used the synthetic Codex-format fixture
  `docs/e2e-logs/sample-codex-session.jsonl` (not a personal Codex transcript).
