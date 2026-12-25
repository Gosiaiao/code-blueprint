import { useCallback, useEffect, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import noitaSample from "../../../examples/noita-gun.blueprint.json";
import { BlueprintCanvas } from "./canvas/BlueprintCanvas";
import { DropOverlay } from "./components/DropOverlay";
import { SubBar } from "./components/SubBar";
import { TopBar } from "./components/TopBar";
import { InspectorDrawer } from "./inspector/InspectorDrawer";
import { useBlueprintStore } from "./store/useBlueprintStore";
import { readEmbeddedJson, type EmbeddedLayoutState } from "./utils/exportHtml";
import { checkLocalFsStatus } from "./utils/localFsClient";
import { WalkthroughBar } from "./walkthrough/WalkthroughBar";

export function App() {
  const loadRawDocument = useBlueprintStore((s) => s.loadRawDocument);
  const setFsBridgeAvailable = useBlueprintStore((s) => s.setFsBridgeAvailable);
  const loadError = useBlueprintStore((s) => s.loadError);
  const clearError = useBlueprintStore((s) => s.clearError);
  const [draggingFile, setDraggingFile] = useState(false);

  // Detect optional Vite dev local filesystem write bridge
  useEffect(() => {
    void checkLocalFsStatus().then((st) => {
      setFsBridgeAvailable(st.available);
    });
  }, [setFsBridgeAvailable]);

  const loadSample = useCallback(() => {
    loadRawDocument(noitaSample, "noita-gun.blueprint.json");
  }, [loadRawDocument]);

  // On startup, prefer embedded offline JSON from <script id="blueprint-data">
  useEffect(() => {
    const embeddedDoc = readEmbeddedJson<unknown>("blueprint-data");
    const embeddedLayout = readEmbeddedJson<EmbeddedLayoutState>("blueprint-layout");
    if (embeddedDoc) {
      const ok = loadRawDocument(embeddedDoc, "embedded", embeddedLayout);
      if (ok) return;
    }
    loadSample();
  }, [loadRawDocument, loadSample]);

  const handleImportJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as unknown;
        loadRawDocument(parsed, file.name);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        useBlueprintStore.setState({
          loadError: `[${file.name}] JSON 解析失败：${msg}`,
        });
      }
    },
    [loadRawDocument]
  );

  // Global drag-and-drop loader for .blueprint.json
  useEffect(() => {
    let depth = 0;
    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      depth += 1;
      setDraggingFile(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDraggingFile(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDraggingFile(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) {
        void handleImportJsonFile(file);
      }
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [handleImportJsonFile]);

  return (
    <div className="app-shell">
      <TopBar onLoadSample={loadSample} onImportJsonFile={handleImportJsonFile} />
      {loadError && (
        <div className="error-banner" role="alert">
          <span>{loadError}</span>
          <button
            type="button"
            className="btn-ind"
            style={{ height: 24, padding: "0 8px", fontSize: 11 }}
            onClick={clearError}
          >
            关闭
          </button>
        </div>
      )}
      <SubBar />
      <main className="workspace">
        <ReactFlowProvider>
          <BlueprintCanvas />
        </ReactFlowProvider>
        <InspectorDrawer />
      </main>
      <WalkthroughBar />
      {draggingFile && <DropOverlay />}
    </div>
  );
}
