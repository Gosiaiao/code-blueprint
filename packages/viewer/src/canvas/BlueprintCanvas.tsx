import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useUpdateNodeInternals,
  type Connection,
  type Edge,
  type Node,
  type OnSelectionChangeParams,
} from "@xyflow/react";
import { CustomKindsModal } from "../components/CustomKindsModal";
import { ViewWalkthroughModal } from "../components/ViewWalkthroughModal";
import {
  CUSTOM_PORT_PREFIX,
  GROUP_PREFIX,
  NODE_WIDTH,
  computeGraphLayout,
  estimateNodeSize,
  type BlueprintNodeData,
} from "../layout/elkLayout";
import { useBlueprintStore } from "../store/useBlueprintStore";
import { BlueprintEdgeLine } from "./BlueprintEdgeLine";
import { BlueprintGroupBox } from "./BlueprintGroupBox";
import { BlueprintNodeCard } from "./BlueprintNodeCard";
import { CanvasToolbars } from "./CanvasToolbars";
import { ContextMenu } from "./ContextMenu";
import {
  buildCanvasContextMenuItems,
  type CanvasContextMenuState,
} from "./buildContextMenu";
import { useCanvasShortcuts } from "./useCanvasShortcuts";
import { useRoutedEdges } from "./useRoutedEdges";

const nodeTypes = {
  blueprintNode: BlueprintNodeCard,
  blueprintGroup: BlueprintGroupBox,
};

const edgeTypes = {
  blueprintEdge: BlueprintEdgeLine,
};

function parsePortId(handleId: string | null | undefined): string | undefined {
  if (!handleId) return undefined;
  return handleId.startsWith(CUSTOM_PORT_PREFIX)
    ? handleId.slice(CUSTOM_PORT_PREFIX.length)
    : undefined;
}

