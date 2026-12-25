#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { validateDocument } from "@code-blueprint/schema";
import type { LanguageAdapter } from "./adapter.js";
import { godotAdapter } from "./adapters/godot.js";
import { luaAdapter } from "./adapters/lua.js";
import { mergeBlueprintOverlay } from "./merge.js";
import { packBlueprintToHtml, type EmbeddedLayoutState } from "./pack.js";

const ADAPTERS: LanguageAdapter[] = [godotAdapter, luaAdapter];

function printHelp(): void {
  console.log(`bp-cli — code-blueprint 命令行工具

用法：
  bp-cli scan <dir> [--lang auto|lua|godot] [--max-file-kb 60] [--title <title>] [--id <id>] -o <skeleton.json>
  bp-cli merge <skeleton.json> <overlay.json> -o <final.json>
  bp-cli validate <file.json>
  bp-cli pack <file.json> -o <out.html> [--template <htmlPath>] [--layout <layout.json>]
`);
}

function getFlagValue(args: string[], flag: string, alias?: string): string | undefined {
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag || (alias && args[i] === alias)) {
      return args[i + 1];
    }
  }
  return undefined;
}

function readJsonFile(filePath: string): unknown {
  const full = path.resolve(filePath);
  if (!fs.existsSync(full)) {
    throw new Error(`文件不存在：${full}`);
  }
  const text = fs.readFileSync(full, "utf8");
  return JSON.parse(text) as unknown;
}

function writeJsonFile(filePath: string, data: unknown): string {
  const outPath = path.resolve(filePath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(data, null, 2), "utf8");
  return outPath;
}

function selectAdapter(dir: string, lang: string): LanguageAdapter {
  if (lang === "lua") return luaAdapter;
  if (lang === "godot") return godotAdapter;
  if (lang !== "auto") {
    throw new Error(`不支持的语言模式 "${lang}"，可选值：auto | lua | godot`);
  }

  let best: LanguageAdapter | null = null;
  let bestScore = 0;
  for (const adapter of ADAPTERS) {
    const score = adapter.detect(dir);
    if (score > bestScore) {
      bestScore = score;
      best = adapter;
    }
  }
  if (!best || bestScore <= 0) {
    throw new Error(`未在目录 "${dir}" 中识别到支持的 Lua 或 Godot 项目文件`);
  }
  return best;
}

