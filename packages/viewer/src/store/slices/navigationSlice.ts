import type { StateCreator } from "zustand";
import type { InspectorTab, TraceDepth } from "../storeHelpers";
import type { BlueprintState } from "../useBlueprintStore";

export interface NavigationSlice {
  graphStack: string[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  focusedNodeId: string | null;
  traceDepth: TraceDepth;
  activeViewId: string | null;
  hiddenEdgeKinds: Record<string, boolean>;

  activeWalkthroughId: string | null;
  walkthroughStepIndex: number;
  walkthroughPlaying: boolean;

  drillInto: (subgraphId: string) => void;
  navigateBreadcrumb: (index: number) => void;
  goUp: () => void;
  selectNode: (nodeId: string | null, openTab?: InspectorTab) => void;
  jumpToNode: (graphId: string, nodeId: string, openTab?: InspectorTab) => void;
  selectEdge: (edgeId: string | null) => void;
  setTraceDepth: (depth: TraceDepth) => void;
  setActiveView: (viewId: string | null) => void;
  toggleEdgeKind: (kind: string) => void;

  startWalkthrough: (walkthroughId?: string) => void;
  stopWalkthrough: () => void;
  setWalkthroughStep: (stepIndex: number) => void;
  nextWalkthroughStep: () => void;
  prevWalkthroughStep: () => void;
  toggleWalkthroughPlaying: () => void;
}

export const createNavigationSlice: StateCreator<
  BlueprintState,
  [],
  [],
  NavigationSlice
> = (set, get) => ({
  graphStack: [],
  selectedNodeId: null,
  selectedEdgeId: null,
  focusedNodeId: null,
  traceDepth: "direct",
  activeViewId: null,
  hiddenEdgeKinds: {},

  activeWalkthroughId: null,
  walkthroughStepIndex: 0,
  walkthroughPlaying: false,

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
});
