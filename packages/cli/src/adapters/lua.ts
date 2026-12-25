import fs from "node:fs";
import path from "node:path";
import type {
  BlueprintDocument,
  BlueprintEdge,
  BlueprintFile,
  BlueprintGraph,
  BlueprintNode,
} from "@code-blueprint/schema";
import luaparse, { type LuaChunk, type LuaNode } from "luaparse";
import {
  countFileLines,
  makeUniqueId,
  sliceSnippet,
  slugifyId,
  walkFiles,
  type LanguageAdapter,
  type ScanOptions,
} from "../adapter.js";

const DEFAULT_MAX_FILE_BYTES = 60 * 1024;

const LUA_STDLIB = new Set([
  "table",
  "string",
  "math",
  "io",
  "os",
  "debug",
  "coroutine",
  "package",
  "utf8",
  "bit",
  "pairs",
  "ipairs",
  "next",
  "tonumber",
  "tostring",
  "print",
  "type",
  "unpack",
  "select",
  "pcall",
  "xpcall",
  "assert",
  "error",
  "rawget",
  "rawset",
  "rawequal",
  "setmetatable",
  "getmetatable",
  "require",
  "dofile",
  "dofile_once",
  "load",
  "loadstring",
  "_G",
  "self",
]);

interface LuaFuncInfo {
  id: string;
  name: string;
  startLine: number;
  endLine: number;
  isLocal: boolean;
  calls: Set<string>;
  reads: Set<string>;
  writes: Set<string>;
  node: LuaNode;
}

interface ParsedLuaFile {
  relPath: string;
  graphId: string;
  nodeId: string;
  content: string;
  bytes: number;
  truncated: boolean;
  lineCount: number;
  imports: string[];
  functions: LuaFuncInfo[];
  parseError?: string;
}

function parseLuaWithFallback(code: string): LuaChunk {
  const versions: Array<"5.1" | "LuaJIT" | "5.3"> = ["5.1", "LuaJIT", "5.3"];
  let lastErr: unknown;
  for (const luaVersion of versions) {
    try {
      return luaparse.parse(code, {
        locations: true,
        ranges: true,
        comments: false,
        luaVersion,
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

function extractExprName(node: LuaNode | undefined): string | null {
  if (!node) return null;
  if (node.type === "Identifier" && typeof node.name === "string") {
    return node.name;
  }
  if (node.type === "MemberExpression") {
    const base = extractExprName(node.base as LuaNode | undefined);
    const id = extractExprName(node.identifier as LuaNode | undefined);
    const indexer = typeof node.indexer === "string" ? node.indexer : ".";
    if (base && id) return `${base}${indexer}${id}`;
    return base ?? id;
  }
  return null;
}

function stripStringLiteral(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (raw.length >= 2 && ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))) {
    return raw.slice(1, -1);
  }
  return raw;
}

function getStringValueFromNode(node: LuaNode | undefined): string | null {
  if (!node || node.type !== "StringLiteral") return null;
  if (typeof node.value === "string") return node.value;
  return stripStringLiteral(node.raw);
}

function visitAst(node: LuaNode | undefined, visitor: (n: LuaNode, parent: LuaNode | null) => void, parent: LuaNode | null = null): void {
  if (!node || typeof node !== "object" || typeof node.type !== "string") return;
  visitor(node, parent);
  for (const [key, val] of Object.entries(node)) {
    if (key === "loc" || key === "range" || key === "type") continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === "object" && typeof (item as LuaNode).type === "string") {
          visitAst(item as LuaNode, visitor, node);
        }
      }
    } else if (val && typeof val === "object" && typeof (val as LuaNode).type === "string") {
      visitAst(val as LuaNode, visitor, node);
    }
  }
}

