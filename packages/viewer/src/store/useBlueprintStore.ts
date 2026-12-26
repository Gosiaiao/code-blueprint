import {
  validateDocument,
  type NormalizedBlueprintDocument,
  type ValidationIssue,
} from "@code-blueprint/schema";
import { create } from "zustand";
import type { EmbeddedLayoutState } from "../utils/exportHtml";
import { createGraphEditSlice, type GraphEditSlice } from "./slices/graphEditSlice";
import { createNavigationSlice, type NavigationSlice } from "./slices/navigationSlice";
import { createSourceSyncSlice, type SourceSyncSlice } from "./slices/sourceSyncSlice";
import { createUiSlice, type UiSlice } from "./slices/uiSlice";
import {
  MAX_HISTORY,
  cloneDocStructural,
  loadSavedPositions,
  type EdgeLabelMode,
  type InspectorTab,
  type LayoutPositionsMap,
  type MutateDocFn,
  type ThemeMode,
  type TraceDepth,
  type ZLevel,
} from "./storeHelpers";

export type {
  ThemeMode,
  InspectorTab,
  ZLevel,
  EdgeLabelMode,
  TraceDepth,
  LayoutPositionsMap,
};

export interface CoreDocumentSlice {
  document: NormalizedBlueprintDocument | null;
  loadError: string | null;
  warnings: ValidationIssue[];
  history: NormalizedBlueprintDocument[];
  future: NormalizedBlueprintDocument[];

  loadRawDocument: (
    raw: unknown,
    sourceLabel?: string,
    embeddedLayout?: EmbeddedLayoutState | null
  ) => boolean;
  clearError: () => void;
  undo: () => void;
  redo: () => void;
}

export type BlueprintState = CoreDocumentSlice &
  UiSlice &
  NavigationSlice &
  GraphEditSlice &
  SourceSyncSlice;

export const useBlueprintStore = create<BlueprintState>((set, get, store) => {
  const mutateDocument: MutateDocFn = (updater, opts) => {
    const curr = get().document;
    if (!curr) return false;
    // Clone only branches that `updater` intends to mutate so `curr` remains immutable
    // and untouched `doc.files` strings stay shared across undo history snapshots.
    const nextDoc = cloneDocStructural(curr, opts);
    updater(nextDoc);
    const nextHistory = [...get().history, curr].slice(-MAX_HISTORY);
    set({
      document: nextDoc,
      history: nextHistory,
      future: [],
    });
    return true;
  };

  return {
    document: null,
    loadError: null,
    warnings: [],
    history: [],
    future: [],

    loadRawDocument: (raw, sourceLabel, embeddedLayout) => {
      const res = validateDocument(raw);
      if (!res.ok || !res.document) {
        const firstErr = res.errors[0]?.message ?? "未知 Schema 错误";
        const prefix = sourceLabel ? `[${sourceLabel}] ` : "";
        set({
          loadError: `${prefix}校验失败（${res.errors.length} 个错误）：${firstErr}`,
        });
        return false;
      }

      const doc = res.document;
      const localPos = loadSavedPositions(doc.meta.id);
      const mergedPos: LayoutPositionsMap = {
        ...(embeddedLayout?.positions ?? {}),
        ...localPos,
      };

      set((state) => ({
        document: doc,
        loadError: null,
        warnings: res.warnings,
        graphStack: [doc.meta.rootGraphId],
        selectedNodeId: null,
        selectedEdgeId: null,
        focusedNodeId: null,
        activeViewId: null,
        hiddenEdgeKinds: {},
        inspectorTab: "detail",
        savedPositions: mergedPos,
        activeWalkthroughId: null,
        walkthroughStepIndex: 0,
        walkthroughPlaying: false,
        history: [],
        future: [],
        kindsModalOpen: false,
        layoutNonce: state.layoutNonce + 1,
        fitViewNonce: state.fitViewNonce + 1,
      }));
      return true;
    },

    clearError: () => set({ loadError: null }),

    undo: () => {
      const { history, future, document } = get();
      if (!document || history.length === 0) return;
      const prev = history[history.length - 1];
      set({
        document: prev,
        history: history.slice(0, -1),
        future: [document, ...future].slice(0, MAX_HISTORY),
      });
    },

    redo: () => {
      const { history, future, document } = get();
      if (!document || future.length === 0) return;
      const next = future[0];
      set({
        document: next,
        history: [...history, document].slice(-MAX_HISTORY),
        future: future.slice(1),
      });
    },

    ...createUiSlice(set, get, store),
    ...createNavigationSlice(set, get, store),
    ...createGraphEditSlice(mutateDocument)(set, get, store),
    ...createSourceSyncSlice(mutateDocument)(set, get, store),
  };
});
