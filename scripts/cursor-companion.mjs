#!/usr/bin/env node

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { parseArgs, splitRawArgumentString } from "./lib/args.mjs";
import { resolveCodexSessionPath, extractSessionIdFromTranscript } from "./lib/codex-session.mjs";
import { convertCodexTranscript } from "./lib/codex-transcript.mjs";
import {
  buildAdversarialReviewPrompt,
  buildReviewPrompt,
  buildTaskThreadName,
  createCursorChat,
  ensureCursorAuthenticated,
  ensureCursorAvailable,
  getCursorAuthStatus,
  getCursorAvailability,
  parseStructuredReviewOutput,
  runCursorAgentSync
} from "./lib/cursor.mjs";
import { readStdinIfPiped } from "./lib/fs.mjs";
import { collectReviewContext, ensureGitRepository, resolveReviewTarget } from "./lib/git.mjs";
import {
  buildSingleJobSnapshot,
  buildStatusSnapshot,
  readStoredJob,
  resolveCancelableJob,
  resolveResultJob,
  sortJobsNewestFirst
} from "./lib/job-control.mjs";
import { binaryAvailable, terminateProcessTree } from "./lib/process.mjs";
import { loadPromptTemplate, interpolateTemplate } from "./lib/prompts.mjs";
import {
  generateJobId,
  getConfig,
  listJobs,
  setConfig,
  upsertJob,
  writeJobFile
} from "./lib/state.mjs";
import {
  createJobLogFile,
  createJobProgressUpdater,
  createJobRecord,
  createProgressReporter,
  nowIso,
  runTrackedJob,
  SESSION_ID_ENV
} from "./lib/tracked-jobs.mjs";
import { resolveWorkspaceRoot } from "./lib/workspace.mjs";
import {
  renderCancelReport,
  renderJobStatusReport,
  renderReviewResult,
  renderSetupReport,
  renderStatusReport,
  renderStoredJobResult,
  renderTaskResult
} from "./lib/render.mjs";

const ROOT_DIR = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const REVIEW_SCHEMA_PATH = path.join(ROOT_DIR, "schemas", "review-output.schema.json");
const DEFAULT_STATUS_WAIT_TIMEOUT_MS = 240000;
const DEFAULT_STATUS_POLL_INTERVAL_MS = 2000;

function printUsage() {
  console.log(
    [
      "Usage:",
      "  node scripts/cursor-companion.mjs setup [--enable-review-gate|--disable-review-gate] [--json]",
      "  node scripts/cursor-companion.mjs review [--wait|--background] [--base <ref>] [--scope <auto|working-tree|branch>]",
      "  node scripts/cursor-companion.mjs adversarial-review [--wait|--background] [--base <ref>] [--scope <auto|working-tree|branch>] [focus text]",
      "  node scripts/cursor-companion.mjs task [--wait|--background] [--write] [--resume-last|--resume|--fresh] [--model <model>] [prompt]",
      "  node scripts/cursor-companion.mjs transfer [--source <codex-jsonl>] [--json]",
      "  node scripts/cursor-companion.mjs status [job-id] [--all] [--wait] [--timeout-ms <ms>] [--json]",
      "  node scripts/cursor-companion.mjs result [job-id] [--json]",
      "  node scripts/cursor-companion.mjs cancel [job-id] [--json]",
      "  node scripts/cursor-companion.mjs task-worker <job-id>",
      "  node scripts/cursor-companion.mjs review-worker <job-id>"
    ].join("\n")
  );
}

function outputResult(value, asJson) {
  if (asJson) {
    console.log(JSON.stringify(value, null, 2));
  } else {
    process.stdout.write(value);
  }
}

function normalizeArgv(argv) {
  if (argv.length === 1) {
    const [raw] = argv;
    if (!raw || !raw.trim()) {
      return [];
    }
    return splitRawArgumentString(raw);
  }
  return argv;
}

function parseCommandInput(argv, config = {}) {
  return parseArgs(normalizeArgv(argv), {
    ...config,
    aliasMap: { C: "cwd", ...(config.aliasMap ?? {}) }
  });
}

function resolveCommandCwd(options = {}) {
  return options.cwd ? path.resolve(process.cwd(), options.cwd) : process.cwd();
}

