import { useEffect, useMemo, useRef, useState } from "react";
import type {
  BlueprintFile,
  BlueprintNodeSource,
  NormalizedBlueprintDocument,
} from "@code-blueprint/schema";
import langGdscript from "@shikijs/langs/gdscript";
import langJavascript from "@shikijs/langs/javascript";
import langJson from "@shikijs/langs/json";
import langLua from "@shikijs/langs/lua";
import langPython from "@shikijs/langs/python";
import langTypescript from "@shikijs/langs/typescript";
import themeDarkPlus from "@shikijs/themes/dark-plus";
import themeLightPlus from "@shikijs/themes/light-plus";
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { IconCopy } from "../components/Icons";
import { useBlueprintStore } from "../store/useBlueprintStore";
import { computeLineDiff, type LineDiffResult } from "../utils/lineDiff";
import {
  readLocalFile,
  rescanLocalFile,
  writeLocalFile,
  type FsWriteMode,
} from "../utils/localFsClient";
import { CodeMirrorEditor } from "./CodeMirrorEditor";

const SUPPORTED_LANGS = new Set(["lua", "gdscript", "typescript", "javascript", "json", "python"]);

let highlighterPromise: Promise<HighlighterCore> | null = null;

function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      themes: [themeDarkPlus, themeLightPlus],
      langs: [langLua, langGdscript, langTypescript, langJavascript, langJson, langPython],
      engine: createJavaScriptRegexEngine(),
    });
  }
  return highlighterPromise;
}

function normalizeLang(lang?: string): string {
  if (!lang) return "lua";
  const lower = lang.toLowerCase();
  if (lower === "ts" || lower === "tsx") return "typescript";
  if (lower === "js" || lower === "jsx") return "javascript";
  if (lower === "gd") return "gdscript";
  if (lower === "py") return "python";
  return SUPPORTED_LANGS.has(lower) ? lower : "text";
}

function inferLangFromFile(fileName: string, fallback: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".lua")) return "lua";
  if (lower.endsWith(".gd")) return "gdscript";
  if (lower.endsWith(".ts") || lower.endsWith(".tsx")) return "typescript";
  if (lower.endsWith(".js") || lower.endsWith(".jsx")) return "javascript";
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".json")) return "json";
  return fallback;
}

interface HighlightedTokenLine {
  lineNumber: number;
  html: string;
  isHighlighted: boolean;
}

interface CodeViewerProps {
  source?: BlueprintNodeSource;
  fileEntry?: BlueprintFile;
  isWide?: boolean;
  onToggleWide?: () => void;
  editMode?: boolean;
  graphId?: string;
  nodeId?: string;
  doc?: NormalizedBlueprintDocument;
}

interface PendingDiskConfirm {
  fullPath: string;
  mode: FsWriteMode;
  exists: boolean;
  oldLineCount: number;
  newLineCount: number;
  affectedDownstream: number;
  externalConflict: boolean;
  diff: LineDiffResult;
}

