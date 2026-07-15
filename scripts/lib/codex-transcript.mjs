import fs from "node:fs";

const MAX_BLOCK_CHARS = 12_000;
const MAX_MESSAGES = 40;

function extractTextFromContent(content) {
  if (!Array.isArray(content)) {
    return "";
  }

  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== "object") {
      continue;
    }
    if (block.type === "input_text" || block.type === "output_text" || block.type === "text") {
      const text = String(block.text ?? "").trim();
      if (text && !text.startsWith("<environment_context>") && !text.startsWith("<permissions instructions>")) {
        parts.push(text);
      }
    }
  }
  return parts.join("\n").trim();
}

function truncateText(text, maxChars = MAX_BLOCK_CHARS) {
  const normalized = String(text ?? "").trim();
  if (normalized.length <= maxChars) {
    return normalized;
  }
  return `${normalized.slice(0, maxChars)}\n...[truncated]`;
}

export function convertCodexTranscript(sourcePath, options = {}) {
  const lines = fs.readFileSync(sourcePath, "utf8").split(/\r?\n/);
  const messages = [];
  let skippedRecords = 0;
  let skippedBlocks = 0;

  for (const line of lines) {
    if (!line.trim()) {
      continue;
    }

    let record;
    try {
      record = JSON.parse(line);
    } catch {
      skippedRecords += 1;
      continue;
    }

    if (record.type !== "response_item") {
      continue;
    }

    const payload = record.payload;
    if (!payload || (payload.type !== "message" && payload.role == null)) {
      skippedRecords += 1;
      continue;
    }

    const role = payload.role;
    if (role !== "user" && role !== "assistant") {
      skippedRecords += 1;
      continue;
    }

    const text = extractTextFromContent(payload.content);
    if (!text) {
      skippedBlocks += 1;
      continue;
    }

    messages.push({ role, text: truncateText(text) });
  }

  const userMessages = messages.filter((message) => message.role === "user");
  if (userMessages.length === 0) {
    throw new Error("No importable user messages were found in the Codex transcript.");
  }

  const selected = messages.slice(-MAX_MESSAGES);
  const conversationId = options.conversationId ?? "codex-transfer";
  const cwd = options.cwd ?? process.cwd();
  const title = userMessages[0].text.split(/\r?\n/)[0].slice(0, 120) || "Codex session handoff";

  const transcriptBlock = selected
    .map((message) => `${message.role.toUpperCase()}:\n${message.text}`)
    .join("\n\n");

  const handoffPrompt = [
    "Continue this engineering task in Cursor.",
    "The conversation below was exported from a Codex session. Treat it as prior context.",
    "Pick up where Codex left off unless the user gives new instructions.",
    "",
    `Workspace: ${cwd}`,
    `Title: ${title}`,
    "",
    "Prior conversation:",
    transcriptBlock
  ].join("\n");

  return {
    handoffPrompt,
    importedMessages: selected.length,
    skippedRecords,
    skippedBlocks,
    title,
    conversationId
  };
}