function main(): void {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === "-h" || cmd === "--help") {
    printHelp();
    process.exit(0);
  }

  if (cmd === "scan") {
    const targetDir = args[1];
    const rest = args.slice(2);
    const outputPath = getFlagValue(rest, "--output", "-o");
    const lang = (getFlagValue(rest, "--lang") ?? "auto").toLowerCase();
    const maxKbRaw = getFlagValue(rest, "--max-file-kb");
    const title = getFlagValue(rest, "--title");
    const id = getFlagValue(rest, "--id");

    if (!targetDir || !outputPath) {
      console.error(
        "错误：用法为 `bp-cli scan <dir> [--lang auto|lua|godot] [--max-file-kb 60] -o <skeleton.json>`"
      );
      process.exit(1);
    }

    const fullDir = path.resolve(targetDir);
    if (!fs.existsSync(fullDir) || !fs.statSync(fullDir).isDirectory()) {
      throw new Error(`目标目录不存在或不是文件夹：${fullDir}`);
    }

    const maxFileKb = maxKbRaw ? Number(maxKbRaw) : 60;
    const maxFileBytes =
      Number.isFinite(maxFileKb) && maxFileKb > 0 ? Math.round(maxFileKb * 1024) : 60 * 1024;

    const adapter = selectAdapter(fullDir, lang);
    const rawDoc = adapter.scan(fullDir, {
      lang: lang as "auto" | "lua" | "godot",
      maxFileBytes,
      title,
      id,
    });
    const validated = validateDocument(rawDoc);

    for (const warn of validated.warnings) {
      console.warn(`[WARN] ${warn.code} (${warn.path}): ${warn.message}`);
    }
    if (!validated.ok || !validated.document) {
      for (const err of validated.errors) {
        console.error(`[ERROR] ${err.code} (${err.path}): ${err.message}`);
      }
      process.exit(1);
    }

    const doc = validated.document;
    const outPath = writeJsonFile(outputPath, doc);
    const graphs = Object.values(doc.graphs);
    const totalNodes = graphs.reduce((sum, g) => sum + g.nodes.length, 0);
    const totalEdges = graphs.reduce((sum, g) => sum + g.edges.length, 0);
    const fileEntries = Object.values(doc.files ?? {});
    const truncatedCount = fileEntries.filter((f) => f.truncated).length;

    console.log(
      `扫描完成 [${adapter.id}]：${outPath}\n  ${graphs.length} 张图 · ${totalNodes} 个节点 · ${totalEdges} 条边 · ${fileEntries.length} 个源码文件（截断 ${truncatedCount} 个）· ${validated.warnings.length} 警告`
    );
    return;
  }

  if (cmd === "merge") {
    const skeletonPath = args[1];
    const overlayPath = args[2];
    const outputPath = getFlagValue(args.slice(3), "--output", "-o");

    if (!skeletonPath || !overlayPath || !outputPath) {
      console.error(
        "错误：用法为 `bp-cli merge <skeleton.json> <overlay.json> -o <final.json>`"
      );
      process.exit(1);
    }

    const skeleton = readJsonFile(skeletonPath);
    const overlay = readJsonFile(overlayPath);
    const result = mergeBlueprintOverlay(skeleton, overlay);

    for (const warn of result.warnings) {
      console.warn(`[WARN] ${warn}`);
    }

    const outPath = writeJsonFile(outputPath, result.document);
    console.log(
      `合并完成：${outPath}（${Object.keys(result.document.graphs).length} 张图，${result.warnings.length} 警告）`
    );
    return;
  }

  if (cmd === "validate") {
    const filePath = args[1];
    if (!filePath) {
      console.error("错误：请指定要校验的 JSON 文件路径。");
      process.exit(1);
    }
    const raw = readJsonFile(filePath);
    const result = validateDocument(raw);
    for (const warn of result.warnings) {
      console.warn(`[WARN] ${warn.code} (${warn.path}): ${warn.message}`);
    }
    if (!result.ok) {
      for (const err of result.errors) {
        console.error(`[ERROR] ${err.code} (${err.path}): ${err.message}`);
      }
      console.error(`校验失败：${result.errors.length} 个错误，${result.warnings.length} 警告`);
      process.exit(1);
    }
    const graphCount = result.document ? Object.keys(result.document.graphs).length : 0;
    console.log(
      `校验通过：${path.basename(filePath)}（${graphCount} 张图，0 错误，${result.warnings.length} 警告）`
    );
    return;
  }

  if (cmd === "pack") {
    const filePath = args[1];
    const outputPath = getFlagValue(args.slice(2), "--output", "-o");
    const templatePath = getFlagValue(args.slice(2), "--template", "-t");
    const layoutPath = getFlagValue(args.slice(2), "--layout");

    if (!filePath || !outputPath) {
      console.error("错误：用法为 `bp-cli pack <file.json> -o <out.html> [--template <htmlPath>]`");
      process.exit(1);
    }

    const raw = readJsonFile(filePath);
    const result = validateDocument(raw);
    if (!result.ok || !result.document) {
      for (const err of result.errors) {
        console.error(`[ERROR] ${err.code} (${err.path}): ${err.message}`);
      }
      process.exit(1);
    }

    const layout = layoutPath ? (readJsonFile(layoutPath) as EmbeddedLayoutState) : undefined;
    const packed = packBlueprintToHtml(result.document, {
      outputPath,
      templatePath,
      layout,
    });
    console.log(
      `打包成功：${packed.outputPath}（${(packed.bytes / 1024).toFixed(1)} KB）`
    );
    return;
  }

  console.error(`未知命令："${cmd}"`);
  printHelp();
  process.exit(1);
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
