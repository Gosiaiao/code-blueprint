import { useEffect, useMemo, useRef, useState } from "react";
import type {
  BlueprintFile,
  BlueprintNodeSource,
  NormalizedBlueprintDocument,
} from "@code-blueprint/schema";
import { IconCopy } from "../components/Icons";
import { CodeEditWorkbench } from "./CodeEditWorkbench";
import { CodeReadView, computeCodeViewSlice } from "./CodeReadView";
import { normalizeLang } from "./codeLang";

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
  const [showFullFile, setShowFullFile] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editorSubMode, setEditorSubMode] = useState<"edit" | "preview">("edit");
  const [editLang, setEditLang] = useState(() => normalizeLang(fileEntry?.language));
  const draftCodeRef = useRef("");

  const hasFullContent = typeof fileEntry?.content === "string" && fileEntry.content.length > 0;
  const lineRange = source?.lineRange;
  const language = normalizeLang(fileEntry?.language);

  useEffect(() => {
    setShowFullFile(false);
  }, [source?.file, lineRange?.[0], lineRange?.[1]]);

  const slice = useMemo(
    () => computeCodeViewSlice(source, fileEntry, showFullFile),
    [source, fileEntry, showFullFile]
  );

  const isEditing = editMode && editorSubMode === "edit";

  const handleCopy = async () => {
    const textToCopy = isEditing ? draftCodeRef.current : slice.codeText;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!source && !editMode) {
    return (
      <div className="insp-plain" style={{ color: "var(--mute)" }}>
        该节点为概念/宿主节点，未绑定源码文件或行号。
      </div>
    );
  }

  return (
    <div className="code-pane">
      <div className="code-toolbar">
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span className="solid-tag">{source?.file ?? "SNIPPET"}</span>
          <span className="outline-tag">{(editMode ? editLang : language).toUpperCase()}</span>
          {!isEditing && <span className="outline-tag">{slice.modeLabel}</span>}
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
          {!isEditing && hasFullContent && lineRange && (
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

      {isEditing ? (
        <CodeEditWorkbench
          source={source}
          fileEntry={fileEntry}
          graphId={graphId}
          nodeId={nodeId}
          doc={doc}
          onDraftChange={(code) => {
            draftCodeRef.current = code;
          }}
          onLangChange={setEditLang}
        />
      ) : (
        <CodeReadView
          source={source}
          fileEntry={fileEntry}
          slice={slice}
          language={language}
          showFullFile={showFullFile}
        />
      )}
    </div>
  );
}
