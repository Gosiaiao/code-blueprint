import { useRef, useState } from "react";
import { IconFolder } from "./Icons";
import { useBlueprintStore } from "../store/useBlueprintStore";
import { exportBlueprintJson, exportStandaloneHtml } from "../utils/exportHtml";

interface TopBarProps {
  onLoadSample: () => void;
  onImportJsonFile: (file: File) => void;
}

export function TopBar({ onLoadSample, onImportJsonFile }: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);

  const document = useBlueprintStore((s) => s.document);
  const graphStack = useBlueprintStore((s) => s.graphStack);
  const activeViewId = useBlueprintStore((s) => s.activeViewId);
  const setActiveView = useBlueprintStore((s) => s.setActiveView);
  const savedPositions = useBlueprintStore((s) => s.savedPositions);
  const theme = useBlueprintStore((s) => s.theme);
  const toggleTheme = useBlueprintStore((s) => s.toggleTheme);
  const mode = useBlueprintStore((s) => s.mode);
  const toggleMode = useBlueprintStore((s) => s.toggleMode);

  const currentGraphId = graphStack[graphStack.length - 1];
  const currentGraph = document && currentGraphId ? document.graphs[currentGraphId] : null;
  const views = currentGraph?.views ?? [];

  const handleExportHtml = async () => {
    if (!document || exporting) return;
    setExporting(true);
    try {
      await exportStandaloneHtml(document, {
        positions: savedPositions,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      useBlueprintStore.setState({ loadError: `导出单文件 HTML 失败：${msg}` });
    } finally {
      setExporting(false);
    }
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <span className="brand-box" aria-hidden="true">
            <span className="brand-box-pip" />
          </span>
          <div className="brand-stack">
            <span className="brand-title">{document?.meta.title ?? "code-blueprint"}</span>
            <span className="brand-code">
              {document ? `${document.meta.preset} // v${document.schemaVersion}` : "ARCHITECTURE OS"}
            </span>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="预设视角">
          <button
            type="button"
            className={`nav-tab${activeViewId === null ? " active" : ""}`}
            onClick={() => setActiveView(null)}
          >
            <span className="nav-idx">00</span>
            <span>全部视图</span>
          </button>
          {views.map((view, idx) => (
            <button
              key={view.id}
              type="button"
              className={`nav-tab${activeViewId === view.id ? " active" : ""}`}
              onClick={() => setActiveView(view.id)}
            >
              <span className="nav-idx">{String(idx + 1).padStart(2, "0")}</span>
              <span>{view.name}</span>
            </button>
          ))}
        </nav>
      </div>

      <div className="topbar-right">
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.blueprint.json,application/json"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportJsonFile(f);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className="btn-ind"
          onClick={() => fileInputRef.current?.click()}
          title="打开本地 Blueprint JSON 文件（也支持直接拖入窗口）"
        >
          <IconFolder />
          <span>打开</span>
        </button>
        <button
          type="button"
          className="btn-ind"
          disabled={!document}
          onClick={() => document && exportBlueprintJson(document, savedPositions)}
          title="导出含当前自定义坐标的 JSON 文件"
        >
          <span>导出 JSON</span>
        </button>
        <button
          type="button"
          className="btn-ind is-accent"
          disabled={!document || exporting}
          onClick={() => void handleExportHtml()}
          title="导出包含当前排版的离线单文件 HTML"
        >
          <span>{exporting ? "导出中..." : "导出 HTML"}</span>
        </button>
        <button
          type="button"
          className="btn-ind"
          onClick={onLoadSample}
          title="重置并加载内置 Noita gun.lua 样例"
        >
          <span>样例</span>
        </button>
        <button
          type="button"
          className={`btn-ind btn-mode${mode === "edit" ? " is-accent" : ""}`}
          onClick={toggleMode}
          title="切换阅读视图（VIEW）与可视化编辑模式（EDIT：新建函数、加引脚、改连线、写源码）"
        >
          <span>{mode === "edit" ? "EDIT" : "VIEW"}</span>
        </button>
        <button
          type="button"
          className="btn-ind btn-theme"
          onClick={toggleTheme}
          title="切换暗色 LOCKDOWN / 亮色 DAY 主题"
        >
          <span className="btn-theme-pip" aria-hidden="true" />
          <span>{theme === "dark" ? "LOCKDOWN" : "DAY"}</span>
        </button>
      </div>
    </header>
  );
}