export function CodeViewer({
  source,
  fileEntry,
  isWide,
  onToggleWide,
  editMode = false,
  graphId,
  nodeId,
  doc,
}: CodeViewerProps) {
  const theme = useBlueprintStore((s) => s.theme);
  const fsBridgeAvailable = useBlueprintStore((s) => s.fsBridgeAvailable);
  const setSourceRoot = useBlueprintStore((s) => s.setSourceRoot);
  const updateNodeCodeInMemory = useBlueprintStore((s) => s.updateNodeCodeInMemory);
  const applyDiskWriteResult = useBlueprintStore((s) => s.applyDiskWriteResult);
  const reloadFileContentInMemory = useBlueprintStore((s) => s.reloadFileContentInMemory);
  const syncRescannedFile = useBlueprintStore((s) => s.syncRescannedFile);

  const [showFullFile, setShowFullFile] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lines, setLines] = useState<HighlightedTokenLine[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Edit mode local state
  const [editorSubMode, setEditorSubMode] = useState<"edit" | "preview">("edit");
  const [targetFile, setTargetFile] = useState("");
  const [targetLang, setTargetLang] = useState("lua");
  const [draftCode, setDraftCode] = useState("");
  const [sourceRootInput, setSourceRootInput] = useState(() => doc?.meta.sourceRoot ?? "");
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingDiskConfirm | null>(null);
  const [busyDisk, setBusyDisk] = useState(false);
  const [justWritten, setJustWritten] = useState(false);
  const lastDraftKeyRef = useRef<string>("");
  const memoryAddedRef = useRef(false);

  const hasFullContent = typeof fileEntry?.content === "string" && fileEntry.content.length > 0;
  const lineRange = source?.lineRange;
  const language = normalizeLang(fileEntry?.language);

  useEffect(() => {
    setShowFullFile(false);
  }, [source?.file, lineRange?.[0], lineRange?.[1]]);

  const rawNodeCode = useMemo(() => {
    if (hasFullContent && fileEntry?.content && lineRange) {
      const allLines = fileEntry.content.split(/\r\n|\r|\n/);
      return allLines.slice(lineRange[0] - 1, lineRange[1]).join("\n");
    }
    if (source?.snippet) return source.snippet;
    return "";
  }, [hasFullContent, fileEntry?.content, lineRange, source?.snippet]);

  useEffect(() => {
    const key = `${nodeId ?? ""}::${source?.file ?? ""}::${lineRange?.[0] ?? ""}:${lineRange?.[1] ?? ""}`;
    if (lastDraftKeyRef.current === key) return;
    const isSameNode = lastDraftKeyRef.current.startsWith(`${nodeId ?? ""}::`);
    lastDraftKeyRef.current = key;

    // When switching to a different node, refresh all fields; if the same node just saved
    // to blueprint memory, keep user's draftCode and sourceRootInput intact.
    if (!isSameNode) {
      setDraftCode(rawNodeCode);
      setTargetFile(source?.file ?? "");
      setTargetLang(
        fileEntry?.language
          ? normalizeLang(fileEntry.language)
          : inferLangFromFile(
              source?.file ?? "",
              doc?.meta.preset === "godot"
                ? "gdscript"
                : doc?.meta.preset === "web"
                  ? "typescript"
                  : "lua"
            )
      );
      setSourceRootInput(doc?.meta.sourceRoot ?? "");
      setPendingConfirm(null);
      setStatusMsg(null);
      setJustWritten(false);
      memoryAddedRef.current = false;
    }
  }, [nodeId, source?.file, lineRange?.[0], lineRange?.[1], doc?.meta.sourceRoot, doc?.meta.preset, fileEntry?.language, rawNodeCode]);

  useEffect(() => {
    if (doc?.meta.sourceRoot) {
      setSourceRootInput((prev) => prev || doc.meta.sourceRoot || "");
    }
  }, [doc?.meta.sourceRoot]);

  const { codeText, startLine, highlightStart, highlightEnd, modeLabel } = useMemo(() => {
    if (hasFullContent && fileEntry?.content) {
      const allLines = fileEntry.content.split(/\r\n|\r|\n/);
      if (showFullFile || !lineRange) {
        return {
          codeText: allLines.join("\n"),
          startLine: 1,
          highlightStart: lineRange?.[0] ?? -1,
          highlightEnd: lineRange?.[1] ?? -1,
          modeLabel: `全文 · ${allLines.length} 行`,
        };
      }
      const pad = 2;
      const s = Math.max(1, lineRange[0] - pad);
      const e = Math.min(allLines.length, lineRange[1] + pad);
      return {
        codeText: allLines.slice(s - 1, e).join("\n"),
        startLine: s,
        highlightStart: lineRange[0],
        highlightEnd: lineRange[1],
        modeLabel: `片段 L${lineRange[0]}–${lineRange[1]}`,
      };
    }

    if (source?.snippet) {
      return {
        codeText: source.snippet,
        startLine: lineRange?.[0] ?? 1,
        highlightStart: lineRange?.[0] ?? -1,
        highlightEnd: lineRange?.[1] ?? -1,
        modeLabel: fileEntry?.truncated ? "大文件 snippet 片段" : "内嵌片段",
      };
    }

    return {
      codeText: "",
      startLine: 1,
      highlightStart: -1,
      highlightEnd: -1,
      modeLabel: "无源码",
    };
  }, [hasFullContent, fileEntry, showFullFile, lineRange, source?.snippet]);

  useEffect(() => {
    if (!codeText) {
      setLines([]);
      return;
    }

    let cancelled = false;
    const rawLines = codeText.split(/\r\n|\r|\n/);

    getHighlighter()
      .then((hl) => {
        if (cancelled) return;
        const langArg = SUPPORTED_LANGS.has(language) ? language : "text";
        const { tokens } = hl.codeToTokens(codeText, {
          lang: langArg as Parameters<HighlighterCore["codeToTokens"]>[1]["lang"],
          theme: theme === "light" ? "light-plus" : "dark-plus",
        });

        const rendered: HighlightedTokenLine[] = tokens.map((lineTokens, idx) => {
          const ln = startLine + idx;
          const html = lineTokens
            .map((t) => {
              const escaped = t.content
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;");
              const colorStyle = t.color ? `color:${t.color};` : "";
              const fontStyle =
                t.fontStyle && (t.fontStyle & 1) ? "font-style:italic;" : "";
              const weight =
                t.fontStyle && (t.fontStyle & 2) ? "font-weight:700;" : "";
              const st = colorStyle + fontStyle + weight;
              return st ? `<span style="${st}">${escaped}</span>` : escaped;
            })
            .join("");

          return {
            lineNumber: ln,
            html: html || " ",
            isHighlighted: ln >= highlightStart && ln <= highlightEnd,
          };
        });
        setLines(rendered);
      })
      .catch(() => {
        if (cancelled) return;
        setLines(
          rawLines.map((content, idx) => {
            const ln = startLine + idx;
            const escaped = content
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;");
            return {
              lineNumber: ln,
              html: escaped || " ",
              isHighlighted: ln >= highlightStart && ln <= highlightEnd,
            };
          })
        );
      });

    return () => {
      cancelled = true;
    };
  }, [codeText, language, theme, startLine, highlightStart, highlightEnd]);

  // Auto scroll to first highlighted line when toggling full file view
  useEffect(() => {
    if (!showFullFile || !scrollRef.current) return;
    const row = scrollRef.current.querySelector(".code-row.is-highlight");
    if (row instanceof HTMLElement) {
      row.scrollIntoView({ block: "center" });
    }
  }, [showFullFile, lines.length]);

  const handleCopy = async () => {
    const textToCopy = editMode && editorSubMode === "edit" ? draftCode : codeText;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // ignore clipboard errors
    }
  };

  const countAffectedDownstream = (fileKey: string, endLine: number): number => {
    if (!doc) return 0;
    let count = 0;
    for (const g of Object.values(doc.graphs)) {
      for (const n of g.nodes) {
        if (g.id === graphId && n.id === nodeId) continue;
        if (n.source?.file === fileKey && n.source.lineRange && n.source.lineRange[0] > endLine) {
          count += 1;
        }
      }
    }
    return count;
  };

  const resolvedWriteMode: FsWriteMode =
    targetFile.trim() && source?.file === targetFile.trim() && lineRange && !memoryAddedRef.current
      ? "replace-range"
      : "append-function";

  const handleSaveToBlueprint = () => {
    if (!graphId || !nodeId) return;
    const fileKey = targetFile.trim();
    const wasNewInFile = !source?.file || source.file !== fileKey || !lineRange;
    const res = updateNodeCodeInMemory(graphId, nodeId, {
      file: fileKey || undefined,
      language: targetLang,
      code: draftCode,
      mode: fileKey ? resolvedWriteMode : "snippet",
    });
    if (wasNewInFile && fileKey) {
      memoryAddedRef.current = true;
    }
    const rangeTxt = res.newLineRange ? `L${res.newLineRange[0]}–${res.newLineRange[1]}` : "snippet";
    setStatusMsg({
      kind: "ok",
      text: `已保存到蓝图内存（${rangeTxt}${res.lineDelta ? `，顺移偏移 ${res.lineDelta > 0 ? "+" : ""}${res.lineDelta}` : ""}）`,
    });
  };

  const handlePrepareDiskWrite = async () => {
    setStatusMsg(null);
    const root = sourceRootInput.trim();
    const rel = targetFile.trim();
    if (!fsBridgeAvailable) {
      setStatusMsg({ kind: "err", text: "当前为离线/静态模式，需在 `npm run dev` 下写回本地文件。" });
      return;
    }
    if (!root) {
      setStatusMsg({ kind: "err", text: "请先填写源码根目录（sourceRoot）。" });
      return;
    }
    if (!rel) {
      setStatusMsg({ kind: "err", text: "请先填写目标相对文件路径（例如 scripts/custom.lua）。" });
      return;
    }

    setBusyDisk(true);
    try {
      const readRes = await readLocalFile(root, rel);
      const effectiveMode: FsWriteMode =
        readRes.exists && resolvedWriteMode === "replace-range"
          ? "replace-range"
          : "append-function";
      const newLineCount = draftCode.replace(/\r\n|\r/g, "\n").split("\n").length;
      const oldLineCount =
        effectiveMode === "replace-range" && lineRange ? lineRange[1] - lineRange[0] + 1 : 0;
      const affectedDownstream =
        effectiveMode === "replace-range" && lineRange && newLineCount !== oldLineCount
          ? countAffectedDownstream(rel, lineRange[1])
          : 0;

      const diskLines =
        readRes.exists && readRes.content.length > 0
          ? readRes.content.replace(/\r\n|\r/g, "\n").split("\n")
          : [];
      const oldSlice =
        effectiveMode === "replace-range" && lineRange
          ? diskLines.slice(lineRange[0] - 1, lineRange[1]).join("\n")
          : "";

      const memLines =
        typeof fileEntry?.content === "string" && fileEntry.content.length > 0
          ? fileEntry.content.replace(/\r\n|\r/g, "\n").split("\n")
          : null;
      const memSlice =
        effectiveMode === "replace-range" && lineRange && memLines
          ? memLines.slice(lineRange[0] - 1, lineRange[1]).join("\n")
          : null;
      const externalConflict =
        effectiveMode === "replace-range" &&
        readRes.exists &&
        memSlice !== null &&
        memSlice !== oldSlice;

      const baseStartLine =
        effectiveMode === "replace-range" && lineRange
          ? lineRange[0]
          : diskLines.length + 1;
      const diff = computeLineDiff(oldSlice, draftCode, baseStartLine, 2);

      setPendingConfirm({
        fullPath: readRes.fullPath,
        mode: effectiveMode,
        exists: readRes.exists,
        oldLineCount,
        newLineCount,
        affectedDownstream,
        externalConflict,
        diff,
      });
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyDisk(false);
    }
  };

  const handleConfirmDiskWrite = async () => {
    if (!pendingConfirm || !graphId || !nodeId) return;
    const root = sourceRootInput.trim();
    const rel = targetFile.trim();

    setBusyDisk(true);
    try {
      const res = await writeLocalFile({
        rootDir: root,
        file: rel,
        mode: pendingConfirm.mode,
        lineRange: pendingConfirm.mode === "replace-range" ? lineRange : undefined,
        code: draftCode,
        createIfMissing: true,
      });

      if (doc?.meta.sourceRoot !== root) {
        setSourceRoot(root);
      }

      applyDiskWriteResult(graphId, nodeId, {
        file: rel,
        language: targetLang,
        newContent: res.newContent,
        newLineRange: res.newLineRange,
        oldEndLine: pendingConfirm.mode === "replace-range" ? lineRange?.[1] : undefined,
        lineDelta: res.lineDelta,
      });

      memoryAddedRef.current = false;
      setPendingConfirm(null);
      setJustWritten(true);
      setStatusMsg({
        kind: "ok",
        text: `已写回磁盘：${rel}（L${res.newLineRange[0]}–${res.newLineRange[1]}${res.lineDelta ? `，行号偏移 ${res.lineDelta > 0 ? "+" : ""}${res.lineDelta}` : ""}）`,
      });
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyDisk(false);
    }
  };

  const handleReloadFromDisk = async () => {
    setStatusMsg(null);
    const root = sourceRootInput.trim();
    const rel = targetFile.trim();
    if (!fsBridgeAvailable) {
      setStatusMsg({ kind: "err", text: "当前为离线/静态模式，需在 `npm run dev` 下从磁盘拉取。" });
      return;
    }
    if (!root || !rel) {
      setStatusMsg({ kind: "err", text: "请先填写源码根目录（sourceRoot）和目标相对文件。" });
      return;
    }

    setBusyDisk(true);
    try {
      const readRes = await readLocalFile(root, rel);
      if (!readRes.exists) {
        setStatusMsg({ kind: "err", text: `磁盘上未找到文件：${readRes.fullPath}` });
        return;
      }
      if (doc?.meta.sourceRoot !== root) {
        setSourceRoot(root);
      }
      reloadFileContentInMemory(rel, targetLang, readRes.content);
      const diskLines = readRes.content.replace(/\r\n|\r/g, "\n").split("\n");
      if (lineRange && source?.file === rel && lineRange[1] <= diskLines.length) {
        setDraftCode(diskLines.slice(lineRange[0] - 1, lineRange[1]).join("\n"));
      } else {
        setDraftCode(readRes.content.replace(/\r\n|\r/g, "\n"));
      }
      setPendingConfirm(null);
      setStatusMsg({
        kind: "ok",
        text: `已从磁盘拉取最新源码：${rel}（共 ${readRes.lineCount} 行）`,
      });
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyDisk(false);
    }
  };

  const handleRescanFile = async () => {
    if (!graphId) return;
    setStatusMsg(null);
    const root = sourceRootInput.trim();
    const rel = targetFile.trim();
    if (!fsBridgeAvailable) {
      setStatusMsg({ kind: "err", text: "当前为离线/静态模式，需在 `npm run dev` 下重扫本地文件。" });
      return;
    }
    if (!root || !rel) {
      setStatusMsg({ kind: "err", text: "请先填写源码根目录（sourceRoot）和目标相对文件。" });
      return;
    }

    setBusyDisk(true);
    try {
      const res = await rescanLocalFile(root, rel, targetLang);
      if (doc?.meta.sourceRoot !== root) {
        setSourceRoot(root);
      }
      if (res.warning && res.functions.length === 0) {
        reloadFileContentInMemory(rel, res.language, res.content);
        setJustWritten(false);
        setStatusMsg({ kind: "err", text: res.warning });
        return;
      }
      const stats = syncRescannedFile(graphId, {
        file: rel,
        language: res.language,
        content: res.content,
        functions: res.functions,
      });
      setJustWritten(false);
      const staleHint =
        stats.staleNodes.length > 0
          ? `；检测到 ${stats.staleNodes.length} 个未匹配旧节点（未自动删除）：${stats.staleNodes.join(", ")}`
          : "";
      setStatusMsg({
        kind: "ok",
        text: `重扫完成：校准 ${stats.updatedNodes} 节点 / 新增 ${stats.addedNodes} 函数 / 调用边 +${stats.addedEdges} -${stats.removedEdges}${staleHint}`,
      });
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyDisk(false);
    }
  };

  if (!source && !editMode) {
    return (
      <div className="insp-plain" style={{ color: "var(--mute)" }}>
        该节点为概念/宿主节点，未绑定源码文件或行号。
      </div>
    );
  }

  const fileKeys = Object.keys(doc?.files ?? {});
  const draftLineCount = draftCode.length === 0 ? 0 : draftCode.replace(/\r\n|\r/g, "\n").split("\n").length;

  return (
    <div className="code-pane">
      <div className="code-toolbar">
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span className="solid-tag">{source?.file ?? "SNIPPET"}</span>
          <span className="outline-tag">{(editMode ? targetLang : language).toUpperCase()}</span>
          {!(editMode && editorSubMode === "edit") && (
            <span className="outline-tag">{modeLabel}</span>
          )}
          {editMode && (
            <div className="seg-group subbar-seg">
              <button
                type="button"
                className={`seg-btn${editorSubMode === "edit" ? " active" : ""}`}
                onClick={() => setEditorSubMode("edit")}
              >
                编辑
              </button>
              <button
                type="button"
                className={`seg-btn${editorSubMode === "preview" ? " active" : ""}`}
                onClick={() => setEditorSubMode("preview")}
              >
                高亮预览
              </button>
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {onToggleWide && (
            <button
              type="button"
              className={`btn-ind${isWide ? " is-active" : ""}`}
              style={{ height: 26, padding: "0 8px", fontSize: 11 }}
              onClick={onToggleWide}
              title="切换宽屏阅读模式（也可直接拖动抽屉左边缘）"
            >
              {isWide ? "还原宽度" : "宽屏"}
            </button>
          )}
          {!(editMode && editorSubMode === "edit") && hasFullContent && lineRange && (
            <button
              type="button"
              className={`btn-ind${showFullFile ? " is-active" : ""}`}
              style={{ height: 26, padding: "0 8px", fontSize: 11 }}
              onClick={() => setShowFullFile((v) => !v)}
            >
              {showFullFile ? "仅看片段" : "展开全文"}
            </button>
          )}
          <button
            type="button"
            className="btn-ind"
            style={{ height: 26, padding: "0 8px", fontSize: 11 }}
            onClick={handleCopy}
          >
            <IconCopy />
            <span>{copied ? "已复制" : "复制"}</span>
          </button>
        </div>
      </div>

      {editMode && editorSubMode === "edit" ? (
        <div className="code-editor-wrap">
          <div className="code-editor-meta">
            <label className="insp-field" style={{ flex: 1, minWidth: 160 }}>
              <span className="insp-field-label">目标相对文件</span>
              <input
                type="text"
                list="bp-file-keys"
                className="insp-input"
                placeholder="例如：scripts/custom.lua"
                value={targetFile}
                onChange={(e) => {
                  const val = e.target.value;
                  setTargetFile(val);
                  setTargetLang(inferLangFromFile(val, targetLang));
                  setPendingConfirm(null);
                }}
              />
              <datalist id="bp-file-keys">
                {fileKeys.map((fk) => (
                  <option key={fk} value={fk} />
                ))}
              </datalist>
            </label>
            <label className="insp-field" style={{ width: 116 }}>
              <span className="insp-field-label">语言</span>
              <select
                className="insp-select"
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
              >
                <option value="lua">lua</option>
                <option value="gdscript">gdscript</option>
                <option value="typescript">typescript</option>
                <option value="javascript">javascript</option>
                <option value="python">python</option>
                <option value="json">json</option>
              </select>
            </label>
            <div className="code-mode-badge">
              <span className="outline-tag">
                {targetFile.trim()
                  ? resolvedWriteMode === "replace-range" && lineRange
                    ? `替换 L${lineRange[0]}–${lineRange[1]}`
                    : "追加到文件末尾"
                  : "仅存节点片段"}
              </span>
              <span className="outline-tag">{draftLineCount} 行</span>
            </div>
          </div>

          <CodeMirrorEditor
            value={draftCode}
            language={targetLang}
            startLineNumber={
              resolvedWriteMode === "replace-range" && lineRange ? lineRange[0] : 1
            }
            onChange={(next) => {
              setDraftCode(next);
              setPendingConfirm(null);
            }}
            onSave={handleSaveToBlueprint}
          />

          <div className="disk-write-panel">
            <div className="disk-root-row">
              <label className="insp-field" style={{ flex: 1 }}>
                <span className="insp-field-label">
                  源码根目录 (sourceRoot) ·{" "}
                  <span className={fsBridgeAvailable ? "fs-online" : "fs-offline"}>
                    {fsBridgeAvailable ? "FS: ONLINE 本地写入已就绪" : "FS: OFFLINE 仅内存保存"}
                  </span>
                </span>
                <input
                  type="text"
                  className="insp-input"
                  placeholder="例如：D:\projects\my-project"
                  value={sourceRootInput}
                  onChange={(e) => {
                    setSourceRootInput(e.target.value);
                    setPendingConfirm(null);
                  }}
                />
              </label>
            </div>

            <div className="disk-actions-row">
              <button
                type="button"
                className="btn-ind"
                onClick={handleSaveToBlueprint}
                title="快捷键 Ctrl+S"
              >
                保存到蓝图
              </button>
              <button
                type="button"
                className="btn-ind"
                disabled={busyDisk || !fsBridgeAvailable}
                onClick={() => void handleReloadFromDisk()}
                title="从本地磁盘重读最新源码，覆盖内存与草稿"
              >
                从磁盘拉取
              </button>
              <button
                type="button"
                className="btn-ind is-accent"
                disabled={busyDisk || !fsBridgeAvailable}
                onClick={() => void handlePrepareDiskWrite()}
                title="先展示红绿逐行 Diff 与行号影响，二次确认后写回本地磁盘"
              >
                {busyDisk ? "处理中..." : "写回本地文件"}
              </button>
              <button
                type="button"
                className={`btn-ind${justWritten ? " is-accent" : ""}`}
                disabled={busyDisk || !fsBridgeAvailable}
                onClick={() => void handleRescanFile()}
                title="重扫当前文件并同步节点行号与同文件 call 调用边"
              >
                {justWritten ? "一键重扫同步调用边" : "重扫调用边"}
              </button>
            </div>

            {pendingConfirm && (
              <div className="disk-confirm-bar">
                <div className="disk-confirm-head">
                  <div className="disk-confirm-text">
                    <b>确认写入磁盘？</b>
                    <span className="disk-path">{pendingConfirm.fullPath}</span>
                    <span>
                      方式：
                      {pendingConfirm.mode === "replace-range"
                        ? `替换 ${pendingConfirm.oldLineCount} 行 → ${pendingConfirm.newLineCount} 行`
                        : pendingConfirm.exists
                          ? `追加新函数（+${pendingConfirm.newLineCount} 行）`
                          : `新建文件（${pendingConfirm.newLineCount} 行）`}
                      {pendingConfirm.affectedDownstream > 0
                        ? `，将自动顺移 ${pendingConfirm.affectedDownstream} 个下游节点行号`
                        : ""}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn-ind"
                      style={{ height: 26, padding: "0 9px", fontSize: 11 }}
                      onClick={() => setPendingConfirm(null)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn-ind is-accent"
                      style={{ height: 26, padding: "0 10px", fontSize: 11 }}
                      disabled={busyDisk}
                      onClick={() => void handleConfirmDiskWrite()}
                    >
                      确认写入磁盘
                    </button>
                  </div>
                </div>

                {pendingConfirm.externalConflict && (
                  <div className="diff-conflict-warn">
                    检测到磁盘文件内容与蓝图内存不一致（可能已被外部 IDE 修改）。请仔细核对下方 Diff，或先点击「从磁盘拉取」。
                  </div>
                )}

                <div className="diff-preview-box">
                  <div className="diff-header">
                    <span>逐行变更预览 (Diff)</span>
                    <span style={{ display: "inline-flex", gap: 8 }}>
                      <span className="diff-stat-add">+{pendingConfirm.diff.added}</span>
                      <span className="diff-stat-del">-{pendingConfirm.diff.removed}</span>
                    </span>
                  </div>
                  {pendingConfirm.diff.lines.length > 0 ? (
                    <div className="diff-scroll">
                      {pendingConfirm.diff.lines.map((dl, idx) => (
                        <div key={idx} className={`diff-line is-${dl.type}`}>
                          {dl.type === "hunk" ? (
                            <span className="diff-hunk-text">{dl.text}</span>
                          ) : (
                            <>
                              <span className="diff-ln">{dl.oldLine ?? ""}</span>
                              <span className="diff-ln">{dl.newLine ?? ""}</span>
                              <span className="diff-sign">
                                {dl.type === "add" ? "+" : dl.type === "del" ? "-" : " "}
                              </span>
                              <span className="diff-text">{dl.text || " "}</span>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="diff-empty">内容无变化</div>
                  )}
                </div>
              </div>
            )}

            {statusMsg && (
              <div className={`disk-status-msg is-${statusMsg.kind}`}>
                {statusMsg.text}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {fileEntry?.truncated && (
            <div className="code-notice">
              大文件保护：<code className="rt-chip is-file">{source?.file}</code> 超过 60KB 未整文件内嵌，当前仅展示节点关联的真实代码片段。
            </div>
          )}

          <div className="code-scroll" ref={scrollRef}>
            {codeText ? (
              <table className="code-table">
                <tbody>
                  {lines.map((line) => (
                    <tr
                      key={line.lineNumber}
                      className={`code-row${line.isHighlighted ? " is-highlight" : ""}`}
                    >
                      <td className="code-ln">{line.lineNumber}</td>
                      <td
                        className="code-line"
                        dangerouslySetInnerHTML={{ __html: line.html }}
                      />
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div style={{ padding: 14, color: "var(--mute)" }}>暂无可展示的代码内容</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
