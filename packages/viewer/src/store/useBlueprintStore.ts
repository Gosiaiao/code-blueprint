import {
  PRESETS,
  makeDeterministicEdgeId,
  resolveEdgeStyle,
  validateDocument,
  type BlueprintGroup,
  type BlueprintNode,
  type BlueprintPort,
  type BlueprintView,
  type EdgeStyle,
  type KindStyle,
  type NormalizedBlueprintDocument,
  type NormalizedBlueprintEdge,
  type NormalizedBlueprintGraph,
  type ValidationIssue,
  type Walkthrough,
} from "@code-blueprint/schema";
import { create } from "zustand";
import {
  appendPortToNode,
  materializeNodePorts,
  removePortFromNode,
  reorderPortOnNode,
  updatePortOnNode,
} from "../layout/pinManager";
import type { EmbeddedLayoutState } from "../utils/exportHtml";

export type ThemeMode = "dark" | "light";
export type InspectorTab = "detail" | "source";
export type ZLevel = 1 | 2 | 3;
export type EdgeLabelMode = "focus" | "all" | "off";
export type TraceDepth = "direct" | "chain";
export type LayoutPositionsMap = Record<string, Record<string, { x: number; y: number }>>;

const THEME_STORAGE_KEY = "bp_theme";
const LAYOUT_KEY_PREFIX = "bp_layout:";
const INSPECTOR_WIDTH_KEY = "bp_inspector_width";
const DEFAULT_INSPECTOR_WIDTH = 480;
const MAX_HISTORY = 50;

function cloneDoc<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore storage errors
  }
  return "dark";
}

function readInitialInspectorWidth(): number {
  try {
    const saved = Number(localStorage.getItem(INSPECTOR_WIDTH_KEY));
    if (Number.isFinite(saved) && saved >= 340) return Math.round(saved);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_INSPECTOR_WIDTH;
}

function applyThemeToDom(mode: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = mode;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", mode === "dark" ? "#0b0b0c" : "#e7e5e1");
  }
}

