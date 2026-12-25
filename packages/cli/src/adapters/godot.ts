import fs from "node:fs";
import path from "node:path";
import type {
  BlueprintDocument,
  BlueprintEdge,
  BlueprintFile,
  BlueprintGraph,
  BlueprintNode,
} from "@code-blueprint/schema";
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

interface ParsedAutoload {
  name: string;
  rawRef: string;
  relPath: string | null;
}

interface ParsedTscnConnection {
  signal: string;
  from: string;
  to: string;
  method: string;
}

interface ParsedTscn {
  relPath: string;
  rootName: string;
  rootType: string;
  rootScript: string | null;
  instancedScenes: Array<{ nodeName: string; scenePath: string }>;
  attachedScripts: string[];
  connections: ParsedTscnConnection[];
}

interface ParsedGdFunc {
  id: string;
  name: string;
  startLine: number;
  endLine: number;
  emits: Array<{ bus?: string; signal: string }>;
  connects: Array<{ bus?: string; signal: string; handler?: string }>;
  calls: Set<string>;
  autoloadRefs: Set<string>;
}

interface ParsedGdScript {
  relPath: string;
  graphId: string;
  content: string;
  bytes: number;
  truncated: boolean;
  lineCount: number;
  extendsType?: string;
  className?: string;
  signals: Array<{ name: string; line: number; id: string }>;
  funcs: ParsedGdFunc[];
  preloads: string[];
}

function getIndentWidth(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (ch === " ") width += 1;
    else if (ch === "\t") width += 4;
    else break;
  }
  return width;
}

function parseAttrMap(headerAttrs: string): Record<string, string> {
  const map: Record<string, string> = {};
  const re = /(\w+)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(headerAttrs)) !== null) {
    map[m[1]] = m[2];
  }
  return map;
}

