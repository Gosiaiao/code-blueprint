import {
  makeDeterministicEdgeId,
  type BlueprintNode,
  type NormalizedBlueprintEdge,
} from "@code-blueprint/schema";
import type { StateCreator } from "zustand";
import { makeUniqueId, type MutateDocFn } from "../storeHelpers";
import type { BlueprintState } from "../useBlueprintStore";

export interface SourceSyncSlice {
  setSourceRoot: (rootDir: string) => void;
  updateNodeCodeInMemory: (
    graphId: string,
    nodeId: string,
    opts: {
      file?: string;
      language?: string;
      code: string;
      mode: "replace-range" | "append-function" | "snippet";
    }
  ) => { newLineRange?: [number, number]; lineDelta: number };
  applyDiskWriteResult: (
    graphId: string,
    nodeId: string,
    opts: {
      file: string;
      language: string;
      newContent: string;
      newLineRange: [number, number];
      oldEndLine?: number;
      lineDelta: number;
    }
  ) => void;
  reloadFileContentInMemory: (file: string, language: string, content: string) => void;
  syncRescannedFile: (
    graphId: string,
    payload: {
      file: string;
      language: string;
      content: string;
      functions: Array<{
        name: string;
        kind: string;
        startLine: number;
        endLine: number;
        calls: string[];
      }>;
    }
  ) => {
    updatedNodes: number;
    addedNodes: number;
    addedEdges: number;
    removedEdges: number;
    staleNodes: string[];
  };
}