function loadSavedPositions(projectId: string): LayoutPositionsMap {
  try {
    const raw = localStorage.getItem(`${LAYOUT_KEY_PREFIX}${projectId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as LayoutPositionsMap;
    }
  } catch {
    // ignore
  }
  return {};
}

function persistPositions(projectId: string, map: LayoutPositionsMap): void {
  try {
    localStorage.setItem(`${LAYOUT_KEY_PREFIX}${projectId}`, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function makeUniqueId(existing: Set<string>, prefix: string): string {
  let idx = 1;
  while (existing.has(`${prefix}_${idx}`)) {
    idx += 1;
  }
  return `${prefix}_${idx}`;
}

export interface BlueprintState {
  document: NormalizedBlueprintDocument | null;
  loadError: string | null;
  warnings: ValidationIssue[];

  theme: ThemeMode;
  graphStack: string[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  focusedNodeId: string | null;
  traceDepth: TraceDepth;
  activeViewId: string | null;
  hiddenEdgeKinds: Record<string, boolean>;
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

  // Walkthrough engine
  activeWalkthroughId: string | null;
  walkthroughStepIndex: number;
  walkthroughPlaying: boolean;

  // Edit mode & Undo/Redo history
  mode: "view" | "edit";
  history: NormalizedBlueprintDocument[];
  future: NormalizedBlueprintDocument[];
  fsBridgeAvailable: boolean;
  clipboard: { nodes: BlueprintNode[]; edges: NormalizedBlueprintEdge[] } | null;

  // Custom kinds manager modal
  kindsModalOpen: boolean;
  kindsModalTab: "edge" | "node";
  openKindsModal: (tab?: "edge" | "node") => void;
  closeKindsModal: () => void;
  upsertCustomEdgeKind: (key: string, style: EdgeStyle) => void;
  deleteCustomEdgeKind: (key: string) => void;
  upsertCustomNodeKind: (key: string, style: KindStyle) => void;
  deleteCustomNodeKind: (key: string) => void;

  loadRawDocument: (
    raw: unknown,
    sourceLabel?: string,
    embeddedLayout?: EmbeddedLayoutState | null
  ) => boolean;
  clearError: () => void;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  setMode: (mode: "view" | "edit") => void;
  toggleMode: () => void;
  setFsBridgeAvailable: (available: boolean) => void;
  setSourceRoot: (rootDir: string) => void;

  drillInto: (subgraphId: string) => void;
  navigateBreadcrumb: (index: number) => void;
  goUp: () => void;
  selectNode: (nodeId: string | null, openTab?: InspectorTab) => void;
  jumpToNode: (graphId: string, nodeId: string, openTab?: InspectorTab) => void;
  selectEdge: (edgeId: string | null) => void;
  setTraceDepth: (depth: TraceDepth) => void;
  setActiveView: (viewId: string | null) => void;
  toggleEdgeKind: (kind: string) => void;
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

  // History actions
  undo: () => void;
  redo: () => void;

  // Graph CRUD actions (Edit Mode)
  addNode: (
    graphId: string,
    partial?: {
      name?: string;
      kind?: string;
      position?: { x: number; y: number };
      groupId?: string;
      withDefaultPorts?: boolean;
    }
  ) => string | null;
  updateNode: (graphId: string, nodeId: string, patch: Partial<BlueprintNode>) => void;
  deleteNode: (graphId: string, nodeId: string) => void;
  deleteNodesBulk: (graphId: string, nodeIds: string[]) => void;
  copyNodes: (graphId: string, nodeIds: string[]) => void;
  pasteNodes: (
    graphId: string,
    offset?: { x: number; y: number },
    anchorPos?: { x: number; y: number }
  ) => string[];
  duplicateNode: (graphId: string, nodeId: string) => string | null;
  addGroup: (
    graphId: string,
    title: string,
    color?: string,
    position?: { x: number; y: number }
  ) => string | null;
  assignNodeGroup: (
    graphId: string,
    nodeId: string,
    newGroupId: string | undefined,
    nextPosition: { x: number; y: number }
  ) => void;
  updateGroup: (graphId: string, groupId: string, patch: Partial<BlueprintGroup>) => void;
  deleteGroup: (graphId: string, groupId: string) => void;
  addPort: (
    graphId: string,
    nodeId: string,
    port: Omit<BlueprintPort, "id"> & { id?: string }
  ) => string | null;
  updatePort: (
    graphId: string,
    nodeId: string,
    portId: string,
    patch: Partial<BlueprintPort>
  ) => void;
  deletePort: (graphId: string, nodeId: string, portId: string) => void;
  reorderPort: (graphId: string, nodeId: string, portId: string, delta: -1 | 1) => void;
  materializeAutoPorts: (graphId: string, nodeId: string) => void;
  createAndBindSubgraph: (graphId: string, nodeId: string) => string | null;
  addView: (graphId: string, view?: Partial<BlueprintView>) => string | null;
  updateView: (graphId: string, viewId: string, patch: Partial<BlueprintView>) => void;
  deleteView: (graphId: string, viewId: string) => void;
  addWalkthrough: (graphId: string, wt?: Partial<Walkthrough>) => string | null;
  updateWalkthrough: (graphId: string, wtId: string, patch: Partial<Walkthrough>) => void;
  deleteWalkthrough: (graphId: string, wtId: string) => void;
  addEdge: (
    graphId: string,
    edge: {
      from: string;
      to: string;
      fromPort?: string;
      toPort?: string;
      kind?: string;
      label?: string;
      dashed?: boolean;
    }
  ) => string | null;
  updateEdge: (
    graphId: string,
    edgeId: string,
    patch: Partial<NormalizedBlueprintEdge>
  ) => void;
  deleteEdge: (graphId: string, edgeId: string) => void;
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

  startWalkthrough: (walkthroughId?: string) => void;
  stopWalkthrough: () => void;
  setWalkthroughStep: (stepIndex: number) => void;
  nextWalkthroughStep: () => void;
  prevWalkthroughStep: () => void;
  toggleWalkthroughPlaying: () => void;
}

const initialTheme = readInitialTheme();
applyThemeToDom(initialTheme);

export const useBlueprintStore = create<BlueprintState>((set, get) => {
  const mutateDocument = (updater: (draft: NormalizedBlueprintDocument) => void): boolean => {
    const curr = get().document;
    if (!curr) return false;
    const prevSnapshot = cloneDoc(curr);
    const nextDoc = cloneDoc(curr);
    updater(nextDoc);
    const nextHistory = [...get().history, prevSnapshot].slice(-MAX_HISTORY);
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

    theme: initialTheme,
    graphStack: [],
    selectedNodeId: null,
    selectedEdgeId: null,
    focusedNodeId: null,
    traceDepth: "direct",
    activeViewId: null,
    hiddenEdgeKinds: {},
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

    activeWalkthroughId: null,
    walkthroughStepIndex: 0,
    walkthroughPlaying: false,

    mode: "view",
    history: [],
    future: [],
    fsBridgeAvailable: false,
    clipboard: null,

    kindsModalOpen: false,
    kindsModalTab: "edge",
    openKindsModal: (tab) =>
      set((state) => ({
        kindsModalOpen: true,
        kindsModalTab: tab ?? state.kindsModalTab,
      })),
    closeKindsModal: () => set({ kindsModalOpen: false }),
    upsertCustomEdgeKind: (key, style) => {
      const cleanKey = key.trim();
      if (!cleanKey) return;
      mutateDocument((draft) => {
        draft.meta.customEdgeKinds = {
          ...(draft.meta.customEdgeKinds ?? {}),
          [cleanKey]: { ...style },
        };
      });
    },
    deleteCustomEdgeKind: (key) => {
      mutateDocument((draft) => {
        if (!draft.meta.customEdgeKinds || !(key in draft.meta.customEdgeKinds)) return;
        delete draft.meta.customEdgeKinds[key];
        if (Object.keys(draft.meta.customEdgeKinds).length === 0) {
          delete draft.meta.customEdgeKinds;
        }
        const preset = PRESETS[draft.meta.preset] ?? PRESETS.generic;
        if (!(key in preset.edgeKinds)) {
          for (const graph of Object.values(draft.graphs)) {
            for (const edge of graph.edges) {
              if (edge.kind === key) edge.kind = "call";
            }
            for (const node of graph.nodes) {
              if (!node.ports) continue;
              for (const port of node.ports) {
                if (port.kind === key) port.kind = "call";
              }
            }
            if (graph.views) {
              for (const view of graph.views) {
                if (!view.edgeKinds?.includes(key)) continue;
                const filtered = view.edgeKinds.filter((k) => k !== key);
                view.edgeKinds = filtered.length > 0 ? filtered : undefined;
              }
            }
          }
        }
      });
    },
    upsertCustomNodeKind: (key, style) => {
      const cleanKey = key.trim();
      if (!cleanKey) return;
      mutateDocument((draft) => {
        draft.meta.customNodeKinds = {
          ...(draft.meta.customNodeKinds ?? {}),
          [cleanKey]: { ...style },
        };
      });
    },
    deleteCustomNodeKind: (key) => {
      mutateDocument((draft) => {
        if (!draft.meta.customNodeKinds || !(key in draft.meta.customNodeKinds)) return;
        delete draft.meta.customNodeKinds[key];
        if (Object.keys(draft.meta.customNodeKinds).length === 0) {
          delete draft.meta.customNodeKinds;
        }
        const preset = PRESETS[draft.meta.preset] ?? PRESETS.generic;
        if (!(key in preset.nodeKinds)) {
          for (const graph of Object.values(draft.graphs)) {
            for (const node of graph.nodes) {
              if (node.kind === key) node.kind = "function";
            }
          }
        }
      });
    },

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

    setSourceRoot: (rootDir) => {
      mutateDocument((draft) => {
        draft.meta.sourceRoot = rootDir.trim() || undefined;
      });
    },

    drillInto: (subgraphId) => {
      const { document, graphStack } = get();
      if (!document || !(subgraphId in document.graphs)) return;
      if (graphStack[graphStack.length - 1] === subgraphId) return;
      set((state) => ({
        graphStack: [...graphStack, subgraphId],
        selectedNodeId: null,
        selectedEdgeId: null,
        focusedNodeId: null,
        activeViewId: null,
        hiddenEdgeKinds: {},
        inspectorTab: "detail",
        activeWalkthroughId: null,
        walkthroughStepIndex: 0,
        walkthroughPlaying: false,
        fitViewNonce: state.fitViewNonce + 1,
      }));
    },

    navigateBreadcrumb: (index) => {
      const { graphStack } = get();
      if (index < 0 || index >= graphStack.length - 1) return;
      set((state) => ({
        graphStack: graphStack.slice(0, index + 1),
        selectedNodeId: null,
        selectedEdgeId: null,
        focusedNodeId: null,
        activeViewId: null,
        hiddenEdgeKinds: {},
        inspectorTab: "detail",
        activeWalkthroughId: null,
        walkthroughStepIndex: 0,
        walkthroughPlaying: false,
        fitViewNonce: state.fitViewNonce + 1,
      }));
    },

    goUp: () => {
      const { graphStack } = get();
      if (graphStack.length <= 1) return;
      set((state) => ({
        graphStack: graphStack.slice(0, -1),
        selectedNodeId: null,
        selectedEdgeId: null,
        focusedNodeId: null,
        activeViewId: null,
        hiddenEdgeKinds: {},
        inspectorTab: "detail",
        activeWalkthroughId: null,
        walkthroughStepIndex: 0,
        walkthroughPlaying: false,
        fitViewNonce: state.fitViewNonce + 1,
      }));
    },

    selectNode: (nodeId, openTab) => {
      if (!nodeId) {
        set({ selectedNodeId: null, focusedNodeId: null });
        return;
      }
      set((state) => ({
        selectedNodeId: nodeId,
        selectedEdgeId: null,
        focusedNodeId: nodeId,
        inspectorTab: openTab ?? state.inspectorTab,
      }));
    },

    jumpToNode: (graphId, nodeId, openTab) => {
      const state = get();
      const doc = state.document;
      if (!doc || !(graphId in doc.graphs)) return;
      const currentTop = state.graphStack[state.graphStack.length - 1];
      if (currentTop === graphId) {
        state.selectNode(nodeId, openTab);
        return;
      }
      const existingIdx = state.graphStack.indexOf(graphId);
      const nextStack =
        existingIdx >= 0
          ? state.graphStack.slice(0, existingIdx + 1)
          : graphId === doc.meta.rootGraphId
            ? [graphId]
            : [...state.graphStack, graphId];
      set({
        graphStack: nextStack,
        selectedNodeId: nodeId,
        selectedEdgeId: null,
        focusedNodeId: nodeId,
        activeViewId: null,
        hiddenEdgeKinds: {},
        activeWalkthroughId: null,
        walkthroughStepIndex: 0,
        walkthroughPlaying: false,
        inspectorTab: openTab ?? state.inspectorTab,
        fitViewNonce: state.fitViewNonce + 1,
      });
    },

    selectEdge: (edgeId) => {
      if (!edgeId) {
        set({ selectedEdgeId: null });
        return;
      }
      set({
        selectedEdgeId: edgeId,
        selectedNodeId: null,
        focusedNodeId: null,
      });
    },

    setTraceDepth: (depth) => set({ traceDepth: depth }),

    setActiveView: (viewId) => set({ activeViewId: viewId }),

    toggleEdgeKind: (kind) =>
      set((state) => ({
        hiddenEdgeKinds: {
          ...state.hiddenEdgeKinds,
          [kind]: !state.hiddenEdgeKinds[kind],
        },
      })),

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

    undo: () => {
      const { history, future, document } = get();
      if (!document || history.length === 0) return;
      const prev = history[history.length - 1];
      set({
        document: prev,
        history: history.slice(0, -1),
        future: [cloneDoc(document), ...future].slice(0, MAX_HISTORY),
      });
    },

    redo: () => {
      const { history, future, document } = get();
      if (!document || future.length === 0) return;
      const next = future[0];
      set({
        document: next,
        history: [...history, cloneDoc(document)].slice(-MAX_HISTORY),
        future: future.slice(1),
      });
    },

    addNode: (graphId, partial) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;

      const existingIds = new Set(graph.nodes.map((n) => n.id));
      const newId = makeUniqueId(existingIds, "node");
      const name = partial?.name?.trim() || `custom_fn_${existingIds.size + 1}`;
      const pos = partial?.position ?? { x: 160, y: 120 };
      const withPorts = partial?.withDefaultPorts ?? true;

      const newNode: BlueprintNode = {
        id: newId,
        name,
        kind: partial?.kind ?? "function",
        groupId: partial?.groupId,
        short: "新建函数节点（可在右侧编辑名称、解读、引脚与源码）",
        position: { x: Math.round(pos.x), y: Math.round(pos.y) },
        ports: withPorts
          ? [
              { id: "in_exec", label: "in", direction: "in", side: "left", kind: "call" },
              { id: "out_exec", label: "out", direction: "out", side: "right", kind: "call" },
            ]
          : undefined,
        source: {
          snippet:
            doc.meta.preset === "godot"
              ? `func ${name}():\n  pass`
              : doc.meta.preset === "web"
                ? `export function ${name}() {\n  \n}`
                : `function ${name}()\n  -- TODO\nend`,
        },
      };

      mutateDocument((draft) => {
        draft.graphs[graphId]?.nodes.push(newNode);
      });

      get().saveNodePosition(graphId, newId, newNode.position!);
      set({
        selectedNodeId: newId,
        selectedEdgeId: null,
        focusedNodeId: newId,
        inspectorTab: "detail",
      });
      return newId;
    },

    updateNode: (graphId, nodeId, patch) => {
      mutateDocument((draft) => {
        const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
        if (!node) return;
        Object.assign(node, patch);
      });
    },

    deleteNode: (graphId, nodeId) => {
      mutateDocument((draft) => {
        const graph = draft.graphs[graphId];
        if (!graph) return;
        graph.nodes = graph.nodes.filter((n) => n.id !== nodeId);
        const removedEdgeIds = new Set(
          graph.edges.filter((e) => e.from === nodeId || e.to === nodeId).map((e) => e.id)
        );
        graph.edges = graph.edges.filter((e) => e.from !== nodeId && e.to !== nodeId);
        if (graph.views) {
          for (const view of graph.views) {
            if (view.nodeIds) {
              view.nodeIds = view.nodeIds.filter((id) => id !== nodeId);
            }
          }
        }
        if (graph.walkthroughs) {
          for (const wt of graph.walkthroughs) {
            wt.steps = wt.steps.filter((s) => s.nodeId !== nodeId);
            for (const s of wt.steps) {
              if (s.edgeId && removedEdgeIds.has(s.edgeId)) delete s.edgeId;
            }
          }
        }
      });

      const curr = get();
      if (curr.selectedNodeId === nodeId || curr.focusedNodeId === nodeId) {
        set({ selectedNodeId: null, focusedNodeId: null });
      }
    },

    deleteNodesBulk: (graphId, nodeIds) => {
      const idSet = new Set(nodeIds);
      if (idSet.size === 0) return;
      mutateDocument((draft) => {
        const graph = draft.graphs[graphId];
        if (!graph) return;
        graph.nodes = graph.nodes.filter((n) => !idSet.has(n.id));
        const removedEdgeIds = new Set(
          graph.edges.filter((e) => idSet.has(e.from) || idSet.has(e.to)).map((e) => e.id)
        );
        graph.edges = graph.edges.filter((e) => !idSet.has(e.from) && !idSet.has(e.to));
        if (graph.views) {
          for (const view of graph.views) {
            if (view.nodeIds) {
              view.nodeIds = view.nodeIds.filter((id) => !idSet.has(id));
            }
          }
        }
        if (graph.walkthroughs) {
          for (const wt of graph.walkthroughs) {
            wt.steps = wt.steps.filter((s) => !idSet.has(s.nodeId));
            for (const s of wt.steps) {
              if (s.edgeId && removedEdgeIds.has(s.edgeId)) delete s.edgeId;
            }
          }
        }
      });

      const curr = get();
      if (
        (curr.selectedNodeId && idSet.has(curr.selectedNodeId)) ||
        (curr.focusedNodeId && idSet.has(curr.focusedNodeId))
      ) {
        set({ selectedNodeId: null, focusedNodeId: null });
      }
    },

    copyNodes: (graphId, nodeIds) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph || nodeIds.length === 0) return;
      const idSet = new Set(nodeIds);
      const saved = get().savedPositions[graphId] ?? {};
      const nodes = graph.nodes
        .filter((n) => idSet.has(n.id))
        .map((n) => {
          const copy = cloneDoc(n);
          if (saved[n.id]) copy.position = { ...saved[n.id] };
          return copy;
        });
      const edges = graph.edges
        .filter((e) => idSet.has(e.from) && idSet.has(e.to))
        .map((e) => cloneDoc(e));
      if (nodes.length > 0) {
        set({ clipboard: { nodes, edges } });
      }
    },

    pasteNodes: (graphId, offset = { x: 48, y: 48 }, anchorPos) => {
      const clip = get().clipboard;
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!clip || clip.nodes.length === 0 || !doc || !graph) return [];

      const existingNodeIds = new Set(graph.nodes.map((n) => n.id));
      const existingEdgeIds = new Set(graph.edges.map((e) => e.id));
      const idMap = new Map<string, string>();
      const posMap: Record<string, { x: number; y: number }> = {};

      // Compute anchor delta if pasting at a specific cursor coordinate
      let dx = offset.x;
      let dy = offset.y;
      if (anchorPos) {
        const firstPos = clip.nodes[0].position ?? { x: 0, y: 0 };
        dx = anchorPos.x - firstPos.x;
        dy = anchorPos.y - firstPos.y;
      }

      const newNodes: BlueprintNode[] = clip.nodes.map((src) => {
        let cand = `${src.id}_copy`;
        let i = 2;
        while (existingNodeIds.has(cand)) {
          cand = `${src.id}_copy_${i}`;
          i += 1;
        }
        existingNodeIds.add(cand);
        idMap.set(src.id, cand);

        const basePos = src.position ?? { x: 140, y: 120 };
        const nextPos = { x: Math.round(basePos.x + dx), y: Math.round(basePos.y + dy) };
        posMap[cand] = nextPos;

        return {
          ...cloneDoc(src),
          id: cand,
          position: nextPos,
          groupId: src.groupId && graph.groups?.some((g) => g.id === src.groupId) ? src.groupId : undefined,
        };
      });

      const newEdges: NormalizedBlueprintEdge[] = [];
      for (const srcEdge of clip.edges) {
        const from = idMap.get(srcEdge.from);
        const to = idMap.get(srcEdge.to);
        if (!from || !to) continue;
        const kind = srcEdge.kind ?? "call";
        let eIdx = 0;
        let eid = makeDeterministicEdgeId(from, to, kind, eIdx);
        while (existingEdgeIds.has(eid)) {
          eIdx += 1;
          eid = makeDeterministicEdgeId(from, to, kind, eIdx);
        }
        existingEdgeIds.add(eid);
        newEdges.push({
          ...cloneDoc(srcEdge),
          id: eid,
          from,
          to,
        });
      }

      mutateDocument((draft) => {
        const g = draft.graphs[graphId];
        if (!g) return;
        g.nodes.push(...newNodes);
        g.edges.push(...newEdges);
      });

      get().saveGraphPositionsBulk(graphId, posMap);
      const lastId = newNodes[newNodes.length - 1]?.id ?? null;
      if (lastId) {
        set({
          selectedNodeId: lastId,
          selectedEdgeId: null,
          focusedNodeId: lastId,
        });
      }
      return newNodes.map((n) => n.id);
    },

    duplicateNode: (graphId, nodeId) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      const node = graph?.nodes.find((n) => n.id === nodeId);
      if (!doc || !graph || !node) return null;

      const prevClip = get().clipboard;
      get().copyNodes(graphId, [nodeId]);
      const created = get().pasteNodes(graphId, { x: 44, y: 44 });
      set({ clipboard: prevClip });
      return created[0] ?? null;
    },

    addGroup: (graphId, title, color, position) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;
      const existing = new Set((graph.groups ?? []).map((g) => g.id));
      const newId = makeUniqueId(existing, "group");
      mutateDocument((draft) => {
        const g = draft.graphs[graphId];
        if (!g) return;
        if (!g.groups) g.groups = [];
        g.groups.push({
          id: newId,
          title: title.trim() || `新分组 ${existing.size + 1}`,
          color: color ?? "#ff7b00",
          order: g.groups.length + 1,
        });
      });
      if (position) {
        get().saveNodePosition(graphId, `__group__:${newId}`, position);
      }
      if (!get().showGroups) {
        set({ showGroups: true });
      }
      return newId;
    },

    assignNodeGroup: (graphId, nodeId, newGroupId, nextPosition) => {
      mutateDocument((draft) => {
        const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
        if (!node) return;
        if (newGroupId) {
          node.groupId = newGroupId;
        } else {
          delete node.groupId;
        }
      });
      get().saveNodePosition(graphId, nodeId, nextPosition);
    },

    updateGroup: (graphId, groupId, patch) => {
      mutateDocument((draft) => {
        const group = draft.graphs[graphId]?.groups?.find((g) => g.id === groupId);
        if (!group) return;
        Object.assign(group, patch);
      });
    },

    deleteGroup: (graphId, groupId) => {
      mutateDocument((draft) => {
        const graph = draft.graphs[graphId];
        if (!graph) return;
        graph.groups = (graph.groups ?? []).filter((g) => g.id !== groupId);
        for (const node of graph.nodes) {
          if (node.groupId === groupId) {
            delete node.groupId;
          }
        }
      });
    },

    addPort: (graphId, nodeId, port) => {
      let createdId: string | null = null;
      mutateDocument((draft) => {
        const g = draft.graphs[graphId];
        if (!g) return;
        createdId = appendPortToNode(g, draft, nodeId, port);
      });
      return createdId;
    },

    updatePort: (graphId, nodeId, portId, patch) => {
      mutateDocument((draft) => {
        const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
        updatePortOnNode(node, portId, patch);
      });
    },

    deletePort: (graphId, nodeId, portId) => {
      mutateDocument((draft) => {
        const graph = draft.graphs[graphId];
        if (!graph) return;
        removePortFromNode(graph, nodeId, portId);
      });
    },

    reorderPort: (graphId, nodeId, portId, delta) => {
      mutateDocument((draft) => {
        const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
        reorderPortOnNode(node, portId, delta);
      });
    },

    createAndBindSubgraph: (graphId, nodeId) => {
      const doc = get().document;
      const node = doc?.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
      if (!doc || !node) return null;
      if (node.subgraphId && doc.graphs[node.subgraphId]) {
        return node.subgraphId;
      }

      const existingGraphs = new Set(Object.keys(doc.graphs));
      const newSubId = makeUniqueId(existingGraphs, `sub_${node.id}`);
      const entryNode: BlueprintNode = {
        id: "entry",
        name: `${node.name}_entry`,
        kind: "entry",
        short: "子图入口节点",
        position: { x: 140, y: 120 },
        ports: [
          { id: "in_exec", label: "in", direction: "in", side: "left", kind: "call" },
          { id: "out_exec", label: "out", direction: "out", side: "right", kind: "call" },
        ],
      };

      const newGraph: NormalizedBlueprintGraph = {
        id: newSubId,
        title: `${node.name} 子图`,
        description: `由节点 ${node.name} 创建`,
        layoutDirection: "LR",
        nodes: [entryNode],
        edges: [],
      };

      mutateDocument((draft) => {
        draft.graphs[newSubId] = newGraph;
        const target = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
        if (target) target.subgraphId = newSubId;
      });
      return newSubId;
    },

    addView: (graphId, view) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;
      const existing = new Set((graph.views ?? []).map((v) => v.id));
      const id = view?.id && !existing.has(view.id) ? view.id : makeUniqueId(existing, "view");
      mutateDocument((draft) => {
        const g = draft.graphs[graphId];
        if (!g) return;
        if (!g.views) g.views = [];
        g.views.push({
          id,
          name: view?.name?.trim() || `新视角 ${existing.size + 1}`,
          nodeIds: view?.nodeIds,
          edgeKinds: view?.edgeKinds,
        });
      });
      return id;
    },

    updateView: (graphId, viewId, patch) => {
      mutateDocument((draft) => {
        const view = draft.graphs[graphId]?.views?.find((v) => v.id === viewId);
        if (!view) return;
        Object.assign(view, patch);
      });
    },

    deleteView: (graphId, viewId) => {
      mutateDocument((draft) => {
        const graph = draft.graphs[graphId];
        if (!graph?.views) return;
        graph.views = graph.views.filter((v) => v.id !== viewId);
      });
      if (get().activeViewId === viewId) {
        set({ activeViewId: null });
      }
    },

    addWalkthrough: (graphId, wt) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;
      const existing = new Set((graph.walkthroughs ?? []).map((w) => w.id));
      const id = wt?.id && !existing.has(wt.id) ? wt.id : makeUniqueId(existing, "wt");
      const firstNodeId = graph.nodes[0]?.id;
      mutateDocument((draft) => {
        const g = draft.graphs[graphId];
        if (!g) return;
        if (!g.walkthroughs) g.walkthroughs = [];
        g.walkthroughs.push({
          id,
          title: wt?.title?.trim() || `新演示剧本 ${existing.size + 1}`,
          steps:
            wt?.steps ??
            (firstNodeId
              ? [{ nodeId: firstNodeId, text: "说明这一步执行了什么逻辑。" }]
              : []),
        });
      });
      return id;
    },

    updateWalkthrough: (graphId, wtId, patch) => {
      mutateDocument((draft) => {
        const wt = draft.graphs[graphId]?.walkthroughs?.find((w) => w.id === wtId);
        if (!wt) return;
        Object.assign(wt, patch);
      });
    },

    deleteWalkthrough: (graphId, wtId) => {
      mutateDocument((draft) => {
        const graph = draft.graphs[graphId];
        if (!graph?.walkthroughs) return;
        graph.walkthroughs = graph.walkthroughs.filter((w) => w.id !== wtId);
      });
      if (get().activeWalkthroughId === wtId) {
        set({
          activeWalkthroughId: null,
          walkthroughStepIndex: 0,
          walkthroughPlaying: false,
        });
      }
    },

    materializeAutoPorts: (graphId, nodeId) => {
      mutateDocument((draft) => {
        const g = draft.graphs[graphId];
        if (!g) return;
        const ports = materializeNodePorts(g, draft, nodeId);
        const target = g.nodes.find((n) => n.id === nodeId);
        if (target && ports.length === 0) {
          target.ports = [
            { id: "in_exec", label: "in", direction: "in", side: "left", kind: "call" },
            { id: "out_exec", label: "out", direction: "out", side: "right", kind: "call" },
          ];
        }
      });
    },

    addEdge: (graphId, edge) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;

      const existingIds = new Set(graph.edges.map((e) => e.id));
      const kind = edge.kind ?? "call";
      let idx = 0;
      let newId = makeDeterministicEdgeId(edge.from, edge.to, kind, idx);
      while (existingIds.has(newId)) {
        idx += 1;
        newId = makeDeterministicEdgeId(edge.from, edge.to, kind, idx);
      }

      const newEdge: NormalizedBlueprintEdge = {
        id: newId,
        from: edge.from,
        to: edge.to,
        fromPort: edge.fromPort,
        toPort: edge.toPort,
        kind,
        label: edge.label,
        dashed: edge.dashed,
      };

      mutateDocument((draft) => {
        draft.graphs[graphId]?.edges.push(newEdge);
      });

      set({
        selectedEdgeId: newId,
        selectedNodeId: null,
        focusedNodeId: null,
      });
      return newId;
    },

    updateEdge: (graphId, edgeId, patch) => {
      mutateDocument((draft) => {
        const edge = draft.graphs[graphId]?.edges.find((e) => e.id === edgeId);
        if (!edge) return;
        Object.assign(edge, patch);
      });
    },

    deleteEdge: (graphId, edgeId) => {
      mutateDocument((draft) => {
        const graph = draft.graphs[graphId];
        if (!graph) return;
        graph.edges = graph.edges.filter((e) => e.id !== edgeId);
        if (graph.walkthroughs) {
          for (const wt of graph.walkthroughs) {
            for (const step of wt.steps) {
              if (step.edgeId === edgeId) delete step.edgeId;
            }
          }
        }
      });
      if (get().selectedEdgeId === edgeId) {
        set({ selectedEdgeId: null });
      }
    },

    updateNodeCodeInMemory: (graphId, nodeId, opts) => {
      let result: { newLineRange?: [number, number]; lineDelta: number } = { lineDelta: 0 };

      mutateDocument((draft) => {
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

        // append-function or brand-new file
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
      });

      return result;
    },

    applyDiskWriteResult: (graphId, nodeId, opts) => {
      mutateDocument((draft) => {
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
      });
    },

    reloadFileContentInMemory: (file, language, content) => {
      mutateDocument((draft) => {
        if (!draft.files) draft.files = {};
        draft.files[file] = {
          language,
          content,
          truncated: false,
        };
      });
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

      mutateDocument((draft) => {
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
            const slug = fn.name.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "fn";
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

        // Map exact names and short suffixes (after . or :) to matched nodes in this file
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

        // Remove ONLY obsolete same-file plain `call` edges between matched functions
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
      });

      if (Object.keys(newPositions).length > 0) {
        get().saveGraphPositionsBulk(graphId, newPositions);
      }

      return stats;
    },

    startWalkthrough: (walkthroughId) => {
      const { document, graphStack } = get();
      const currentGraphId = graphStack[graphStack.length - 1];
      const graph = document && currentGraphId ? document.graphs[currentGraphId] : null;
      const wts = graph?.walkthroughs ?? [];
      if (wts.length === 0) return;
      const target = walkthroughId ? wts.find((w) => w.id === walkthroughId) : wts[0];
      if (!target || target.steps.length === 0) return;
      set({
        activeWalkthroughId: target.id,
        walkthroughStepIndex: 0,
        walkthroughPlaying: false,
        focusedNodeId: target.steps[0].nodeId,
      });
    },

    stopWalkthrough: () =>
      set({
        activeWalkthroughId: null,
        walkthroughStepIndex: 0,
        walkthroughPlaying: false,
      }),

    setWalkthroughStep: (stepIndex) => {
      const { document, graphStack, activeWalkthroughId } = get();
      const currentGraphId = graphStack[graphStack.length - 1];
      const graph = document && currentGraphId ? document.graphs[currentGraphId] : null;
      const wt = graph?.walkthroughs?.find((w) => w.id === activeWalkthroughId);
      if (!wt || wt.steps.length === 0) return;
      const clamped = Math.max(0, Math.min(wt.steps.length - 1, stepIndex));
      set({
        walkthroughStepIndex: clamped,
        focusedNodeId: wt.steps[clamped].nodeId,
      });
    },

    nextWalkthroughStep: () => {
      const { document, graphStack, activeWalkthroughId, walkthroughStepIndex } = get();
      const currentGraphId = graphStack[graphStack.length - 1];
      const graph = document && currentGraphId ? document.graphs[currentGraphId] : null;
      const wt = graph?.walkthroughs?.find((w) => w.id === activeWalkthroughId);
      if (!wt || wt.steps.length === 0) return;
      if (walkthroughStepIndex >= wt.steps.length - 1) {
        set({ walkthroughPlaying: false });
        return;
      }
      const nextIdx = walkthroughStepIndex + 1;
      set({
        walkthroughStepIndex: nextIdx,
        focusedNodeId: wt.steps[nextIdx].nodeId,
      });
    },

    prevWalkthroughStep: () => {
      const { walkthroughStepIndex, setWalkthroughStep } = get();
      setWalkthroughStep(Math.max(0, walkthroughStepIndex - 1));
    },

    toggleWalkthroughPlaying: () => {
      const { document, graphStack, activeWalkthroughId, walkthroughStepIndex, walkthroughPlaying } =
        get();
      const currentGraphId = graphStack[graphStack.length - 1];
      const graph = document && currentGraphId ? document.graphs[currentGraphId] : null;
      const wt = graph?.walkthroughs?.find((w) => w.id === activeWalkthroughId);
      if (!wt) return;
      if (!walkthroughPlaying && walkthroughStepIndex >= wt.steps.length - 1) {
        set({
          walkthroughStepIndex: 0,
          walkthroughPlaying: true,
          focusedNodeId: wt.steps[0].nodeId,
        });
        return;
      }
      set({ walkthroughPlaying: !walkthroughPlaying });
    },
  };
});
