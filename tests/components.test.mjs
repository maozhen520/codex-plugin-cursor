import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { validatePluginRoot } from "../scripts/validate-plugin.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

test("plugin manifest and skills validate", async () => {
  const result = await validatePluginRoot(ROOT);
  assert.deepEqual(result.errors, []);
});

test("skills reference shared runtime", async () => {
  const fs = await import("node:fs");
  const skillsDir = path.join(ROOT, "skills");
  const publicSkills = [
    "cursor-setup",
    "cursor-review",
    "cursor-adversarial-review",
    "cursor-task",
    "cursor-transfer",
    "cursor-status",
    "cursor-result",
    "cursor-cancel"
  ];
  for (const skill of publicSkills) {
    const content = fs.readFileSync(path.join(skillsDir, skill, "SKILL.md"), "utf8");
    assert.match(content, /cursor-companion\.mjs/);
    assert.match(content, /disable-model-invocation:\s*true/);
  }
});