function resolveCommandWorkspace(options = {}) {
  return resolveWorkspaceRoot(resolveCommandCwd(options));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shorten(text, limit = 96) {
  const normalized = String(text ?? "").trim().replace(/\s+/g, " ");
  if (!normalized) {
    return "";
  }
  return normalized.length <= limit ? normalized : `${normalized.slice(0, limit - 3)}...`;
}

async function buildSetupReport(cwd, actionsTaken = []) {
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const nodeStatus = binaryAvailable("node", ["--version"], { cwd });
  const cursorStatus = getCursorAvailability({ cwd });
  const authStatus = getCursorAuthStatus({ cwd });
  const config = getConfig(workspaceRoot);
  const nextSteps = [];

  if (!cursorStatus.available) {
    nextSteps.push("Install Cursor Agent CLI: curl https://cursor.com/install -fsS | bash");
  }
  if (cursorStatus.available && !authStatus.authenticated) {
    nextSteps.push("Run `agent login`.");
  }
  if (!config.stopReviewGate) {
    nextSteps.push("Optional: run `$cursor-setup --enable-review-gate` to require a Cursor review before stop.");
  }

  return {
    ready: nodeStatus.available && cursorStatus.available && authStatus.authenticated,
    node: nodeStatus,
    npm: { available: false, detail: "not required" },
    cursor: cursorStatus,
    auth: { loggedIn: authStatus.authenticated, detail: authStatus.detail, requiresOpenaiAuth: false },
    model: { detail: "Cursor model selection is optional via --model on task commands." },
    sessionRuntime: {
      label: authStatus.authenticated ? "Cursor Agent ready" : `Cursor auth: ${authStatus.detail}`,
      ready: authStatus.authenticated
    },
    reviewGateEnabled: Boolean(config.stopReviewGate),
    actionsTaken,
    nextSteps
  };
}

async function handleSetup(argv) {
  const { options } = parseCommandInput(argv, {
    valueOptions: ["cwd"],
    booleanOptions: ["json", "enable-review-gate", "disable-review-gate"]
  });
  if (options["enable-review-gate"] && options["disable-review-gate"]) {
    throw new Error("Choose either --enable-review-gate or --disable-review-gate.");
  }

  const cwd = resolveCommandCwd(options);
  const workspaceRoot = resolveCommandWorkspace(options);
  const actionsTaken = [];
  if (options["enable-review-gate"]) {
    setConfig(workspaceRoot, "stopReviewGate", true);
    actionsTaken.push(`Enabled the stop-time review gate for ${workspaceRoot}.`);
  } else if (options["disable-review-gate"]) {
    setConfig(workspaceRoot, "stopReviewGate", false);
    actionsTaken.push(`Disabled the stop-time review gate for ${workspaceRoot}.`);
  }

  const report = await buildSetupReport(cwd, actionsTaken);
  outputResult(options.json ? report : renderSetupReport(report), options.json);
}

function createCompanionJob({ workspaceRoot, prefix, kind, kindLabel, title, jobClass, write = false }) {
  const id = generateJobId(prefix);
  return createJobRecord({
    id,
    kind,
    kindLabel,
    title,
    workspaceRoot,
    jobClass,
    write,
    status: "queued",
    phase: "queued"
  });
}

function spawnDetachedWorker(subcommand, jobId, options = {}) {
  const scriptPath = fileURLToPath(import.meta.url);
  const child = spawn(process.execPath, [scriptPath, subcommand, jobId], {
    cwd: options.cwd ?? process.cwd(),
    env: options.env ?? process.env,
    detached: true,
    stdio: "ignore",
    shell: false
  });
  child.unref();
  return child.pid;
}

async function runForegroundCommand(job, runner, options = {}) {
  const logFile = createJobLogFile(job.workspaceRoot, job.id, job.title);
  const onProgress = createJobProgressUpdater(job.workspaceRoot, job.id);
  const reporter = createProgressReporter({ stderr: true, logFile, onEvent: onProgress });
  return runTrackedJob(
    { ...job, logFile },
    async () => {
      reporter?.({ message: `Starting ${job.title}.`, phase: "starting" });
      return runner({ reporter, logFile });
    },
    { logFile }
  );
}

async function executeReviewRun(request) {
  ensureCursorAuthenticated({ cwd: request.cwd });
  ensureGitRepository(request.cwd);

  const target = resolveReviewTarget(request.cwd, { base: request.base, scope: request.scope });
  const context = collectReviewContext(request.cwd, target, request.contextOptions ?? {});
  const focusText = request.focusText?.trim() ?? "";
  const reviewLabel = request.reviewName ?? "Review";

  let prompt;
  let outputFormat = "text";
  if (reviewLabel === "Adversarial Review") {
    const template = loadPromptTemplate(ROOT_DIR, "adversarial-review");
    prompt = interpolateTemplate(template, {
      TARGET_LABEL: context.target.label,
      USER_FOCUS: focusText || "No extra focus provided.",
      REVIEW_COLLECTION_GUIDANCE: context.collectionGuidance,
      REVIEW_INPUT: context.content
    });
    prompt += `\n\nReturn only valid JSON matching this schema file: ${REVIEW_SCHEMA_PATH}`;
    outputFormat = "json";
  } else {
    if (focusText) {
      throw new Error("$cursor-review does not support custom focus text. Use $cursor-adversarial-review instead.");
    }
    prompt = buildReviewPrompt({
      targetLabel: context.target.label,
      reviewInput: context.content,
      collectionGuidance: context.collectionGuidance
    });
  }

  request.reporter?.({ message: "Running Cursor review.", phase: "reviewing" });
  const result = runCursorAgentSync(request.cwd, prompt, {
    mode: "ask",
    outputFormat,
    write: false
  });

  let rendered;
  let payload;
  if (reviewLabel === "Adversarial Review") {
    const parsed = parseStructuredReviewOutput(result.stdout);
    payload = {
      result: parsed.data,
      parseError: parsed.parseError,
      rawOutput: result.stdout
    };
    rendered = renderReviewResult(
      { parsed: parsed.data, parseError: parsed.parseError, rawOutput: result.stdout },
      { reviewLabel, targetLabel: context.target.label }
    );
  } else {
    payload = { rawOutput: result.stdout, stderr: result.stderr };
    rendered = result.stdout.endsWith("\n") ? result.stdout : `${result.stdout}\n`;
  }

  return {
    exitStatus: 0,
    payload,
    rendered,
    summary: firstSummaryLine(rendered),
    threadId: result.chatId
  };
}

function firstSummaryLine(text) {
  return (
    String(text ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? "Completed"
  );
}

async function handleReviewCommand(argv, reviewName) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["base", "scope", "cwd", "timeout-ms"],
    booleanOptions: ["wait", "background", "json"]
  });
  const focusText = positionals.join(" ").trim();
  const cwd = resolveCommandCwd(options);
  const workspaceRoot = resolveCommandWorkspace(options);
  const prefix = reviewName === "Adversarial Review" ? "review" : "review";
  const job = createCompanionJob({
    workspaceRoot,
    prefix,
    kind: reviewName === "Adversarial Review" ? "adversarial-review" : "review",
    kindLabel: reviewName === "Adversarial Review" ? "adversarial-review" : "review",
    title: `${reviewName}: ${resolveReviewTarget(cwd, { base: options.base, scope: options.scope }).label}`,
    jobClass: "review",
    write: false
  });

  const request = {
    cwd,
    base: options.base,
    scope: options.scope,
    focusText,
    reviewName
  };

  if (options.background) {
    writeJobFile(workspaceRoot, job.id, {
      ...job,
      request,
      pid: null
    });
    upsertJob(workspaceRoot, job);
    const pid = spawnDetachedWorker("review-worker", job.id, { cwd, env: process.env });
    upsertJob(workspaceRoot, { id: job.id, pid, status: "queued", phase: "queued" });
    const payload = {
      jobId: job.id,
      status: "queued",
      message: `Cursor ${reviewName.toLowerCase()} started in the background. Check $cursor-status ${job.id}.`
    };
    outputResult(options.json ? payload : `${payload.message}\n`, options.json);
    return;
  }

  const execution = await runForegroundCommand(job, async ({ reporter }) =>
    executeReviewRun({ ...request, reporter })
  );
  outputResult(options.json ? execution.payload : execution.rendered, options.json);
}

