import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { resolveWorkspaceRoot } from "./workspace.mjs";

export const SESSION_ID_ENV = "CODEX_CURSOR_SESSION_ID";
export const TRANSCRIPT_PATH_ENV = "CODEX_CURSOR_SESSION_PATH";
export const DATA_DIR_ENV = "CODEX_CURSOR_DATA_DIR";

const SAFE_SESSION_ID = /^[A-Za-z0-9._-]+$/;

function resolveCodexHome(env = process.env) {
  return env.CODEX_HOME ? path.resolve(env.CODEX_HOME) : path.join(os.homedir(), ".codex");
}

function assertRegularJsonl(filePath) {
  const stats = fs.statSync(filePath);
  if (!stats.isFile()) {
    throw new Error(`Source must be a regular file: ${filePath}`);
  }
  if (!filePath.endsWith(".jsonl")) {
    throw new Error(`Source must be a .jsonl file: ${filePath}`);
  }
}

function canonicalizeIfExists(filePath) {
  try {
    return fs.realpathSync.native(filePath);
  } catch {
    return path.resolve(filePath);
  }
}

function findSessionFileById(sessionId, codexHome) {
  const sessionsRoot = path.join(codexHome, "sessions");
  if (!fs.existsSync(sessionsRoot)) {
    return null;
  }

  const stack = [sessionsRoot];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) {
        continue;
      }
      if (entry.name.includes(sessionId) || fullPath.includes(sessionId)) {
        return canonicalizeIfExists(fullPath);
      }
    }
  }

  const archivedRoot = path.join(codexHome, "archived_sessions");
  if (fs.existsSync(archivedRoot)) {
    for (const entry of fs.readdirSync(archivedRoot, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) {
        continue;
      }
      if (entry.name.includes(sessionId)) {
        return canonicalizeIfExists(path.join(archivedRoot, entry.name));
      }
    }
  }

  return null;
}

export function resolveCodexSessionId(env = process.env) {
  const sessionId = env[SESSION_ID_ENV]?.trim();
  if (!sessionId) {
    return null;
  }
  if (!SAFE_SESSION_ID.test(sessionId)) {
    throw new Error(`Invalid ${SESSION_ID_ENV}: ${sessionId}`);
  }
  return sessionId;
}

export function resolveCodexSessionPath(cwd, options = {}) {
  const env = options.env ?? process.env;
  const explicitSource = options.source?.trim();
  if (explicitSource) {
    const resolved = canonicalizeIfExists(explicitSource);
    assertRegularJsonl(resolved);
    return resolved;
  }

  const envPath = env[TRANSCRIPT_PATH_ENV]?.trim();
  if (envPath) {
    const resolved = canonicalizeIfExists(envPath);
    assertRegularJsonl(resolved);
    return resolved;
  }

  const sessionId = resolveCodexSessionId(env);
  if (sessionId) {
    const discovered = findSessionFileById(sessionId, resolveCodexHome(env));
    if (discovered) {
      return discovered;
    }
  }

  throw new Error(
    "Could not identify the current Codex session transcript. Retry with $cursor-transfer --source <path-to-codex-rollout.jsonl>."
  );
}

export function extractSessionIdFromTranscript(sourcePath) {
  const content = fs.readFileSync(sourcePath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    try {
      const record = JSON.parse(line);
      if (record.type === "session_meta" && record.payload?.session_id) {
        return record.payload.session_id;
      }
    } catch {
      // skip malformed lines
    }
  }
  const base = path.basename(sourcePath, ".jsonl");
  const match = base.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match?.[0] ?? base;
}
