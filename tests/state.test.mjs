import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { generateJobId, loadState, saveState, upsertJob } from "../scripts/lib/state.mjs";

test("state persists jobs atomically in temp dir", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cursor-companion-state-"));
  const dataDir = path.join(root, "data");
  const cwd = path.join(root, "repo");
  fs.mkdirSync(cwd, { recursive: true });
  fs.writeFileSync(path.join(cwd, ".gitkeep"), "");

  const previous = process.env.CODEX_CURSOR_DATA_DIR;
  process.env.CODEX_CURSOR_DATA_DIR = dataDir;
  try {
    const id = generateJobId("task");
    upsertJob(cwd, { id, status: "queued", title: "demo" });
    const loaded = loadState(cwd);
    assert.equal(loaded.jobs.length, 1);
    assert.equal(loaded.jobs[0].id, id);
    saveState(cwd, loaded);
    assert.equal(loadState(cwd).jobs[0].title, "demo");
  } finally {
    if (previous === undefined) {
      delete process.env.CODEX_CURSOR_DATA_DIR;
    } else {
      process.env.CODEX_CURSOR_DATA_DIR = previous;
    }
  }
});