function collectLocalsInFunction(fnNode: LuaNode): Set<string> {
  const locals = new Set<string>();
  const params = Array.isArray(fnNode.parameters) ? (fnNode.parameters as LuaNode[]) : [];
  for (const p of params) {
    if (p.type === "Identifier" && typeof p.name === "string") {
      locals.add(p.name);
    }
  }

  const body = Array.isArray(fnNode.body) ? (fnNode.body as LuaNode[]) : [];
  for (const stmt of body) {
    visitAst(stmt, (n) => {
      if (n.type === "LocalStatement" && Array.isArray(n.variables)) {
        for (const v of n.variables as LuaNode[]) {
          if (v.type === "Identifier" && typeof v.name === "string") {
            locals.add(v.name);
          }
        }
      } else if (n.type === "FunctionDeclaration" && n.isLocal && n.identifier) {
        const name = extractExprName(n.identifier as LuaNode);
        if (name) locals.add(name);
      } else if (n.type === "ForNumericStatement" && n.variable) {
        const name = extractExprName(n.variable as LuaNode);
        if (name) locals.add(name);
      } else if (n.type === "ForGenericStatement" && Array.isArray(n.variables)) {
        for (const v of n.variables as LuaNode[]) {
          const name = extractExprName(v);
          if (name) locals.add(name);
        }
      }
    });
  }
  return locals;
}

function getRootIdent(name: string): string {
  return name.split(/[.:]/)[0];
}

function isInterestingGlobal(name: string, locals: Set<string>): boolean {
  const root = getRootIdent(name);
  if (!root || locals.has(root) || LUA_STDLIB.has(root)) return false;
  if (root.startsWith("arg")) return false;
  return true;
}

function analyzeFunctionBody(fn: LuaFuncInfo, knownFuncNames: Set<string>): void {
  const locals = collectLocalsInFunction(fn.node);
  const body = Array.isArray(fn.node.body) ? (fn.node.body as LuaNode[]) : [];

  for (const stmt of body) {
    visitAst(stmt, (n, parent) => {
      // Collect call expressions
      if (
        n.type === "CallExpression" ||
        n.type === "StringCallExpression" ||
        n.type === "TableCallExpression"
      ) {
        const base = n.base as LuaNode | undefined;
        const callee = extractExprName(base);
        if (callee) {
          fn.calls.add(callee);
        }
      }

      // Collect writes from AssignmentStatement LHS
      if (n.type === "AssignmentStatement" && Array.isArray(n.variables)) {
        for (const lhs of n.variables as LuaNode[]) {
          const name = extractExprName(lhs);
          if (name && isInterestingGlobal(name, locals) && !knownFuncNames.has(name)) {
            fn.writes.add(name);
          }
        }
        return;
      }

      // Collect global reads (member expressions like c.damage or bare global identifiers)
      if (n.type === "MemberExpression") {
        // Avoid double-counting nested base or LHS of assignment
        if (parent?.type === "AssignmentStatement") {
          const lhsVars = Array.isArray(parent.variables) ? (parent.variables as LuaNode[]) : [];
          if (lhsVars.includes(n)) return;
        }
        if (parent?.type === "CallExpression" && parent.base === n) return;
        const name = extractExprName(n);
        if (name && name.length <= 32 && isInterestingGlobal(name, locals) && !knownFuncNames.has(name)) {
          fn.reads.add(name);
        }
      } else if (n.type === "Identifier" && typeof n.name === "string") {
        if (
          parent?.type === "MemberExpression" ||
          parent?.type === "FunctionDeclaration" ||
          parent?.type === "LocalStatement" ||
          parent?.type === "TableKeyString" ||
          parent?.type === "LabelStatement" ||
          parent?.type === "GotoStatement" ||
          parent?.type === "ForNumericStatement" ||
          parent?.type === "ForGenericStatement"
        ) {
          return;
        }
        if (parent?.type === "CallExpression" && parent.base === n) return;
        if (parent?.type === "AssignmentStatement") {
          const lhsVars = Array.isArray(parent.variables) ? (parent.variables as LuaNode[]) : [];
          if (lhsVars.includes(n)) return;
        }
        if (isInterestingGlobal(n.name, locals) && !knownFuncNames.has(n.name)) {
          fn.reads.add(n.name);
        }
      }
    });
  }

  // Remove writes from reads to keep card chips crisp
  for (const w of fn.writes) {
    fn.reads.delete(w);
  }
}

