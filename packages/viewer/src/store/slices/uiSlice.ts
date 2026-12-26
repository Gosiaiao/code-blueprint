import type { StateCreator } from "zustand";
import {
  INSPECTOR_WIDTH_KEY,
  THEME_STORAGE_KEY,
  applyThemeToDom,
  persistPositions,
  readInitialInspectorWidth,
  readInitialTheme,
  type EdgeLabelMode,
  type InspectorTab,
  type LayoutPositionsMap,
  type ThemeMode,
  type ZLevel,
} from "../storeHelpers";
import type { BlueprintState } from "../useBlueprintStore";

export interface UiSlice {
  theme: ThemeMode;
  mode: "view" | "edit";
  showGroups: boolean;
  showMiniMap: boolean;
  visibleZLevels: Record<ZLevel, boolean>;
  edgeLabelMode: EdgeLabelMode;
  xrayMode: boolean;
  inspectorTab: InspectorTab;
  inspectorWidth: number;
  savedPositions: LayoutPositionsMap;
  layoutNonce: number;
  fitViewNonce: number;
  fsBridgeAvailable: boolean;
  kindsModalOpen: boolean;
  kindsModalTab: "edge" | "node";

  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  setMode: (mode: "view" | "edit") => void;
  toggleMode: () => void;
  setFsBridgeAvailable: (available: boolean) => void;
  openKindsModal: (tab?: "edge" | "node") => void;
  closeKindsModal: () => void;
  toggleShowGroups: () => void;
  toggleMiniMap: () => void;
  toggleZLevel: (level: ZLevel) => void;
  setEdgeLabelMode: (mode: EdgeLabelMode) => void;
  setXrayMode: (enabled: boolean) => void;
  toggleXrayMode: () => void;
  setInspectorTab: (tab: InspectorTab) => void;
  setInspectorWidth: (width: number) => void;
  saveNodePosition: (graphId: string, nodeKey: string, pos: { x: number; y: number }) => void;
  saveGraphPositionsBulk: (
    graphId: string,
    positions: Record<string, { x: number; y: number }>
  ) => void;
  resetGraphLayout: (graphId: string) => void;
  triggerRelayout: () => void;
}

export const createUiSlice: StateCreator<BlueprintState, [], [], UiSlice> = (set, get) => {
  const initialTheme = readInitialTheme();
  applyThemeToDom(initialTheme);

  return {
    theme: initialTheme,
    mode: "view",
    showGroups: true,
    showMiniMap: true,
    visibleZLevels: { 1: true, 2: true, 3: true },
    edgeLabelMode: "focus",
    xrayMode: false,
    inspectorTab: "detail",
    inspectorWidth: readInitialInspectorWidth(),
    savedPositions: {},
    layoutNonce: 0,
    fitViewNonce: 0,
    fsBridgeAvailable: false,
    kindsModalOpen: false,
    kindsModalTab: "edge",

    setTheme: (mode) => {
      applyThemeToDom(mode);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, mode);
      } catch {
        // ignore
      }
      set({ theme: mode });
    },

    toggleTheme: () => {
      const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
      get().setTheme(next);
    },

    setMode: (mode) => {
      set((state) => ({
        mode,
        selectedEdgeId: mode === "view" ? null : state.selectedEdgeId,
        activeWalkthroughId: mode === "edit" ? null : state.activeWalkthroughId,
        walkthroughPlaying: mode === "edit" ? false : state.walkthroughPlaying,
      }));
    },

    toggleMode: () => {
      get().setMode(get().mode === "view" ? "edit" : "view");
    },

    setFsBridgeAvailable: (available) => set({ fsBridgeAvailable: available }),

    openKindsModal: (tab) =>
      set((state) => ({
        kindsModalOpen: true,
        kindsModalTab: tab ?? state.kindsModalTab,
      })),

    closeKindsModal: () => set({ kindsModalOpen: false }),

    toggleShowGroups: () =>
      set((state) => ({
        showGroups: !state.showGroups,
        layoutNonce: state.layoutNonce + 1,
        fitViewNonce: state.fitViewNonce + 1,
      })),

    toggleMiniMap: () => set((state) => ({ showMiniMap: !state.showMiniMap })),

    toggleZLevel: (level) =>
      set((state) => ({
        visibleZLevels: {
          ...state.visibleZLevels,
          [level]: !state.visibleZLevels[level],
        },
      })),

    setEdgeLabelMode: (mode) => set({ edgeLabelMode: mode }),

    setXrayMode: (enabled) => set({ xrayMode: enabled }),

    toggleXrayMode: () => set((state) => ({ xrayMode: !state.xrayMode })),

    setInspectorTab: (tab) => set({ inspectorTab: tab }),

    setInspectorWidth: (width) => {
      const clamped = Math.max(340, Math.round(width));
      try {
        localStorage.setItem(INSPECTOR_WIDTH_KEY, String(clamped));
      } catch {
        // ignore storage errors
      }
      set({ inspectorWidth: clamped });
    },

    saveNodePosition: (graphId, nodeKey, pos) => {
      const { document, savedPositions } = get();
      if (!document) return;
      const nextGraphPos = {
        ...(savedPositions[graphId] ?? {}),
        [nodeKey]: { x: Math.round(pos.x), y: Math.round(pos.y) },
      };
      const nextMap: LayoutPositionsMap = {
        ...savedPositions,
        [graphId]: nextGraphPos,
      };
      persistPositions(document.meta.id, nextMap);
      set({ savedPositions: nextMap });
    },

    saveGraphPositionsBulk: (graphId, positions) => {
      const { document, savedPositions } = get();
      if (!document) return;
      const rounded: Record<string, { x: number; y: number }> = {};
      for (const [k, v] of Object.entries(positions)) {
        rounded[k] = { x: Math.round(v.x), y: Math.round(v.y) };
      }
      const nextMap: LayoutPositionsMap = {
        ...savedPositions,
        [graphId]: {
          ...(savedPositions[graphId] ?? {}),
          ...rounded,
        },
      };
      persistPositions(document.meta.id, nextMap);
      set({ savedPositions: nextMap });
    },

    resetGraphLayout: (graphId) => {
      const { document, savedPositions } = get();
      if (!document) return;
      const nextMap = { ...savedPositions };
      delete nextMap[graphId];
      persistPositions(document.meta.id, nextMap);
      set((state) => ({
        savedPositions: nextMap,
        layoutNonce: state.layoutNonce + 1,
        fitViewNonce: state.fitViewNonce + 1,
      }));
    },

    triggerRelayout: () => {
      const { graphStack, resetGraphLayout } = get();
      const currentId = graphStack[graphStack.length - 1];
      if (currentId) resetGraphLayout(currentId);
    },
  };
};
