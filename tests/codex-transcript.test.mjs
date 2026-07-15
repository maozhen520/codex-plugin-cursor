import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { convertCodexTranscript } from "../scripts/lib/codex-transcript.mjs";

test("convertCodexTranscript extracts user and assistant messages", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cursor-transcript-"));
  const source = path.join(root, "session.jsonl");
  fs.writeFileSync(
    source,
    [
      JSON.stringify({
        type: "response_item",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "Fix the parser bug" }]
        }
      }),
      JSON.stringify({
        type: "response_item",
        payload: {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "I will inspect the parser module." }]
        }
      })
    ].join("\n") + "\n"
  );

  const converted = convertCodexTranscript(source, { cwd: root, conversationId: "abc" });
  assert.equal(converted.importedMessages, 2);
  assert.match(converted.handoffPrompt, /Fix the parser bug/);
  assert.match(converted.handoffPrompt, /inspect the parser module/);
});

test("convertCodexTranscript rejects transcripts without user messages", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cursor-transcript-empty-"));
  const source = path.join(root, "empty.jsonl");
  fs.writeFileSync(
    source,
    JSON.stringify({
      type: "response_item",
      payload: {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "hello" }]
      }
    }) + "\n"
  );

  assert.throws(() => convertCodexTranscript(source), /No importable user messages/);
});