function resolveLuaImport(importStr: string, allFiles: string[]): string | null {
  const normalized = importStr.replace(/\\/g, "/").replace(/^\.\//, "");
  const withExt = normalized.endsWith(".lua") ? normalized : `${normalized.replace(/\./g, "/")}.lua`;
  const baseName = path.posix.basename(withExt).toLowerCase();

  for (const f of allFiles) {
    const fLower = f.toLowerCase();
    if (fLower === withExt.toLowerCase() || fLower.endsWith(`/${withExt.toLowerCase()}`)) {
      return f;
    }
  }
  for (const f of allFiles) {
    if (path.posix.basename(f).toLowerCase() === baseName) {
      return f;
    }
  }
  return null;
}

export const luaAdapter: LanguageAdapter = {
  id: "lua",
  label: "Lua (luaparse AST)",

  detect(dir: string): number {
    if (!fs.existsSync(dir)) return 0;
    const luaFiles = walkFiles(dir, { extensions: [".lua"] });
    if (luaFiles.length === 0) return 0;
    if (fs.existsSync(path.join(dir, "project.godot"))) return 40;
    return 85;
  },

  scan(dir: string, options: ScanOptions = {}): BlueprintDocument {
    const absDir = path.resolve(dir);
    const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
    const luaFiles = walkFiles(absDir, { extensions: [".lua"] });

    const files: Record<string, BlueprintFile> = {};
    const usedNodeIds = new Set<string>();
    const usedGraphIds = new Set<string>(["root"]);
    const parsedFiles: ParsedLuaFile[] = [];

    for (const relPath of luaFiles) {
      const fullPath = path.join(absDir, relPath);
      const content = fs.readFileSync(fullPath, "utf8");
      const bytes = Buffer.byteLength(content, "utf8");
      const truncated = bytes > maxFileBytes;
      const lineCount = countFileLines(content);

      files[relPath] = truncated
        ? { language: "lua", truncated: true }
        : { language: "lua", content };

      const nodeId = makeUniqueId(usedNodeIds, slugifyId(relPath));
      const graphId = makeUniqueId(usedGraphIds, `file_${slugifyId(relPath)}`);

      const parsed: ParsedLuaFile = {
        relPath,
        graphId,
        nodeId,
        content,
        bytes,
        truncated,
        lineCount,
        imports: [],
        functions: [],
      };

      try {
        const chunk = parseLuaWithFallback(content);
        const usedFnIds = new Set<string>();
        const importSet = new Set<string>();

        visitAst(chunk, (n) => {
          // Extract dofile / dofile_once / require
          if (n.type === "CallExpression" || n.type === "StringCallExpression") {
            const callee = extractExprName(n.base as LuaNode | undefined);
            if (callee === "dofile" || callee === "dofile_once" || callee === "require") {
              let argStr: string | null = null;
              if (n.type === "StringCallExpression") {
                argStr = getStringValueFromNode(n.argument as LuaNode | undefined);
              } else if (Array.isArray(n.arguments) && n.arguments.length > 0) {
                argStr = getStringValueFromNode(n.arguments[0] as LuaNode | undefined);
              }
              if (argStr) importSet.add(argStr);
            }
          }

          // Top-level & member function declarations
          if (n.type === "FunctionDeclaration" && n.identifier) {
            const name = extractExprName(n.identifier as LuaNode);
            if (name && n.loc) {
              parsed.functions.push({
                id: makeUniqueId(usedFnIds, slugifyId(name)),
                name,
                startLine: n.loc.start.line,
                endLine: n.loc.end.line,
                isLocal: Boolean(n.isLocal),
                calls: new Set(),
                reads: new Set(),
                writes: new Set(),
                node: n,
              });
            }
          }

          // M.foo = function() ... end
          if (n.type === "AssignmentStatement" || n.type === "LocalStatement") {
            const vars = Array.isArray(n.variables) ? (n.variables as LuaNode[]) : [];
            const init = Array.isArray(n.init) ? (n.init as LuaNode[]) : [];
            for (let i = 0; i < Math.min(vars.length, init.length); i += 1) {
              const rhs = init[i];
              if (rhs?.type === "FunctionDeclaration" && !rhs.identifier && rhs.loc) {
                const name = extractExprName(vars[i]);
                if (name) {
                  parsed.functions.push({
                    id: makeUniqueId(usedFnIds, slugifyId(name)),
                    name,
                    startLine: rhs.loc.start.line,
                    endLine: rhs.loc.end.line,
                    isLocal: n.type === "LocalStatement",
                    calls: new Set(),
                    reads: new Set(),
                    writes: new Set(),
                    node: rhs,
                  });
                }
              }
            }
          }
        });

        parsed.imports = Array.from(importSet);
      } catch (err) {
        parsed.parseError = err instanceof Error ? err.message : String(err);
      }

      parsedFiles.push(parsed);
    }

    // Build global function -> owning file map for cross-file call edges
    const globalFuncOwner = new Map<string, ParsedLuaFile[]>();
    for (const pf of parsedFiles) {
      const fnNames = new Set(pf.functions.map((f) => f.name));
      for (const fn of pf.functions) {
        analyzeFunctionBody(fn, fnNames);
        const list = globalFuncOwner.get(fn.name) ?? [];
        list.push(pf);
        globalFuncOwner.set(fn.name, list);
      }
    }

    const fileByPath = new Map(parsedFiles.map((pf) => [pf.relPath, pf]));
    const rootNodes: BlueprintNode[] = [];
    const rootEdgeSet = new Set<string>();
    const rootEdges: BlueprintEdge[] = [];
    const graphs: Record<string, BlueprintGraph> = {};

    const addRootEdge = (from: string, to: string, kind: string, label?: string) => {
      if (from === to) return;
      const key = `${from}|${to}|${kind}|${label ?? ""}`;
      if (rootEdgeSet.has(key)) return;
      rootEdgeSet.add(key);
      rootEdges.push({ from, to, kind, label });
    };

    for (const pf of parsedFiles) {
      const baseLower = path.posix.basename(pf.relPath).toLowerCase();
      const isDataFile =
        pf.functions.length === 0 ||
        /enum|generated|actions|data|const/.test(baseLower);

      const hasSubgraph = pf.functions.length > 0;
      const shortText = pf.parseError
        ? `解析异常（${pf.parseError.slice(0, 48)}）`
        : pf.truncated
          ? `大文件（${(pf.bytes / 1024).toFixed(0)}KB，已截断）· ${pf.functions.length} 个函数`
          : `${pf.lineCount} 行 · ${pf.functions.length} 个函数`;

      rootNodes.push({
        id: pf.nodeId,
        name: pf.relPath,
        kind: isDataFile ? "data" : "module",
        subgraphId: hasSubgraph ? pf.graphId : undefined,
        short: shortText,
        source: {
          file: pf.relPath,
          lineRange: pf.lineCount > 0 ? [1, Math.min(40, pf.lineCount)] : undefined,
          snippet: pf.truncated
            ? sliceSnippet(pf.content, 1, Math.min(40, pf.lineCount), 40)
            : undefined,
        },
      });

      // Import edges (dofile / dofile_once / require)
      for (const imp of pf.imports) {
        const resolved = resolveLuaImport(imp, luaFiles);
        if (resolved) {
          const target = fileByPath.get(resolved);
          if (target) {
            addRootEdge(pf.nodeId, target.nodeId, "data", "dofile");
          }
        }
      }

      if (!hasSubgraph) continue;

      // Build function subgraph for this file
      const fnByName = new Map<string, LuaFuncInfo>();
      for (const fn of pf.functions) {
        if (!fnByName.has(fn.name)) fnByName.set(fn.name, fn);
      }

      const subNodes: BlueprintNode[] = pf.functions.map((fn) => ({
        id: fn.id,
        name: fn.name,
        kind: fn.name.startsWith("_") ? "entry" : "function",
        short: fn.isLocal
          ? `局部函数（L${fn.startLine}–${fn.endLine}）`
          : `函数定义（L${fn.startLine}–${fn.endLine}）`,
        reads: fn.reads.size > 0 ? Array.from(fn.reads).slice(0, 6) : undefined,
        writes: fn.writes.size > 0 ? Array.from(fn.writes).slice(0, 6) : undefined,
        source: {
          file: pf.relPath,
          lineRange: [fn.startLine, fn.endLine],
          snippet: pf.truncated
            ? sliceSnippet(pf.content, fn.startLine, fn.endLine, 60)
            : undefined,
        },
      }));

      const subEdgeSet = new Set<string>();
      const subEdges: BlueprintEdge[] = [];
      for (const fn of pf.functions) {
        for (const callee of fn.calls) {
          const targetFn = fnByName.get(callee);
          if (targetFn) {
            const kind = targetFn.id === fn.id ? "loop" : "call";
            const key = `${fn.id}|${targetFn.id}|${kind}`;
            if (!subEdgeSet.has(key)) {
              subEdgeSet.add(key);
              subEdges.push({ from: fn.id, to: targetFn.id, kind, label: targetFn.name });
            }
          } else {
            // Check cross-file call
            const owners = globalFuncOwner.get(callee);
            if (owners) {
              for (const owner of owners) {
                if (owner.nodeId !== pf.nodeId) {
                  addRootEdge(pf.nodeId, owner.nodeId, "call", callee);
                }
              }
            }
          }
        }
      }

      const entryIds = subNodes.filter((n) => n.kind === "entry").map((n) => n.id);
      graphs[pf.graphId] = {
        id: pf.graphId,
        title: `${path.posix.basename(pf.relPath)} 函数图`,
        description: `共 ${pf.functions.length} 个函数，${subEdges.length} 条调用边`,
        layoutDirection: "LR",
        nodes: subNodes,
        edges: subEdges,
        views:
          entryIds.length > 0
            ? [{ id: "entries", name: "入口函数", nodeIds: entryIds }]
            : undefined,
      };
    }

    const dataNodeIds = rootNodes.filter((n) => n.kind === "data").map((n) => n.id);
    const moduleNodeIds = rootNodes.filter((n) => n.kind === "module").map((n) => n.id);

    graphs.root = {
      id: "root",
      title: "Lua 文件依赖总览",
      description: `扫描 ${luaFiles.length} 个 .lua 文件`,
      layoutDirection: "LR",
      groups: [
        ...(moduleNodeIds.length > 0
          ? [{ id: "g_modules", title: "逻辑模块", color: "#b9e432", order: 1 }]
          : []),
        ...(dataNodeIds.length > 0
          ? [{ id: "g_data", title: "数据与生成文件", color: "#38bdf8", order: 2 }]
          : []),
      ],
      nodes: rootNodes.map((n) => ({
        ...n,
        groupId: n.kind === "data" ? "g_data" : "g_modules",
      })),
      edges: rootEdges,
      views: [
        ...(moduleNodeIds.length > 0
          ? [{ id: "modules", name: "逻辑模块", nodeIds: moduleNodeIds }]
          : []),
        ...(rootEdges.some((e) => e.kind === "call")
          ? [{ id: "calls", name: "跨文件调用", edgeKinds: ["call"] }]
          : []),
      ],
    };

    return {
      schemaVersion: "1.0",
      meta: {
        id: options.id ?? slugifyId(path.basename(absDir)),
        title: options.title ?? `${path.basename(absDir)} (Lua)`,
        subtitle: "Lua AST 静态扫描骨架",
        preset: "lua",
        rootGraphId: "root",
        sourceRoot: absDir,
      },
      files,
      graphs,
    };
  },
};