async function executeTaskRun(request) {
  ensureCursorAuthenticated({ cwd: request.cwd });
  const prompt = request.prompt?.trim();
  if (!prompt) {
    throw new Error("Task prompt is required.");
  }

  let chatId = request.resumeChatId ?? null;
  if (!chatId && !request.fresh) {
    chatId = request.resumeChatIdFromJobs ?? null;
  }
  if (!chatId && request.fresh) {
    chatId = createCursorChat(request.cwd);
    request.reporter?.({ message: `Created Cursor chat ${chatId}.`, phase: "starting", threadId: chatId });
  }

  request.reporter?.({ message: "Running Cursor task.", phase: "running", threadId: chatId ?? undefined });
  const result = runCursorAgentSync(request.cwd, prompt, {
    write: Boolean(request.write),
    model: request.model ?? undefined,
    resumeChatId: chatId ?? undefined,
    outputFormat: "text"
  });

  const rendered = renderTaskResult({ rawOutput: result.stdout }, {});
  return {
    exitStatus: 0,
    payload: { rawOutput: result.stdout, stderr: result.stderr, cursor: { stdout: result.stdout } },
    rendered,
    summary: shorten(prompt, 80) || "Task completed",
    threadId: chatId ?? result.chatId
  };
}

function readTaskPrompt(positionals, options) {
  const stdin = readStdinIfPiped();
  if (stdin.trim()) {
    return stdin.trim();
  }
  return positionals.join(" ").trim();
}