export function createSourceSyncSlice(
  mutateDocument: MutateDocFn
): StateCreator<BlueprintState, [], [], SourceSyncSlice> {
  return (_set, get) => ({
    setSourceRoot: (rootDir) => {
      mutateDocument(
        (draft) => {
          draft.meta.sourceRoot = rootDir.trim() || undefined;
        },
        { touchMeta: true, touchGraphs: false, touchFiles: false }
      );
    },

    updateNodeCodeInMemory: (graphId, nodeId, opts) => {
      let result: { newLineRange?: [number, number]; lineDelta: number } = { lineDelta: 0 };

      mutateDocument(
        (draft) => {
          const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
          if (!node) return;
          const normalizedCode = opts.code.replace(/\r\n|\r/g, "\n");
          const newLines = normalizedCode.split("\n");

          if (opts.mode === "snippet" || !opts.file?.trim()) {
            node.source = {
              ...node.source,
              file: opts.file?.trim() || node.source?.file,
              snippet: normalizedCode,
            };
            result = { newLineRange: node.source.lineRange, lineDelta: 0 };
            return;
          }

          const fileKey = opts.file.trim();
          if (!draft.files) draft.files = {};
          const existingFile = draft.files[fileKey];
          const lang = opts.language || existingFile?.language || "lua";

          if (
            opts.mode === "replace-range" &&
            existingFile?.content &&
            node.source?.file === fileKey &&
            node.source.lineRange
          ) {
            const eol = existingFile.content.includes("\r\n") ? "\r\n" : "\n";
            const lines = existingFile.content.split(/\r\n|\r|\n/);
            const [start, end] = node.source.lineRange;
            const safeStart = Math.max(1, Math.min(lines.length, start));
            const safeEnd = Math.max(safeStart, Math.min(lines.length, end));
            const merged = [
              ...lines.slice(0, safeStart - 1),
              ...newLines,
              ...lines.slice(safeEnd),
            ];
            const newRange: [number, number] = [safeStart, safeStart + newLines.length - 1];
            const lineDelta = newLines.length - (safeEnd - safeStart + 1);

            draft.files[fileKey] = { language: lang, content: merged.join(eol), truncated: false };
            node.source = { file: fileKey, lineRange: newRange };

            if (lineDelta !== 0) {
              for (const g of Object.values(draft.graphs)) {
                for (const other of g.nodes) {
                  if (other.id === nodeId && g.id === graphId) continue;
                  if (other.source?.file === fileKey && other.source.lineRange) {
                    if (other.source.lineRange[0] > safeEnd) {
                      other.source.lineRange = [
                        other.source.lineRange[0] + lineDelta,
                        other.source.lineRange[1] + lineDelta,
                      ];
                    }
                  }
                }
              }
            }
            result = { newLineRange: newRange, lineDelta };
            return;
          }

          if (existingFile?.content) {
            const eol = existingFile.content.includes("\r\n") ? "\r\n" : "\n";
            const rawLines = existingFile.content.split(/\r\n|\r|\n/);
            const base =
              rawLines.length > 0 && rawLines[rawLines.length - 1] === ""
                ? rawLines.slice(0, -1)
                : rawLines;
            const prefix = base.length > 0 && base[base.length - 1] !== "" ? [...base, ""] : base;
            const startLine = prefix.length + 1;
            const newRange: [number, number] = [startLine, startLine + newLines.length - 1];
            const merged = [...prefix, ...newLines, ""];
            draft.files[fileKey] = { language: lang, content: merged.join(eol), truncated: false };
            node.source = { file: fileKey, lineRange: newRange };
            result = { newLineRange: newRange, lineDelta: 0 };
          } else {
            const newRange: [number, number] = [1, Math.max(1, newLines.length)];
            draft.files[fileKey] = {
              language: lang,
              content: normalizedCode,
              truncated: false,
            };
            node.source = { file: fileKey, lineRange: newRange };
            result = { newLineRange: newRange, lineDelta: 0 };
          }
        },
        { touchMeta: false, touchGraphs: true, touchFiles: true }
      );

      return result;
    },

    applyDiskWriteResult: (graphId, nodeId, opts) => {
      mutateDocument(
        (draft) => {
          if (!draft.files) draft.files = {};
          draft.files[opts.file] = {
            language: opts.language,
            content: opts.newContent,
            truncated: false,
          };
          const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
          if (node) {
            node.source = {
              file: opts.file,
              lineRange: opts.newLineRange,
            };
          }
          if (opts.lineDelta !== 0 && opts.oldEndLine !== undefined) {
            for (const g of Object.values(draft.graphs)) {
              for (const other of g.nodes) {
                if (g.id === graphId && other.id === nodeId) continue;
                if (other.source?.file === opts.file && other.source.lineRange) {
                  if (other.source.lineRange[0] > opts.oldEndLine) {
                    other.source.lineRange = [
                      other.source.lineRange[0] + opts.lineDelta,
                      other.source.lineRange[1] + opts.lineDelta,
                    ];
                  }
                }
              }
            }
          }
        },
        { touchMeta: false, touchGraphs: true, touchFiles: true }
      );
    },

    reloadFileContentInMemory: (file, language, content) => {
      mutateDocument(
        (draft) => {
          if (!draft.files) draft.files = {};
          draft.files[file] = {
            language,
            content,
            truncated: false,
          };
        },
        { touchMeta: false, touchGraphs: false, touchFiles: true }
      );
    },

    syncRescannedFile: (graphId, payload) => {
      const stats = {
        updatedNodes: 0,
        addedNodes: 0,
        addedEdges: 0,
        removedEdges: 0,
        staleNodes: [] as string[],
      };
      const newPositions: Record<string, { x: number; y: number }> = {};

      mutateDocument(
        (draft) => {
          if (!draft.files) draft.files = {};
          draft.files[payload.file] = {
            language: payload.language,
            content: payload.content,
            truncated: false,
          };

          const graph = draft.graphs[graphId];
          if (!graph) return;

          const saved = get().savedPositions[graphId] ?? {};
          let maxY = 100;
          for (const n of graph.nodes) {
            const y = saved[n.id]?.y ?? n.position?.y ?? 100;
            if (y > maxY) maxY = y;
          }

          const existingNodeIds = new Set(graph.nodes.map((n) => n.id));
          const fileNodes = graph.nodes.filter((n) => n.source?.file === payload.file);
          const byName = new Map<string, BlueprintNode>();
          for (const n of fileNodes) {
            byName.set(n.name, n);
          }

          const matchedNodeIds = new Set<string>();
          const fnByNodeId = new Map<string, (typeof payload.functions)[number]>();
          const baseX = 120;
          let addedCol = 0;

          for (const fn of payload.functions) {
            const existing = byName.get(fn.name);
            if (existing) {
              existing.source = {
                file: payload.file,
                lineRange: [fn.startLine, fn.endLine],
              };
              matchedNodeIds.add(existing.id);
              fnByNodeId.set(existing.id, fn);
              stats.updatedNodes += 1;
            } else {
              const slug =
                fn.name
                  .toLowerCase()
                  .replace(/[^a-z0-9_]+/g, "_")
                  .replace(/^_+|_+$/g, "") || "fn";
              const newId = makeUniqueId(existingNodeIds, slug);
              existingNodeIds.add(newId);
              const pos = {
                x: baseX + addedCol * 320,
                y: maxY + 150,
              };
              addedCol += 1;
              const created: BlueprintNode = {
                id: newId,
                name: fn.name,
                kind: fn.kind || "function",
                short: "重扫发现的新函数（可补充说明）",
                position: pos,
                source: {
                  file: payload.file,
                  lineRange: [fn.startLine, fn.endLine],
                },
              };
              graph.nodes.push(created);
              newPositions[newId] = pos;
              matchedNodeIds.add(newId);
              fnByNodeId.set(newId, fn);
              stats.addedNodes += 1;
            }
          }

          for (const n of fileNodes) {
            if (
              !matchedNodeIds.has(n.id) &&
              n.kind !== "module" &&
              n.kind !== "data" &&
              n.kind !== "script"
            ) {
              stats.staleNodes.push(n.name);
            }
          }

          const targetByName = new Map<string, string>();
          for (const n of graph.nodes) {
            if (!matchedNodeIds.has(n.id)) continue;
            targetByName.set(n.name, n.id);
            const shortParts = n.name.split(/[.:]/);
            const shortName = shortParts[shortParts.length - 1];
            if (shortName && !targetByName.has(shortName)) {
              targetByName.set(shortName, n.id);
            }
          }

          const desiredCalls = new Set<string>();
          for (const [fromId, fn] of fnByNodeId.entries()) {
            for (const callee of fn.calls) {
              const shortCallee = callee.split(/[.:]/).pop() ?? callee;
              const toId = targetByName.get(callee) ?? targetByName.get(shortCallee);
              if (!toId || toId === fromId) continue;
              desiredCalls.add(`${fromId}=>${toId}`);
            }
          }

          const keptEdges: NormalizedBlueprintEdge[] = [];
          for (const e of graph.edges) {
            const isPlainCall = !e.kind || e.kind === "call";
            const bothMatched = matchedNodeIds.has(e.from) && matchedNodeIds.has(e.to);
            if (isPlainCall && bothMatched && !desiredCalls.has(`${e.from}=>${e.to}`)) {
              stats.removedEdges += 1;
              continue;
            }
            keptEdges.push(e);
          }
          graph.edges = keptEdges;

          const existingPairs = new Set(graph.edges.map((e) => `${e.from}=>${e.to}`));
          const existingEdgeIds = new Set(graph.edges.map((e) => e.id));
          for (const pair of desiredCalls) {
            if (existingPairs.has(pair)) continue;
            const [from, to] = pair.split("=>");
            let idx = 0;
            let eid = makeDeterministicEdgeId(from, to, "call", idx);
            while (existingEdgeIds.has(eid)) {
              idx += 1;
              eid = makeDeterministicEdgeId(from, to, "call", idx);
            }
            existingEdgeIds.add(eid);
            existingPairs.add(pair);
            graph.edges.push({
              id: eid,
              from,
              to,
              kind: "call",
            });
            stats.addedEdges += 1;
          }
        },
        { touchMeta: false, touchGraphs: true, touchFiles: true }
      );

      if (Object.keys(newPositions).length > 0) {
        get().saveGraphPositionsBulk(graphId, newPositions);
      }

      return stats;
    },
  });
}