function parseProjectGodot(content: string): {
  title?: string;
  mainSceneRef?: string;
  autoloads: Array<{ name: string; rawRef: string }>;
} {
  let section = "";
  let title: string | undefined;
  let mainSceneRef: string | undefined;
  const autoloads: Array<{ name: string; rawRef: string }> = [];

  for (const rawLine of content.split(/\r\n|\r|\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(";")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim();
      continue;
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const valRaw = line.slice(eqIdx + 1).trim();
    const val =
      valRaw.startsWith('"') && valRaw.endsWith('"') ? valRaw.slice(1, -1) : valRaw;

    if (section === "application" && key === "config/name") {
      title = val;
    } else if (section === "application" && key === "run/main_scene") {
      mainSceneRef = val;
    } else if (section === "autoload") {
      autoloads.push({ name: key, rawRef: val.replace(/^\*/, "") });
    }
  }

  return { title, mainSceneRef, autoloads };
}

function parseTscnFile(
  relPath: string,
  content: string,
  resolveRef: (ref: string) => string | null,
  uidToRelPath: Map<string, string>
): ParsedTscn {
  const extResources = new Map<string, { type: string; path: string }>();
  let currSection: "none" | "node" | "ext" | "connection" | "other" = "none";
  let currAttrs: Record<string, string> = {};
  let currBody: string[] = [];

  let rootName = path.posix.basename(relPath, ".tscn");
  let rootType = "Node";
  let rootScript: string | null = null;
  let seenFirstNode = false;
  const instancedScenes: Array<{ nodeName: string; scenePath: string }> = [];
  const attachedScripts = new Set<string>();
  const connections: ParsedTscnConnection[] = [];

  const flushSection = () => {
    if (currSection === "ext") {
      const id = currAttrs.id;
      const type = currAttrs.type ?? "";
      const p = currAttrs.path ?? "";
      const uid = currAttrs.uid;
      if (id && p) {
        const resolved = resolveRef(p);
        if (resolved) {
          extResources.set(id, { type, path: resolved });
          if (uid) uidToRelPath.set(uid, resolved);
        }
      }
    } else if (currSection === "node") {
      const isRoot = !seenFirstNode;
      seenFirstNode = true;
      if (isRoot) {
        if (currAttrs.name) rootName = currAttrs.name;
        if (currAttrs.type) rootType = currAttrs.type;
      }
      if (currAttrs.instance) {
        const instMatch = currAttrs.instance.match(/ExtResource\(\s*"([^"]+)"\s*\)/);
        const res = instMatch ? extResources.get(instMatch[1]) : undefined;
        if (res?.path) {
          instancedScenes.push({
            nodeName: currAttrs.name ?? path.posix.basename(res.path, ".tscn"),
            scenePath: res.path,
          });
        }
      }
      for (const bline of currBody) {
        const sMatch = bline.match(/^script\s*=\s*ExtResource\(\s*"([^"]+)"\s*\)/);
        if (sMatch) {
          const res = extResources.get(sMatch[1]);
          if (res?.path) {
            if (isRoot) rootScript = res.path;
            attachedScripts.add(res.path);
          }
        }
      }
    } else if (currSection === "connection") {
      if (currAttrs.signal && currAttrs.from && currAttrs.to && currAttrs.method) {
        connections.push({
          signal: currAttrs.signal,
          from: currAttrs.from,
          to: currAttrs.to,
          method: currAttrs.method,
        });
      }
    }
  };

  for (const rawLine of content.split(/\r\n|\r|\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      flushSection();
      currBody = [];
      const inner = trimmed.slice(1, -1).trim();
      const spaceIdx = inner.indexOf(" ");
      const head = spaceIdx === -1 ? inner : inner.slice(0, spaceIdx);
      const attrStr = spaceIdx === -1 ? "" : inner.slice(spaceIdx + 1);
      currAttrs = parseAttrMap(attrStr);

      if (head === "gd_scene" && currAttrs.uid) {
        uidToRelPath.set(currAttrs.uid, relPath);
        currSection = "other";
      } else if (head === "ext_resource") {
        currSection = "ext";
      } else if (head === "node") {
        currSection = "node";
        // Handle instance=ExtResource("...") without quotes around value
        const unquotedInst = attrStr.match(/instance\s*=\s*(ExtResource\(\s*"[^"]+"\s*\))/);
        if (unquotedInst) currAttrs.instance = unquotedInst[1];
      } else if (head === "connection") {
        currSection = "connection";
      } else {
        currSection = "other";
      }
      continue;
    }
    if (trimmed) {
      currBody.push(trimmed);
    }
  }
  flushSection();

  return {
    relPath,
    rootName,
    rootType,
    rootScript,
    instancedScenes,
    attachedScripts: Array.from(attachedScripts),
    connections,
  };
}

function scanGdScript(
  relPath: string,
  graphId: string,
  content: string,
  bytes: number,
  truncated: boolean,
  autoloadNames: Set<string>,
  resolveRef: (ref: string) => string | null
): ParsedGdScript {
  const lines = content.split(/\r\n|\r|\n/);
  const lineCount = lines.length;
  const usedIds = new Set<string>();

  let extendsType: string | undefined;
  let className: string | undefined;
  const signals: Array<{ name: string; line: number; id: string }> = [];
  const funcs: ParsedGdFunc[] = [];
  const preloadSet = new Set<string>();

  // First pass: declarations + indentation-bounded line ranges
  let currentFunc: { func: ParsedGdFunc; indent: number } | null = null;
  let lastNonEmptyLine = 1;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const lineNum = i + 1;
    const trimmed = raw.trim();
    const indent = getIndentWidth(raw);

    // Track preloads anywhere in script
    const preloadRe = /\b(?:preload|load)\(\s*"([^"]+)"\s*\)/g;
    let pm: RegExpExecArray | null;
    while ((pm = preloadRe.exec(raw)) !== null) {
      const resolved = resolveRef(pm[1]);
      if (resolved) preloadSet.add(resolved);
    }

    if (!trimmed || trimmed.startsWith("#")) continue;

    // Close previous func when dedented back to or below its header indent
    if (currentFunc && indent <= currentFunc.indent) {
      currentFunc.func.endLine = lastNonEmptyLine;
      currentFunc = null;
    }

    lastNonEmptyLine = lineNum;

    if (indent === 0) {
      const extMatch = trimmed.match(/^extends\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (extMatch) extendsType = extMatch[1];

      const clsMatch = trimmed.match(/^class_name\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (clsMatch) className = clsMatch[1];

      const sigMatch = trimmed.match(/^signal\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (sigMatch) {
        signals.push({
          name: sigMatch[1],
          line: lineNum,
          id: makeUniqueId(usedIds, `sig_${sigMatch[1]}`),
        });
      }
    }

    const fnMatch = trimmed.match(/^(?:static\s+)?func\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (fnMatch) {
      const fnObj: ParsedGdFunc = {
        id: makeUniqueId(usedIds, slugifyId(fnMatch[1])),
        name: fnMatch[1],
        startLine: lineNum,
        endLine: lineNum,
        emits: [],
        connects: [],
        calls: new Set(),
        autoloadRefs: new Set(),
      };
      funcs.push(fnObj);
      currentFunc = { func: fnObj, indent };
    }
  }
  if (currentFunc) {
    currentFunc.func.endLine = lastNonEmptyLine;
  }

  // Second pass: analyze bodies for emits, connects, autoload refs, and intra-script calls
  const funcNameSet = new Set(funcs.map((f) => f.name));
  const signalNameSet = new Set(signals.map((s) => s.name));

  for (const fn of funcs) {
    for (let ln = fn.startLine; ln <= fn.endLine; ln += 1) {
      const raw = lines[ln - 1] ?? "";
      const codeOnly = raw.split("#")[0];
      if (!codeOnly.trim()) continue;

      // Signal emissions: Bus.sig.emit(...) | sig.emit(...) | emit_signal("sig")
      const busEmitRe = /\b([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)\.emit\s*\(/g;
      let m: RegExpExecArray | null;
      while ((m = busEmitRe.exec(codeOnly)) !== null) {
        fn.emits.push({ bus: m[1], signal: m[2] });
      }
      const localEmitRe = /(?<!\.)\b([A-Za-z_][A-Za-z0-9_]*)\.emit\s*\(/g;
      while ((m = localEmitRe.exec(codeOnly)) !== null) {
        if (signalNameSet.has(m[1])) fn.emits.push({ signal: m[1] });
      }
      const emitStrRe = /\bemit_signal\s*\(\s*"([^"]+)"/g;
      while ((m = emitStrRe.exec(codeOnly)) !== null) {
        fn.emits.push({ signal: m[1] });
      }

      // Signal connects: Bus.sig.connect(handler)
      const busConnRe = /\b([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)\.connect\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)?/g;
      while ((m = busConnRe.exec(codeOnly)) !== null) {
        fn.connects.push({ bus: m[1], signal: m[2], handler: m[3] });
      }

      // Autoload member usage
      for (const alName of autoloadNames) {
        const alRe = new RegExp(`\\b${alName}\\.([A-Za-z_][A-Za-z0-9_]*)`, "g");
        while ((m = alRe.exec(codeOnly)) !== null) {
          fn.autoloadRefs.add(`${alName}.${m[1]}`);
        }
      }

      // Intra-script calls (skip definition header line)
      if (ln > fn.startLine) {
        const callRe = /(?<!\.)\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
        while ((m = callRe.exec(codeOnly)) !== null) {
          const callee = m[1];
          if (funcNameSet.has(callee)) {
            fn.calls.add(callee);
          }
        }
      }
    }
  }

  return {
    relPath,
    graphId,
    content,
    bytes,
    truncated,
    lineCount,
    extendsType,
    className,
    signals,
    funcs,
    preloads: Array.from(preloadSet),
  };
}

function isGodotEntryFunc(name: string): boolean {
  return (
    name === "_ready" ||
    name === "_process" ||
    name === "_physics_process" ||
    name === "_input" ||
    name === "_unhandled_input" ||
    name === "_enter_tree" ||
    name === "_exit_tree" ||
    name.startsWith("_on_")
  );
}

export const godotAdapter: LanguageAdapter = {
  id: "godot",
  label: "Godot 4 (.godot / .tscn / .gd)",

  detect(dir: string): number {
    if (!fs.existsSync(dir)) return 0;
    if (fs.existsSync(path.join(dir, "project.godot"))) return 95;
    const tscn = walkFiles(dir, { extensions: [".tscn", ".gd"] });
    return tscn.length > 0 ? 75 : 0;
  },

  scan(dir: string, options: ScanOptions = {}): BlueprintDocument {
    const absDir = path.resolve(dir);
    const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;

    const uidFiles = walkFiles(absDir, { extensions: [".uid"] });
    const tscnFiles = walkFiles(absDir, { extensions: [".tscn"] });
    const gdFiles = walkFiles(absDir, { extensions: [".gd"] });

    // Pass 1: build uid:// -> relPath index
    const uidToRelPath = new Map<string, string>();
    for (const uidFile of uidFiles) {
      const targetRel = uidFile.slice(0, -4); // strip ".uid"
      if (!fs.existsSync(path.join(absDir, targetRel))) continue;
      const uidStr = fs.readFileSync(path.join(absDir, uidFile), "utf8").trim().split(/\r?\n/)[0]?.trim();
      if (uidStr && uidStr.startsWith("uid://")) {
        uidToRelPath.set(uidStr, targetRel);
      }
    }

    const resolveRef = (rawRef: string): string | null => {
      const ref = rawRef.trim();
      if (ref.startsWith("res://")) {
        const rel = ref.slice("res://".length).replace(/\\/g, "/");
        return fs.existsSync(path.join(absDir, rel)) ? rel : null;
      }
      if (ref.startsWith("uid://")) {
        return uidToRelPath.get(ref) ?? null;
      }
      return null;
    };

    // Pass 2: parse project.godot
    const projPath = path.join(absDir, "project.godot");
    const projInfo = fs.existsSync(projPath)
      ? parseProjectGodot(fs.readFileSync(projPath, "utf8"))
      : { autoloads: [] as Array<{ name: string; rawRef: string }> };

    // Pass 3: parse .tscn files (also populates uids from gd_scene & ext_resource)
    const parsedScenes: ParsedTscn[] = [];
    for (const relPath of tscnFiles) {
      const content = fs.readFileSync(path.join(absDir, relPath), "utf8");
      parsedScenes.push(parseTscnFile(relPath, content, resolveRef, uidToRelPath));
    }

    // Resolve autoloads & main scene now that all UIDs are collected
    const autoloads: ParsedAutoload[] = projInfo.autoloads.map((a) => ({
      name: a.name,
      rawRef: a.rawRef,
      relPath: resolveRef(a.rawRef),
    }));
    const autoloadByName = new Map(autoloads.map((a) => [a.name, a]));
    const autoloadNames = new Set(autoloads.map((a) => a.name));
    const mainScenePath = projInfo.mainSceneRef ? resolveRef(projInfo.mainSceneRef) : null;

    // Pass 4: scan all .gd scripts
    const files: Record<string, BlueprintFile> = {};
    const usedGraphIds = new Set<string>(["root"]);
    const parsedScripts: ParsedGdScript[] = [];
    const scriptByPath = new Map<string, ParsedGdScript>();

    for (const relPath of gdFiles) {
      const content = fs.readFileSync(path.join(absDir, relPath), "utf8");
      const bytes = Buffer.byteLength(content, "utf8");
      const truncated = bytes > maxFileBytes;
      files[relPath] = truncated
        ? { language: "gdscript", truncated: true }
        : { language: "gdscript", content };

      const graphId = makeUniqueId(usedGraphIds, `gd_${slugifyId(relPath)}`);
      const parsed = scanGdScript(relPath, graphId, content, bytes, truncated, autoloadNames, resolveRef);
      parsedScripts.push(parsed);
      scriptByPath.set(relPath, parsed);
    }

    // Pass 5: assemble root architecture graph + script subgraphs
    const usedRootNodeIds = new Set<string>();
    const rootNodes: BlueprintNode[] = [];
    const pathToRootNodeId = new Map<string, string>();
    const autoloadNameToNodeId = new Map<string, string>();
    const ownedScriptPaths = new Set<string>();
    const graphs: Record<string, BlueprintGraph> = {};

    // Build script subgraphs first so we know valid subgraphIds
    const validSubgraphs = new Set<string>();
    for (const sc of parsedScripts) {
      if (sc.funcs.length === 0 && sc.signals.length === 0) continue;
      validSubgraphs.add(sc.graphId);

      const subNodes: BlueprintNode[] = [];
      for (const sig of sc.signals) {
        subNodes.push({
          id: sig.id,
          name: sig.name,
          kind: "signal_bus",
          short: `signal 声明（L${sig.line}）`,
          source: {
            file: sc.relPath,
            lineRange: [sig.line, sig.line],
            snippet: sc.truncated ? sliceSnippet(sc.content, sig.line, sig.line, 10) : undefined,
          },
        });
      }

      const fnByName = new Map(sc.funcs.map((f) => [f.name, f]));
      const sigByName = new Map(sc.signals.map((s) => [s.name, s]));

      for (const fn of sc.funcs) {
        const isEntry = isGodotEntryFunc(fn.name);
        subNodes.push({
          id: fn.id,
          name: fn.name,
          kind: isEntry ? "entry" : "function",
          short: `func（L${fn.startLine}–${fn.endLine}）`,
          reads: fn.autoloadRefs.size > 0 ? Array.from(fn.autoloadRefs).slice(0, 6) : undefined,
          writes:
            fn.emits.length > 0
              ? Array.from(new Set(fn.emits.map((e) => (e.bus ? `${e.bus}.${e.signal}` : e.signal)))).slice(0, 6)
              : undefined,
          source: {
            file: sc.relPath,
            lineRange: [fn.startLine, fn.endLine],
            snippet: sc.truncated ? sliceSnippet(sc.content, fn.startLine, fn.endLine, 60) : undefined,
          },
        });
      }

      const subEdgeSet = new Set<string>();
      const subEdges: BlueprintEdge[] = [];
      const addSubEdge = (from: string, to: string, kind: string, label?: string) => {
        const key = `${from}|${to}|${kind}|${label ?? ""}`;
        if (subEdgeSet.has(key)) return;
        subEdgeSet.add(key);
        subEdges.push({ from, to, kind, label });
      };

      for (const fn of sc.funcs) {
        for (const callee of fn.calls) {
          const target = fnByName.get(callee);
          if (target) {
            addSubEdge(fn.id, target.id, target.id === fn.id ? "loop" : "call", target.name);
          }
        }
        for (const em of fn.emits) {
          if (!em.bus) {
            const sig = sigByName.get(em.signal);
            if (sig) addSubEdge(fn.id, sig.id, "event", `emit:${em.signal}`);
          }
        }
      }

      const entryIds = subNodes.filter((n) => n.kind === "entry").map((n) => n.id);
      graphs[sc.graphId] = {
        id: sc.graphId,
        title: `${path.posix.basename(sc.relPath)}`,
        description: [
          sc.className ? `class_name ${sc.className}` : "",
          sc.extendsType ? `extends ${sc.extendsType}` : "",
          `${sc.signals.length} signals · ${sc.funcs.length} funcs`,
        ]
          .filter(Boolean)
          .join(" | "),
        layoutDirection: "LR",
        nodes: subNodes,
        edges: subEdges,
        views:
          entryIds.length > 0
            ? [{ id: "entries", name: "生命周期/回调", nodeIds: entryIds }]
            : undefined,
      };
    }

    // Root nodes: Autoloads
    for (const al of autoloads) {
      const sc = al.relPath ? scriptByPath.get(al.relPath) : undefined;
      if (al.relPath) ownedScriptPaths.add(al.relPath);
      const nodeId = makeUniqueId(usedRootNodeIds, `auto_${slugifyId(al.name)}`);
      autoloadNameToNodeId.set(al.name, nodeId);
      if (al.relPath) pathToRootNodeId.set(al.relPath, nodeId);

      const isBus = Boolean(sc && sc.signals.length > 0 && sc.funcs.length === 0);
      rootNodes.push({
        id: nodeId,
        name: al.name,
        kind: isBus ? "signal_bus" : "autoload",
        groupId: "g_autoload",
        subgraphId: sc && validSubgraphs.has(sc.graphId) ? sc.graphId : undefined,
        short: isBus
          ? `全局信号总线 · ${sc?.signals.length ?? 0} 个信号`
          : `Autoload 单例 · ${sc?.funcs.length ?? 0} 个函数`,
        source: sc
          ? {
              file: sc.relPath,
              lineRange: [1, Math.min(40, sc.lineCount)],
              snippet: sc.truncated ? sliceSnippet(sc.content, 1, Math.min(40, sc.lineCount), 40) : undefined,
            }
          : undefined,
      });
    }

    // Root nodes: .tscn scenes
    for (const scene of parsedScenes) {
      const nodeId = makeUniqueId(usedRootNodeIds, `scene_${slugifyId(scene.relPath)}`);
      pathToRootNodeId.set(scene.relPath, nodeId);
      const sc = scene.rootScript ? scriptByPath.get(scene.rootScript) : undefined;
      if (scene.rootScript) ownedScriptPaths.add(scene.rootScript);
      const isMain = mainScenePath === scene.relPath;

      rootNodes.push({
        id: nodeId,
        name: path.posix.basename(scene.relPath),
        kind: "scene",
        groupId: "g_scenes",
        subgraphId: sc && validSubgraphs.has(sc.graphId) ? sc.graphId : undefined,
        short: `${isMain ? "★ 主场景 · " : ""}${scene.rootType}${sc ? ` · ${path.posix.basename(sc.relPath)}` : ""}`,
        source: sc
          ? {
              file: sc.relPath,
              lineRange: [1, Math.min(40, sc.lineCount)],
              snippet: sc.truncated ? sliceSnippet(sc.content, 1, Math.min(40, sc.lineCount), 40) : undefined,
            }
          : undefined,
      });
    }

    // Root nodes: standalone .gd scripts (not owned by autoload or scene root)
    for (const sc of parsedScripts) {
      if (ownedScriptPaths.has(sc.relPath)) continue;
      if (!validSubgraphs.has(sc.graphId)) continue;
      const nodeId = makeUniqueId(usedRootNodeIds, `gd_${slugifyId(sc.relPath)}`);
      pathToRootNodeId.set(sc.relPath, nodeId);

      rootNodes.push({
        id: nodeId,
        name: sc.className ?? path.posix.basename(sc.relPath),
        kind: "script",
        groupId: "g_scripts",
        subgraphId: sc.graphId,
        short: `${sc.extendsType ? `extends ${sc.extendsType}` : "GDScript"} · ${sc.funcs.length} funcs`,
        source: {
          file: sc.relPath,
          lineRange: [1, Math.min(40, sc.lineCount)],
          snippet: sc.truncated ? sliceSnippet(sc.content, 1, Math.min(40, sc.lineCount), 40) : undefined,
        },
      });
    }

    // Root edges
    const rootEdgeSet = new Set<string>();
    const rootEdges: BlueprintEdge[] = [];
    const addRootEdge = (from: string, to: string, kind: string, label?: string) => {
      if (from === to) return;
      const key = `${from}|${to}|${kind}|${label ?? ""}`;
      if (rootEdgeSet.has(key)) return;
      rootEdgeSet.add(key);
      rootEdges.push({ from, to, kind, label });
    };

    for (const scene of parsedScenes) {
      const fromId = pathToRootNodeId.get(scene.relPath);
      if (!fromId) continue;

      for (const inst of scene.instancedScenes) {
        const toId = pathToRootNodeId.get(inst.scenePath);
        if (toId) addRootEdge(fromId, toId, "call", inst.nodeName);
      }

      for (const conn of scene.connections) {
        addRootEdge(fromId, fromId, "event", conn.signal);
      }

      // Wire script relationships from root script to scene node
      if (scene.rootScript) {
        const sc = scriptByPath.get(scene.rootScript);
        if (sc) {
          wireScriptEdges(sc, fromId);
        }
      }
    }

    function wireScriptEdges(sc: ParsedGdScript, ownerNodeId: string): void {
      for (const pre of sc.preloads) {
        const targetId = pathToRootNodeId.get(pre);
        if (targetId && targetId !== ownerNodeId) {
          addRootEdge(ownerNodeId, targetId, "data", "preload");
        }
      }
      for (const fn of sc.funcs) {
        for (const em of fn.emits) {
          if (em.bus) {
            const busNodeId = autoloadNameToNodeId.get(em.bus);
            if (busNodeId) addRootEdge(ownerNodeId, busNodeId, "event", `emit:${em.signal}`);
          }
        }
        for (const cn of fn.connects) {
          if (cn.bus) {
            const busNodeId = autoloadNameToNodeId.get(cn.bus);
            if (busNodeId) addRootEdge(busNodeId, ownerNodeId, "event", `on:${cn.signal}`);
          }
        }
        for (const ref of fn.autoloadRefs) {
          const alName = ref.split(".")[0];
          const alNodeId = autoloadNameToNodeId.get(alName);
          const alInfo = autoloadByName.get(alName);
          if (alNodeId && alNodeId !== ownerNodeId && alInfo) {
            // Skip duplicate data edge if already linked via event emit/connect
            addRootEdge(ownerNodeId, alNodeId, "data", alName);
          }
        }
      }
    }

    for (const al of autoloads) {
      const ownerId = autoloadNameToNodeId.get(al.name);
      const sc = al.relPath ? scriptByPath.get(al.relPath) : undefined;
      if (ownerId && sc) wireScriptEdges(sc, ownerId);
    }

    for (const sc of parsedScripts) {
      if (ownedScriptPaths.has(sc.relPath)) continue;
      const ownerId = pathToRootNodeId.get(sc.relPath);
      if (ownerId) wireScriptEdges(sc, ownerId);
    }

    const usedGroups = new Set(rootNodes.map((n) => n.groupId).filter(Boolean));
    const groups = [
      { id: "g_autoload", title: "Autoload 单例与信号总线", color: "#ff7b00", order: 1 },
      { id: "g_scenes", title: "场景层级 (.tscn)", color: "#38bdf8", order: 2 },
      { id: "g_scripts", title: "独立脚本 (.gd)", color: "#b9e432", order: 3 },
    ].filter((g) => usedGroups.has(g.id));

    const archIds = rootNodes
      .filter((n) => n.kind === "autoload" || n.kind === "signal_bus" || n.kind === "scene")
      .map((n) => n.id);

    graphs.root = {
      id: "root",
      title: "Godot 项目架构总览",
      description: `${autoloads.length} Autoload · ${parsedScenes.length} 场景 · ${parsedScripts.length} 脚本`,
      layoutDirection: "LR",
      groups,
      nodes: rootNodes,
      edges: rootEdges,
      views: [
        ...(rootEdges.some((e) => e.kind === "event")
          ? [{ id: "signals", name: "信号事件流", edgeKinds: ["event"] }]
          : []),
        ...(archIds.length > 0 ? [{ id: "scenes", name: "场景与单例", nodeIds: archIds }] : []),
      ],
    };

    return {
      schemaVersion: "1.0",
      meta: {
        id: options.id ?? slugifyId(path.basename(absDir)),
        title: options.title ?? projInfo.title ?? path.basename(absDir),
        subtitle: "Godot 4 静态扫描骨架",
        preset: "godot",
        rootGraphId: "root",
        sourceRoot: absDir,
      },
      files,
      graphs,
    };
  },
};