async function resolveLatestTaskChatId(workspaceRoot, options = {}) {
  const sessionId = process.env[SESSION_ID_ENV] ?? null;
  const jobs = sortJobsNewestFirst(listJobs(workspaceRoot));
  const visible = sessionId ? jobs.filter((job) => job.sessionId === sessionId) : jobs;
  const latest = visible.find(
    (job) => job.jobClass === "task" && job.threadId && job.status !== "queued" && job.status !== "running"
  );
  return latest?.threadId ?? null;
}

async function handleTask(argv) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["model", "cwd"],
    booleanOptions: ["wait", "background", "write", "resume", "resume-last", "fresh", "json"]
  });
  const cwd = resolveCommandCwd(options);
  const workspaceRoot = resolveCommandWorkspace(options);
  const prompt = readTaskPrompt(positionals, options);
  const resumeChatIdFromJobs =
    options["resume-last"] || options.resume ? await resolveLatestTaskChatId(workspaceRoot) : null;

  const job = createCompanionJob({
    workspaceRoot,
    prefix: "task",
    kind: "task",
    kindLabel: "task",
    title: buildTaskThreadName(workspaceRoot, prompt),
    jobClass: "task",
    write: Boolean(options.write)
  });

  const request = {
    cwd,
    prompt,
    write: Boolean(options.write),
    model: options.model ?? null,
    fresh: Boolean(options.fresh),
    resumeChatIdFromJobs
  };

  if (options.background) {
    writeJobFile(workspaceRoot, job.id, { ...job, request, pid: null });
    upsertJob(workspaceRoot, job);
    const pid = spawnDetachedWorker("task-worker", job.id, { cwd, env: process.env });
    upsertJob(workspaceRoot, { id: job.id, pid, status: "queued", phase: "queued" });
    const payload = {
      jobId: job.id,
      status: "queued",
      message: `Cursor task started in the background. Check $cursor-status ${job.id}.`
    };
    outputResult(options.json ? payload : `${payload.message}\n`, options.json);
    return;
  }

  const execution = await runForegroundCommand(job, async ({ reporter }) =>
    executeTaskRun({ ...request, reporter })
  );
  outputResult(options.json ? execution.payload : execution.rendered, options.json);
}

async function handleTransfer(argv) {
  const { options } = parseCommandInput(argv, {
    valueOptions: ["source", "cwd"],
    booleanOptions: ["json"]
  });
  const cwd = resolveCommandCwd(options);
  const workspaceRoot = resolveCommandWorkspace(options);
  const sourcePath = resolveCodexSessionPath(cwd, { source: options.source });
  const sessionId = extractSessionIdFromTranscript(sourcePath);
  const converted = convertCodexTranscript(sourcePath, { cwd: workspaceRoot, conversationId: sessionId });

  ensureCursorAuthenticated({ cwd });
  const chatId = createCursorChat(cwd);
  const result = runCursorAgentSync(cwd, converted.handoffPrompt, {
    write: false,
    mode: "ask",
    resumeChatId: chatId,
    outputFormat: "text"
  });

  const payload = {
    chatId,
    resumeCommand: `agent resume ${chatId}`,
    sourcePath,
    importedMessages: converted.importedMessages,
    skippedRecords: converted.skippedRecords,
    skippedBlocks: converted.skippedBlocks,
    preview: result.stdout
  };

  const rendered = [
    "# Cursor Transfer",
    "",
    `Imported ${converted.importedMessages} messages from Codex.`,
    `Cursor chat ID: ${chatId}`,
    `Resume in Cursor CLI: ${payload.resumeCommand}`,
    ""
  ].join("\n");

  outputResult(options.json ? payload : rendered, options.json);
}

