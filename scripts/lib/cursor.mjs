import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { binaryAvailable, formatCommandFailure, runCommand, runCommandChecked } from "./process.mjs";

export const CURSOR_AGENT_COMMAND = "agent";
const DEFAULT_AGENT_PATHS = [
  path.join(os.homedir(), ".local", "bin", "agent"),
  "/usr/local/bin/agent"
];

export function resolveAgentCommand(options = {}) {
  const override = options.agentCommand ?? process.env.CODEX_CURSOR_AGENT_COMMAND;
  if (override) {
    return override;
  }
  for (const candidate of DEFAULT_AGENT_PATHS) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return CURSOR_AGENT_COMMAND;
}

export function getCursorAvailability(options = {}) {
  const command = resolveAgentCommand(options);
  return binaryAvailable(command, ["--version"], options);
}

export function getCursorAuthStatus(options = {}) {
  const command = resolveAgentCommand(options);
  const result = runCommand(command, ["status", "--format", "json"], options);
  if (result.error?.code === "ENOENT") {
    return { authenticated: false, detail: "Cursor Agent CLI not found", raw: null };
  }
  if (result.error) {
    return { authenticated: false, detail: result.error.message, raw: null };
  }
  if (result.status !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim() || `exit ${result.status}`;
    return { authenticated: false, detail, raw: null };
  }

  try {
    const parsed = JSON.parse(result.stdout);
    const authenticated = parsed.isAuthenticated === true || parsed.status === "authenticated";
    return {
      authenticated,
      detail: authenticated ? "authenticated" : parsed.status ?? "not authenticated",
      raw: parsed
    };
  } catch {
    const text = result.stdout.trim() || result.stderr.trim();
    const authenticated = /authenticated|logged in/i.test(text);
    return { authenticated, detail: text || "unknown", raw: null };
  }
}

export function ensureCursorAvailable(options = {}) {
  const availability = getCursorAvailability(options);
  if (!availability.available) {
    throw new Error(
      [
        "Cursor Agent CLI is unavailable.",
        `Detail: ${availability.detail}`,
        "Install: curl https://cursor.com/install -fsS | bash",
        "Then run: agent login"
      ].join("\n")
    );
  }
  return availability;
}

export function ensureCursorAuthenticated(options = {}) {
  ensureCursorAvailable(options);
  const auth = getCursorAuthStatus(options);
  if (!auth.authenticated) {
    throw new Error(
      [
        "Cursor Agent CLI is not authenticated.",
        `Detail: ${auth.detail}`,
        "Run: agent login"
      ].join("\n")
    );
  }
  return auth;
}

export function createCursorChat(cwd, options = {}) {
  const command = resolveAgentCommand(options);
  const result = runCommandChecked(command, ["create-chat"], { cwd, ...options, shell: false });
  const chatId = result.stdout.trim();
  if (!chatId) {
    throw new Error("Cursor Agent create-chat returned an empty chat ID.");
  }
  return chatId;
}

function buildAgentArgs(prompt, options = {}) {
  const args = ["-p", "--trust", "--workspace", options.cwd];
  if (options.write) {
    args.push("--force");
  } else if (options.mode) {
    args.push("--mode", options.mode);
  }
  if (options.model) {
    args.push("--model", options.model);
  }
  if (options.resumeChatId) {
    args.push("--resume", options.resumeChatId);
  }
  const outputFormat = options.outputFormat ?? "text";
  args.push("--output-format", outputFormat);
  if (prompt) {
    args.push(prompt);
  }
  return args;
}

export function runCursorAgentSync(cwd, prompt, options = {}) {
  const command = resolveAgentCommand(options);
  const args = buildAgentArgs(prompt, { ...options, cwd });
  const result = runCommand(command, args, { cwd, ...options, shell: false, maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024 });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(formatCommandFailure(result));
  }
  return {
    stdout: result.stdout,
    stderr: result.stderr,
    chatId: extractChatIdFromOutput(result.stdout, options.outputFormat ?? "text")
  };
}

function extractChatIdFromOutput(stdout, outputFormat) {
  if (outputFormat !== "json") {
    return null;
  }
  try {
    const parsed = JSON.parse(stdout);
    return parsed.chatId ?? parsed.chat_id ?? parsed.session_id ?? null;
  } catch {
    return null;
  }
}

export function spawnCursorAgent(cwd, prompt, options = {}) {
  const command = resolveAgentCommand(options);
  const args = buildAgentArgs(prompt, { ...options, cwd });
  const child = spawn(command, args, {
    cwd,
    env: options.env ?? process.env,
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
    detached: options.detached ?? false
  });
  return child;
}

export function parseStructuredReviewOutput(stdout) {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return { data: null, parseError: "Cursor returned an empty response." };
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (parsed.result && typeof parsed.result === "string") {
      return parseStructuredReviewOutput(parsed.result);
    }
    return { data: parsed, parseError: null };
  } catch (error) {
    const jsonStart = trimmed.indexOf("{");
    const jsonEnd = trimmed.lastIndexOf("}");
    if (jsonStart >= 0 && jsonEnd > jsonStart) {
      try {
        return { data: JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1)), parseError: null };
      } catch {
        // fall through
      }
    }
    return {
      data: null,
      parseError: error instanceof Error ? error.message : String(error)
    };
  }
}

export function buildReviewPrompt({ targetLabel, reviewInput, collectionGuidance, userFocus = "" }) {
  const focusBlock = userFocus ? `User focus: ${userFocus}\n` : "";
  return [
    "Review the following repository changes. This is a read-only review request.",
    "Do not modify any files. Return findings ordered by severity with file paths and line numbers.",
    `Target: ${targetLabel}`,
    focusBlock,
    collectionGuidance,
    "",
    "Repository context:",
    reviewInput
  ].join("\n");
}

export function buildAdversarialReviewPrompt(template, variables) {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (_, key) => variables[key] ?? "");
}

export function buildTaskThreadName(workspaceRoot, prompt) {
  const base = path.basename(workspaceRoot) || "workspace";
  const snippet = String(prompt ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  return snippet ? `Cursor Companion Task: ${snippet}` : `Cursor Companion Task: ${base}`;
}
