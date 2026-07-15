#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MANIFEST = path.join(ROOT, ".codex-plugin", "plugin.json");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function parseSkillFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) {
    return null;
  }
  const fields = {};
  for (const line of match[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) {
      continue;
    }
    fields[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return fields;
}

export async function validatePluginRoot(root) {
  const errors = [];
  const warnings = [];

  const manifestPath = path.join(root, ".codex-plugin", "plugin.json");
  if (!fs.existsSync(manifestPath)) {
    errors.push("Missing .codex-plugin/plugin.json");
    return { errors, warnings };
  }

  const manifest = readJson(manifestPath);
  if (!manifest.name || !/^[a-z0-9-]+$/.test(manifest.name)) {
    errors.push("plugin.json name must be lowercase kebab-case");
  }
  if (!manifest.version) {
    errors.push("plugin.json version is required");
  }
  if (!manifest.description) {
    warnings.push("plugin.json description is recommended");
  }

  const logoPath = manifest.interface?.logo ?? manifest.interface?.composerIcon;
  if (logoPath && !fs.existsSync(path.join(root, logoPath.replace(/^\.\//, "")))) {
    errors.push(`Referenced logo does not exist: ${logoPath}`);
  }

  const runtime = path.join(root, "scripts", "cursor-companion.mjs");
  if (!fs.existsSync(runtime)) {
    errors.push("Missing scripts/cursor-companion.mjs");
  }

  const skillsDir = path.join(root, "skills");
  if (!fs.existsSync(skillsDir)) {
    errors.push("Missing skills/ directory");
  } else {
    for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }
      const skillFile = path.join(skillsDir, entry.name, "SKILL.md");
      if (!fs.existsSync(skillFile)) {
        errors.push(`Missing SKILL.md in skills/${entry.name}`);
        continue;
      }
      const frontmatter = parseSkillFrontmatter(fs.readFileSync(skillFile, "utf8"));
      if (!frontmatter?.name || !frontmatter?.description) {
        errors.push(`skills/${entry.name}/SKILL.md requires name and description frontmatter`);
      }
      if (!fs.readFileSync(skillFile, "utf8").includes("cursor-companion.mjs")) {
        warnings.push(`skills/${entry.name}/SKILL.md does not reference cursor-companion.mjs`);
      }
    }
  }

  return { errors, warnings };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const result = await validatePluginRoot(ROOT);
  for (const warning of result.warnings) {
    console.warn(`warning: ${warning}`);
  }
  for (const error of result.errors) {
    console.error(`error: ${error}`);
  }
  process.exit(result.errors.length === 0 ? 0 : 1);
}