async function handleStatus(argv) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["cwd", "timeout-ms"],
    booleanOptions: ["all", "wait", "json"]
  });
  const cwd = resolveCommandCwd(options);
  const reference = positionals[0]?.trim();

  if (reference) {
    let snapshot = buildSingleJobSnapshot(cwd, reference);
    if (options.wait) {
      const timeoutMs = Number(options["timeout-ms"]) || DEFAULT_STATUS_WAIT_TIMEOUT_MS;
      const deadline = Date.now() + timeoutMs;
      while ((snapshot.job.status === "queued" || snapshot.job.status === "running") && Date.now() < deadline) {
        await sleep(DEFAULT_STATUS_POLL_INTERVAL_MS);
        snapshot = buildSingleJobSnapshot(cwd, reference);
      }
    }
    outputResult(options.json ? snapshot : renderJobStatusReport(snapshot.job), options.json);
    return;
  }

  const report = buildStatusSnapshot(cwd, { all: Boolean(options.all) });
  outputResult(options.json ? report : renderStatusReport(report), options.json);
}

async function handleResult(argv) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["cwd"],
    booleanOptions: ["json"]
  });
  const cwd = resolveCommandCwd(options);
  const reference = positionals[0]?.trim();
  const { job } = resolveResultJob(cwd, reference);
  const storedJob = readStoredJob(resolveCommandWorkspace(options), job.id);
  outputResult(options.json ? storedJob : renderStoredJobResult(job, storedJob), options.json);
}

async function handleCancel(argv) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["cwd"],
    booleanOptions: ["json"]
  });
  const cwd = resolveCommandCwd(options);
  const reference = positionals[0]?.trim();
  const { workspaceRoot, job } = resolveCancelableJob(cwd, reference);
  const storedJob = readStoredJob(workspaceRoot, job.id);

  if (job.pid) {
    terminateProcessTree(job.pid, { cwd });
  }

  const cancelledAt = nowIso();
  writeJobFile(workspaceRoot, job.id, {
    ...(storedJob ?? job),
    status: "cancelled",
    phase: "cancelled",
    pid: null,
    cancelledAt,
    summary: "Cancelled by user"
  });
  upsertJob(workspaceRoot, {
    id: job.id,
    status: "cancelled",
    phase: "cancelled",
    pid: null,
    completedAt: cancelledAt,
    summary: "Cancelled by user"
  });

  outputResult(options.json ? { jobId: job.id, status: "cancelled" } : renderCancelReport(job), options.json);
}

async function handleTaskWorker(argv) {
  const jobId = argv[0];
  if (!jobId) {
    throw new Error("task-worker requires a job id.");
  }
  const cwd = process.cwd();
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const storedJob = readStoredJob(workspaceRoot, jobId);
  if (!storedJob?.request) {
    throw new Error(`Missing stored request for job ${jobId}.`);
  }

  await runForegroundCommand(
    { ...storedJob, workspaceRoot, id: jobId, title: storedJob.title ?? "Cursor task" },
    async ({ reporter }) => executeTaskRun({ ...storedJob.request, reporter })
  );
}

async function handleReviewWorker(argv) {
  const jobId = argv[0];
  if (!jobId) {
    throw new Error("review-worker requires a job id.");
  }
  const cwd = process.cwd();
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const storedJob = readStoredJob(workspaceRoot, jobId);
  if (!storedJob?.request) {
    throw new Error(`Missing stored request for job ${jobId}.`);
  }

  await runForegroundCommand(
    { ...storedJob, workspaceRoot, id: jobId, title: storedJob.title ?? "Cursor review" },
    async ({ reporter }) => executeReviewRun({ ...storedJob.request, reporter })
  );
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") {
    printUsage();
    process.exit(command ? 0 : 1);
  }

  try {
    switch (command) {
      case "setup":
        await handleSetup(rest);
        break;
      case "review":
        await handleReviewCommand(rest, "Review");
        break;
      case "adversarial-review":
        await handleReviewCommand(rest, "Adversarial Review");
        break;
      case "task":
        await handleTask(rest);
        break;
      case "transfer":
        await handleTransfer(rest);
        break;
      case "status":
        await handleStatus(rest);
        break;
      case "result":
        await handleResult(rest);
        break;
      case "cancel":
        await handleCancel(rest);
        break;
      case "task-worker":
        await handleTaskWorker(rest);
        break;
      case "review-worker":
        await handleReviewWorker(rest);
        break;
      default:
        printUsage();
        process.exit(1);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }
}

main();
