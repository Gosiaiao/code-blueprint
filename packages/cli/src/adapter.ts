import fs from "node:fs";
import path from "node:path";
import type { BlueprintDocument } from "@code-blueprint/schema";

export interface ScanOptions {
  lang?: "auto" | "lua" | "godot";
  maxFileBytes?: number;
  title?: string;
  id?: string;
}

export interface LanguageAdapter {
  id: "lua" | "godot";
  label: string;
  /** Returns detection confidence score (0 = unsupported, higher wins auto). */
  detect(dir: string): number;
  scan(dir: string, options?: ScanOptions): BlueprintDocument;
}

const DEFAULT_IGNORE_DIRS = new Set([
  ".git",
  ".godot",
  ".import",
  "node_modules",
  "dist",
  "dist-singlefile",
]);

export function walkFiles(
  rootDir: string,
  options: { extensions?: string[]; ignoreDirs?: Set<string> } = {}
): string[] {
  const absRoot = path.resolve(rootDir);
  const extSet = options.extensions
    ? new Set(options.extensions.map((e) => e.toLowerCase()))
    : null;
  const ignoreDirs = options.ignoreDirs ?? DEFAULT_IGNORE_DIRS;
  const results: string[] = [];

  function walk(curr: string): void {
    const entries = fs.readdirSync(curr, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (ignoreDirs.has(entry.name)) continue;
        walk(path.join(curr, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      if (extSet) {
        const lower = entry.name.toLowerCase();
        let matched = false;
        for (const ext of extSet) {
          if (lower.endsWith(ext)) {
            matched = true;
            break;
          }
        }
        if (!matched) continue;
      }
      const rel = path.relative(absRoot, path.join(curr, entry.name)).split(path.sep).join("/");
      results.push(rel);
    }
  }

  walk(absRoot);
  results.sort((a, b) => a.localeCompare(b));
  return results;
}

export function slugifyId(input: string): string {
  const cleaned = input
    .trim()
    .replace(/\.[^.]+$/, "")
    .replace(/[\\/\s.:()]+/g, "_")
    .replace(/[^\w\u4e00-\u9fa5-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "node";
}

export function makeUniqueId(used: Set<string>, base: string): string {
  let candidate = base || "node";
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let idx = 2;
  while (used.has(`${candidate}_${idx}`)) {
    idx += 1;
  }
  const finalId = `${candidate}_${idx}`;
  used.add(finalId);
  return finalId;
}

export function sliceSnippet(
  content: string,
  startLine: number,
  endLine: number,
  maxLines = 60
): string {
  const lines = content.split(/\r\n|\r|\n/);
  const s = Math.max(1, startLine);
  const e = Math.min(lines.length, endLine, s + maxLines - 1);
  if (e < s) return "";
  const body = lines.slice(s - 1, e).join("\n");
  if (Math.min(lines.length, endLine) > e) {
    return `${body}\n# ... (truncated, total ${Math.min(lines.length, endLine) - s + 1} lines)`;
  }
  return body;
}

export function countFileLines(content: string): number {
  if (content.length === 0) return 0;
  return content.split(/\r\n|\r|\n/).length;
}