export function BlueprintCanvas() {
  const { fitView, setCenter, screenToFlowPosition } = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();

  const doc = useBlueprintStore((s) => s.document);
  const graphStack = useBlueprintStore((s) => s.graphStack);
  const theme = useBlueprintStore((s) => s.theme);
  const mode = useBlueprintStore((s) => s.mode);
  const showGroups = useBlueprintStore((s) => s.showGroups);
  const toggleShowGroups = useBlueprintStore((s) => s.toggleShowGroups);
  const showMiniMap = useBlueprintStore((s) => s.showMiniMap);
  const toggleMiniMap = useBlueprintStore((s) => s.toggleMiniMap);
  const visibleZLevels = useBlueprintStore((s) => s.visibleZLevels);
  const toggleZLevel = useBlueprintStore((s) => s.toggleZLevel);
  const edgeLabelMode = useBlueprintStore((s) => s.edgeLabelMode);
  const setEdgeLabelMode = useBlueprintStore((s) => s.setEdgeLabelMode);
  const xrayMode = useBlueprintStore((s) => s.xrayMode);
  const toggleXrayMode = useBlueprintStore((s) => s.toggleXrayMode);
  const savedPositions = useBlueprintStore((s) => s.savedPositions);
  const saveNodePosition = useBlueprintStore((s) => s.saveNodePosition);
  const saveGraphPositionsBulk = useBlueprintStore((s) => s.saveGraphPositionsBulk);
  const triggerRelayout = useBlueprintStore((s) => s.triggerRelayout);
  const layoutNonce = useBlueprintStore((s) => s.layoutNonce);
  const fitViewNonce = useBlueprintStore((s) => s.fitViewNonce);
  const selectedNodeId = useBlueprintStore((s) => s.selectedNodeId);
  const selectedEdgeId = useBlueprintStore((s) => s.selectedEdgeId);
  const focusedNodeId = useBlueprintStore((s) => s.focusedNodeId);
  const traceDepth = useBlueprintStore((s) => s.traceDepth);
  const activeViewId = useBlueprintStore((s) => s.activeViewId);
  const hiddenEdgeKinds = useBlueprintStore((s) => s.hiddenEdgeKinds);
  const activeWalkthroughId = useBlueprintStore((s) => s.activeWalkthroughId);
  const walkthroughStepIndex = useBlueprintStore((s) => s.walkthroughStepIndex);
  const selectNode = useBlueprintStore((s) => s.selectNode);
  const selectEdge = useBlueprintStore((s) => s.selectEdge);
  const drillInto = useBlueprintStore((s) => s.drillInto);
  const addNode = useBlueprintStore((s) => s.addNode);
  const addGroup = useBlueprintStore((s) => s.addGroup);
  const deleteGroup = useBlueprintStore((s) => s.deleteGroup);
  const assignNodeGroup = useBlueprintStore((s) => s.assignNodeGroup);
  const addPort = useBlueprintStore((s) => s.addPort);
  const addEdge = useBlueprintStore((s) => s.addEdge);
  const updateEdge = useBlueprintStore((s) => s.updateEdge);
  const deleteNode = useBlueprintStore((s) => s.deleteNode);
  const deleteNodesBulk = useBlueprintStore((s) => s.deleteNodesBulk);
  const copyNodes = useBlueprintStore((s) => s.copyNodes);
  const pasteNodes = useBlueprintStore((s) => s.pasteNodes);
  const duplicateNode = useBlueprintStore((s) => s.duplicateNode);
  const createAndBindSubgraph = useBlueprintStore((s) => s.createAndBindSubgraph);
  const deleteEdge = useBlueprintStore((s) => s.deleteEdge);
  const clipboard = useBlueprintStore((s) => s.clipboard);
  const kindsModalOpen = useBlueprintStore((s) => s.kindsModalOpen);
  const openKindsModal = useBlueprintStore((s) => s.openKindsModal);
  const closeKindsModal = useBlueprintStore((s) => s.closeKindsModal);
  const undo = useBlueprintStore((s) => s.undo);
  const redo = useBlueprintStore((s) => s.redo);
  const historyLen = useBlueprintStore((s) => s.history.length);
  const futureLen = useBlueprintStore((s) => s.future.length);

  const isEditMode = mode === "edit";

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [layouting, setLayouting] = useState(false);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [xrayKeyHeld, setXrayKeyHeld] = useState(false);
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);
  const lastFitNonceRef = useRef<number>(-1);
  const paneWrapRef = useRef<HTMLDivElement | null>(null);

  const isXrayActive = xrayMode || xrayKeyHeld;
  const currentGraphId = graphStack[graphStack.length - 1];
  const currentGraph = doc && currentGraphId ? doc.graphs[currentGraphId] : null;
  const docMeta = doc?.meta ?? null;
  const savedForGraph = useRef<Record<string, { x: number; y: number }>>({});
  savedForGraph.current = currentGraphId ? savedPositions[currentGraphId] ?? {} : {};

  useCanvasShortcuts({
    isEditMode,
    currentGraphId,
    selectedEdgeId,
    selectedNodeId,
    selectedNodeIds,
    setSelectedNodeIds,
    setXrayKeyHeld,
    undo,
    redo,
    copyNodes,
    pasteNodes,
    deleteNode,
    deleteNodesBulk,
    deleteEdge,
  });

  // Run ELK layout only when meta/currentGraph/layout flags change (not on file-content reloads).
  useEffect(() => {
    if (!docMeta || !currentGraph) {
      setNodes([]);
      setEdges([]);
      return;
    }

    let cancelled = false;
    setLayouting(true);
    const shouldFit = lastFitNonceRef.current !== fitViewNonce;

    computeGraphLayout({ meta: docMeta }, currentGraph, {
      showGroups,
      editMode: isEditMode,
      savedPositions: savedForGraph.current,
    })
      .then((res) => {
        if (cancelled) return;
        setNodes(res.nodes);
        setEdges(res.edges);
        setLayouting(false);

        const bpNodeIds = res.nodes.filter((n) => n.type === "blueprintNode").map((n) => n.id);
        requestAnimationFrame(() => {
          updateNodeInternals(bpNodeIds);
          if (shouldFit) {
            lastFitNonceRef.current = fitViewNonce;
            requestAnimationFrame(() => {
              fitView({ padding: 0.16, duration: 240 });
            });
          }
        });
      })
      .catch((err) => {
        console.error("ELK layout failed:", err);
        if (!cancelled) setLayouting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    docMeta,
    currentGraph,
    showGroups,
    isEditMode,
    layoutNonce,
    fitViewNonce,
    setNodes,
    setEdges,
    fitView,
    updateNodeInternals,
  ]);

  const activeWtInfo = useMemo(() => {
    if (!currentGraph || !activeWalkthroughId) return null;
    const wt = currentGraph.walkthroughs?.find((w) => w.id === activeWalkthroughId);
    if (!wt || wt.steps.length === 0) return null;
    const curr = wt.steps[walkthroughStepIndex] ?? wt.steps[0];
    const prev = walkthroughStepIndex > 0 ? wt.steps[walkthroughStepIndex - 1] : null;
    let activeEdgeId: string | null = null;
    if (curr.edgeId) {
      activeEdgeId = curr.edgeId;
    } else if (prev) {
      const match = currentGraph.edges.find(
        (e) => e.from === prev.nodeId && e.to === curr.nodeId
      );
      activeEdgeId = match?.id ?? null;
    }
    return { nodeId: curr.nodeId, edgeId: activeEdgeId };
  }, [currentGraph, activeWalkthroughId, walkthroughStepIndex]);

  useEffect(() => {
    if (!activeWtInfo || nodes.length === 0) return;
    const targetNode = nodes.find((n) => n.id === activeWtInfo.nodeId);
    if (!targetNode) return;
    const parent = targetNode.parentId
      ? nodes.find((n) => n.id === targetNode.parentId)
      : undefined;
    const d = targetNode.data as BlueprintNodeData;
    const est = estimateNodeSize(d.bpNode, isEditMode);
    const w = targetNode.measured?.width ?? est.width ?? NODE_WIDTH;
    const h = targetNode.measured?.height ?? est.height;
    const absX = (parent?.position.x ?? 0) + targetNode.position.x + w / 2;
    const absY = (parent?.position.y ?? 0) + targetNode.position.y + h / 2;
    setCenter(absX, absY, { zoom: 0.92, duration: 320 });
  }, [activeWtInfo?.nodeId, nodes, isEditMode, setCenter]);

  const { visibleNodeSet, allowedEdgeKinds, neighborSet, relatedEdgeSet } = useMemo(() => {
    const view = currentGraph?.views?.find((v) => v.id === activeViewId) ?? null;
    const vNodes = view?.nodeIds ? new Set(view.nodeIds) : null;
    const eKinds = view?.edgeKinds ? new Set(view.edgeKinds) : null;

    const neighbors = new Set<string>();
    const relEdges = new Set<string>();

    if (focusedNodeId && currentGraph) {
      neighbors.add(focusedNodeId);
      const activeEdges = currentGraph.edges.filter((e) => !hiddenEdgeKinds[e.kind ?? "call"]);

      if (traceDepth === "direct") {
        for (const edge of activeEdges) {
          if (edge.from === focusedNodeId || edge.to === focusedNodeId) {
            neighbors.add(edge.from);
            neighbors.add(edge.to);
            relEdges.add(edge.id);
          }
        }
      } else {
        const visitedUp = new Set<string>([focusedNodeId]);
        const qUp = [focusedNodeId];
        while (qUp.length > 0) {
          const curr = qUp.shift()!;
          for (const edge of activeEdges) {
            if (edge.to === curr) {
              relEdges.add(edge.id);
              neighbors.add(edge.from);
              if (!visitedUp.has(edge.from)) {
                visitedUp.add(edge.from);
                qUp.push(edge.from);
              }
            }
          }
        }

        const visitedDown = new Set<string>([focusedNodeId]);
        const qDown = [focusedNodeId];
        while (qDown.length > 0) {
          const curr = qDown.shift()!;
          for (const edge of activeEdges) {
            if (edge.from === curr) {
              relEdges.add(edge.id);
              neighbors.add(edge.to);
              if (!visitedDown.has(edge.to)) {
                visitedDown.add(edge.to);
                qDown.push(edge.to);
              }
            }
          }
        }
      }
    }

    return {
      visibleNodeSet: vNodes,
      allowedEdgeKinds: eKinds,
      neighborSet: neighbors,
      relatedEdgeSet: relEdges,
    };
  }, [currentGraph, activeViewId, focusedNodeId, traceDepth, hiddenEdgeKinds]);

  const styledNodes = useMemo(() => {
    return nodes.map((node) => {
      if (node.type !== "blueprintNode") return node;
      const d = node.data as BlueprintNodeData;
      const isSelected = node.id === selectedNodeId;
      const isWtCurr = activeWtInfo?.nodeId === node.id;
      const inView = !visibleNodeSet || visibleNodeSet.has(node.id);
      const inFocus = !focusedNodeId || neighborSet.has(node.id);
      const isRelated =
        Boolean(focusedNodeId) && !isSelected && !isWtCurr && neighborSet.has(node.id);
      const isDimmed = !inView || !inFocus;
      const targetZ = isSelected || isWtCurr ? 12 : 10;

      if (
        d.isSelected === isSelected &&
        d.isRelated === isRelated &&
        d.isDimmed === isDimmed &&
        d.isWalkthroughCurrent === isWtCurr &&
        node.zIndex === targetZ
      ) {
        return node;
      }

      return {
        ...node,
        zIndex: targetZ,
        data: {
          ...d,
          isSelected,
          isRelated,
          isDimmed,
          isWalkthroughCurrent: isWtCurr,
        } satisfies BlueprintNodeData,
      };
    });
  }, [nodes, selectedNodeId, focusedNodeId, visibleNodeSet, neighborSet, activeWtInfo]);

  const styledEdges = useRoutedEdges({
    nodes,
    edges,
    isEditMode,
    visibleZLevels,
    hiddenEdgeKinds,
    allowedEdgeKinds,
    visibleNodeSet,
    focusedNodeId,
    selectedEdgeId,
    relatedEdgeSet,
    hoveredEdgeId,
    activeWtEdgeId: activeWtInfo?.edgeId ?? null,
    edgeLabelMode,
    isXrayActive,
    theme,
  });

  const handleNodeClick = useCallback(
    (_evt: React.MouseEvent, node: Node) => {
      if (node.type !== "blueprintNode") return;
      selectNode(node.id);
    },
    [selectNode]
  );

  const handleNodeDoubleClick = useCallback(
    (_evt: React.MouseEvent, node: Node) => {
      if (node.type !== "blueprintNode") return;
      const d = node.data as BlueprintNodeData;
      if (d.bpNode.subgraphId) {
        drillInto(d.bpNode.subgraphId);
      }
    },
    [drillInto]
  );

  const handleNodeDragStop = useCallback(
    (_evt: React.MouseEvent | MouseEvent | TouchEvent, node: Node) => {
      if (!currentGraphId) return;
      if (isEditMode && node.type === "blueprintNode") {
        const currParent = node.parentId
          ? nodes.find((n) => n.id === node.parentId)
          : undefined;
        const absX = (currParent?.position.x ?? 0) + node.position.x;
        const absY = (currParent?.position.y ?? 0) + node.position.y;
        const d = node.data as BlueprintNodeData;
        const est = estimateNodeSize(d.bpNode, isEditMode);
        const w = node.measured?.width ?? est.width ?? NODE_WIDTH;
        const h = node.measured?.height ?? est.height;
        const cx = absX + w / 2;
        const cy = absY + h / 2;

        let matchedGroup: Node | undefined;
        for (const cand of nodes) {
          if (cand.type !== "blueprintGroup") continue;
          const gw =
            cand.measured?.width ??
            (typeof cand.style?.width === "number" ? cand.style.width : 360);
          const gh =
            cand.measured?.height ??
            (typeof cand.style?.height === "number" ? cand.style.height : 220);
          if (
            cx >= cand.position.x &&
            cx <= cand.position.x + gw &&
            cy >= cand.position.y &&
            cy <= cand.position.y + gh
          ) {
            matchedGroup = cand;
            break;
          }
        }

        const currGroupId = node.parentId?.startsWith(GROUP_PREFIX)
          ? node.parentId.slice(GROUP_PREFIX.length)
          : undefined;
        const targetGroupId = matchedGroup?.id.startsWith(GROUP_PREFIX)
          ? matchedGroup.id.slice(GROUP_PREFIX.length)
          : undefined;

        if (targetGroupId !== currGroupId) {
          const nextPos = matchedGroup
            ? { x: absX - matchedGroup.position.x, y: absY - matchedGroup.position.y }
            : { x: absX, y: absY };
          assignNodeGroup(currentGraphId, node.id, targetGroupId, nextPos);
          return;
        }
      }
      saveNodePosition(currentGraphId, node.id, node.position);
    },
    [currentGraphId, isEditMode, nodes, assignNodeGroup, saveNodePosition]
  );

  const snapshotCurrentPositions = useCallback(() => {
    if (!currentGraphId || nodes.length === 0) return;
    const bulk: Record<string, { x: number; y: number }> = {};
    for (const n of nodes) {
      bulk[n.id] = { x: n.position.x, y: n.position.y };
    }
    saveGraphPositionsBulk(currentGraphId, bulk);
  }, [currentGraphId, nodes, saveGraphPositionsBulk]);

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!isEditMode || !currentGraphId || !conn.source || !conn.target) return;
      snapshotCurrentPositions();
      const fromPortId = parsePortId(conn.sourceHandle);
      const toPortId = parsePortId(conn.targetHandle);
      const fromNode = currentGraph?.nodes.find((n) => n.id === conn.source);
      const toNode = currentGraph?.nodes.find((n) => n.id === conn.target);
      const inferredKind =
        fromNode?.ports?.find((p) => p.id === fromPortId)?.kind ??
        toNode?.ports?.find((p) => p.id === toPortId)?.kind ??
        "call";
      addEdge(currentGraphId, {
        from: conn.source,
        to: conn.target,
        fromPort: fromPortId,
        toPort: toPortId,
        kind: inferredKind,
      });
    },
    [isEditMode, currentGraphId, currentGraph, snapshotCurrentPositions, addEdge]
  );

  const handleReconnect = useCallback(
    (oldEdge: Edge, newConn: Connection) => {
      if (!isEditMode || !currentGraphId || !newConn.source || !newConn.target) return;
      snapshotCurrentPositions();
      updateEdge(currentGraphId, oldEdge.id, {
        from: newConn.source,
        to: newConn.target,
        fromPort: parsePortId(newConn.sourceHandle),
        toPort: parsePortId(newConn.targetHandle),
      });
    },
    [isEditMode, currentGraphId, snapshotCurrentPositions, updateEdge]
  );

  const handleEdgeClick = useCallback(
    (_evt: React.MouseEvent, edge: Edge) => {
      if (!isEditMode) return;
      selectEdge(edge.id);
    },
    [isEditMode, selectEdge]
  );

  const handleAddNodeAtCenter = useCallback(() => {
    if (!currentGraphId) return;
    snapshotCurrentPositions();
    const rect = paneWrapRef.current?.getBoundingClientRect();
    const center = rect
      ? screenToFlowPosition({ x: rect.left + rect.width * 0.38, y: rect.top + rect.height * 0.48 })
      : { x: 180, y: 140 };
    addNode(currentGraphId, {
      position: { x: center.x - NODE_WIDTH / 2, y: center.y - 70 },
      withDefaultPorts: true,
    });
  }, [currentGraphId, snapshotCurrentPositions, screenToFlowPosition, addNode]);

  const handleSelectionChange = useCallback((params: OnSelectionChangeParams) => {
    const bpIds = params.nodes.filter((n) => n.type === "blueprintNode").map((n) => n.id);
    setSelectedNodeIds(bpIds);
  }, []);

  const handleSelectionDragStop = useCallback(
    (_evt: React.MouseEvent, draggedNodes: Node[]) => {
      if (!currentGraphId || draggedNodes.length === 0) return;
      const bulk: Record<string, { x: number; y: number }> = {};
      for (const n of draggedNodes) {
        bulk[n.id] = { x: n.position.x, y: n.position.y };
      }
      saveGraphPositionsBulk(currentGraphId, bulk);
    },
    [currentGraphId, saveGraphPositionsBulk]
  );

  const handleAddGroup = useCallback(
    (anchorFlowPos?: { x: number; y: number }) => {
      if (!currentGraphId) return;
      snapshotCurrentPositions();
      const count = (currentGraph?.groups?.length ?? 0) + 1;
      const rect = paneWrapRef.current?.getBoundingClientRect();
      const center =
        anchorFlowPos ??
        (rect
          ? screenToFlowPosition({
              x: rect.left + rect.width * 0.42,
              y: rect.top + rect.height * 0.44,
            })
          : { x: 220, y: 180 });
      addGroup(currentGraphId, `新分组 ${count}`, "#ff7b00", {
        x: Math.round(center.x - 180),
        y: Math.round(center.y - 110),
      });
    },
    [currentGraphId, currentGraph?.groups?.length, snapshotCurrentPositions, screenToFlowPosition, addGroup]
  );

  const handleFitView = useCallback(() => {
    fitView({ padding: 0.16, duration: 220 });
  }, [fitView]);

  const contextMenuItems = useMemo(
    () =>
      buildCanvasContextMenuItems({
        contextMenu,
        currentGraphId,
        currentGraph,
        nodes,
        clipboard,
        screenToFlowPosition,
        snapshotCurrentPositions,
        addNode,
        handleAddGroup,
        deleteGroup,
        pasteNodes,
        fitView: handleFitView,
        copyNodes,
        duplicateNode,
        createAndBindSubgraph,
        drillInto,
        addPort,
        deleteNode,
        selectEdge,
        updateEdge,
        deleteEdge,
      }),
    [
      contextMenu,
      currentGraphId,
      currentGraph,
      nodes,
      clipboard,
      screenToFlowPosition,
      snapshotCurrentPositions,
      addNode,
      handleAddGroup,
      deleteGroup,
      pasteNodes,
      handleFitView,
      copyNodes,
      duplicateNode,
      createAndBindSubgraph,
      drillInto,
      addPort,
      deleteNode,
      selectEdge,
      updateEdge,
      deleteEdge,
    ]
  );

  const gridColor = theme === "dark" ? "rgba(242,240,235,0.085)" : "rgba(17,18,20,0.11)";
  const lineColor = theme === "dark" ? "rgba(242,240,235,0.032)" : "rgba(17,18,20,0.045)";

  const paneClasses = ["canvas-pane"];
  if (selectedNodeId || (isEditMode && selectedEdgeId)) paneClasses.push("has-inspector");
  if (isXrayActive) paneClasses.push("is-xray");
  if (isEditMode) paneClasses.push("is-edit-mode");

  return (
    <div className={paneClasses.join(" ")} ref={paneWrapRef}>
      <ReactFlow
        nodes={styledNodes}
        edges={styledEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesConnectable={isEditMode}
        edgesReconnectable={isEditMode}
        selectionKeyCode="Shift"
        multiSelectionKeyCode={["Control", "Meta"]}
        onSelectionChange={handleSelectionChange}
        onSelectionDragStop={handleSelectionDragStop}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={handleNodeClick}
        onNodeDoubleClick={handleNodeDoubleClick}
        onNodeDragStop={handleNodeDragStop}
        onConnect={handleConnect}
        onReconnect={handleReconnect}
        onEdgeClick={handleEdgeClick}
        onPaneContextMenu={(evt) => {
          if (!isEditMode) return;
          evt.preventDefault();
          setContextMenu({ kind: "pane", x: evt.clientX, y: evt.clientY });
        }}
        onNodeContextMenu={(evt, node) => {
          if (!isEditMode) return;
          if (node.type === "blueprintGroup") {
            evt.preventDefault();
            evt.stopPropagation();
            setContextMenu({ kind: "group", x: evt.clientX, y: evt.clientY, targetId: node.id });
            return;
          }
          if (node.type !== "blueprintNode") return;
          const targetEl = evt.target as HTMLElement | null;
          if (targetEl?.closest(".bp-handle, .bp-pin-label, .bp-ghost-pin, .bp-radial-anchor")) {
            return;
          }
          evt.preventDefault();
          setContextMenu({ kind: "node", x: evt.clientX, y: evt.clientY, targetId: node.id });
        }}
        onEdgeContextMenu={(evt, edge) => {
          if (!isEditMode) return;
          evt.preventDefault();
          setContextMenu({ kind: "edge", x: evt.clientX, y: evt.clientY, targetId: edge.id });
        }}
        onEdgeMouseEnter={(_evt, edge) => setHoveredEdgeId(edge.id)}
        onEdgeMouseLeave={() => setHoveredEdgeId(null)}
        onPaneClick={() => {
          selectNode(null);
          selectEdge(null);
          setContextMenu(null);
        }}
        minZoom={0.2}
        maxZoom={2}
        defaultEdgeOptions={{ type: "blueprintEdge" }}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          id="bp-lines"
          variant={BackgroundVariant.Lines}
          gap={96}
          size={1}
          color={lineColor}
        />
        <Background
          id="bp-dots"
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1.2}
          color={gridColor}
        />
        {showMiniMap && (
          <MiniMap
            pannable
            zoomable
            nodeColor={(n) => {
              if (n.type === "blueprintGroup") return "transparent";
              const d = n.data as BlueprintNodeData;
              if (d.isWalkthroughCurrent || d.isSelected) return "#ff7b00";
              return theme === "light" ? "#2d2f33" : "#4b4f57";
            }}
            nodeStrokeColor={(n) =>
              n.type === "blueprintGroup"
                ? theme === "light"
                  ? "rgba(17,18,20,0.35)"
                  : "rgba(242,240,235,0.28)"
                : "transparent"
            }
            maskColor={theme === "light" ? "rgba(231,229,225,0.68)" : "rgba(11,11,12,0.72)"}
          />
        )}
      </ReactFlow>

      <CanvasToolbars
        isEditMode={isEditMode}
        layouting={layouting}
        selectedNodeIdsCount={selectedNodeIds.length}
        historyLen={historyLen}
        futureLen={futureLen}
        showGroups={showGroups}
        showMiniMap={showMiniMap}
        visibleZLevels={visibleZLevels}
        edgeLabelMode={edgeLabelMode}
        isXrayActive={isXrayActive}
        onAddNode={handleAddNodeAtCenter}
        onAddGroup={() => handleAddGroup()}
        onOpenConfigModal={() => setShowConfigModal(true)}
        onOpenKindsModal={() => openKindsModal("edge")}
        onDeleteSelectedBulk={() => {
          if (!currentGraphId) return;
          deleteNodesBulk(currentGraphId, selectedNodeIds);
          setSelectedNodeIds([]);
        }}
        onUndo={undo}
        onRedo={redo}
        onRelayout={triggerRelayout}
        onFitView={handleFitView}
        onToggleGroups={toggleShowGroups}
        onToggleZLevel={toggleZLevel}
        onSetEdgeLabelMode={setEdgeLabelMode}
        onToggleXray={toggleXrayMode}
        onToggleMiniMap={toggleMiniMap}
      />

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItems}
          onClose={() => setContextMenu(null)}
        />
      )}

      {showConfigModal && currentGraphId && (
        <ViewWalkthroughModal
          graphId={currentGraphId}
          onClose={() => setShowConfigModal(false)}
        />
      )}

      {kindsModalOpen && <CustomKindsModal onClose={closeKindsModal} />}
    </div>
  );
}
