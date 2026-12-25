import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  MarkerType,
  MiniMap,
  Position,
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
import { BlueprintEdgeLine } from "./BlueprintEdgeLine";
import { BlueprintGroupBox } from "./BlueprintGroupBox";
import { BlueprintNodeCard } from "./BlueprintNodeCard";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { CustomKindsModal } from "../components/CustomKindsModal";
import { ViewWalkthroughModal } from "../components/ViewWalkthroughModal";
import {
  buildElevatedOverpassPoints,
  buildOrthogonalPoints,
  chamferPoints,
  computeUnderpassPoints,
  findLabelPosition,
  resolveLabelCollisions,
  separateCorridorLanes,
  splitPolylineByObstacles,
  type Rect,
} from "./edgeGeometry";
import { IconFit, IconLayers, IconReset } from "../components/Icons";
import {
  CUSTOM_PORT_PREFIX,
  GROUP_PREFIX,
  NODE_WIDTH,
  computeGraphLayout,
  estimateNodeSize,
  type BlueprintEdgeData,
  type BlueprintNodeData,
  type DynamicPin,
  type ZLevel,
} from "../layout/elkLayout";
import {
  useBlueprintStore,
  type EdgeLabelMode,
} from "../store/useBlueprintStore";

const nodeTypes = {
  blueprintNode: BlueprintNodeCard,
  blueprintGroup: BlueprintGroupBox,
};

const edgeTypes = {
  blueprintEdge: BlueprintEdgeLine,
};

function sideToPosition(side: DynamicPin["side"]): Position {
  if (side === "left") return Position.Left;
  if (side === "right") return Position.Right;
  if (side === "top") return Position.Top;
  return Position.Bottom;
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
  const [contextMenu, setContextMenu] = useState<{
    kind: "pane" | "node" | "edge" | "group";
    x: number;
    y: number;
    targetId?: string;
  } | null>(null);
  const lastFitNonceRef = useRef<number>(-1);
  const paneWrapRef = useRef<HTMLDivElement | null>(null);

  const isXrayActive = xrayMode || xrayKeyHeld;

  const currentGraphId = graphStack[graphStack.length - 1];
  const currentGraph = doc && currentGraphId ? doc.graphs[currentGraphId] : null;
  const savedForGraph = useRef<Record<string, { x: number; y: number }>>({});
  savedForGraph.current = currentGraphId ? savedPositions[currentGraphId] ?? {} : {};

  // Keyboard shortcuts: X hold (X-RAY), Ctrl+Z/Y (Undo/Redo), Delete/Backspace (Edit mode)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === "z") {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
          return;
        }
        if (lower === "y") {
          e.preventDefault();
          redo();
          return;
        }
        if (isEditMode && currentGraphId && lower === "c") {
          const ids =
            selectedNodeIds.length > 0
              ? selectedNodeIds
              : selectedNodeId
                ? [selectedNodeId]
                : [];
          if (ids.length > 0) {
            e.preventDefault();
            copyNodes(currentGraphId, ids);
          }
          return;
        }
        if (isEditMode && currentGraphId && lower === "v") {
          e.preventDefault();
          pasteNodes(currentGraphId);
          return;
        }
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "x" || e.key === "X") {
        setXrayKeyHeld(true);
        return;
      }

      if (isEditMode && (e.key === "Delete" || e.key === "Backspace") && currentGraphId) {
        if (selectedNodeIds.length > 1) {
          e.preventDefault();
          deleteNodesBulk(currentGraphId, selectedNodeIds);
          setSelectedNodeIds([]);
        } else if (selectedEdgeId) {
          e.preventDefault();
          deleteEdge(currentGraphId, selectedEdgeId);
        } else if (selectedNodeId) {
          e.preventDefault();
          deleteNode(currentGraphId, selectedNodeId);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "x" || e.key === "X") setXrayKeyHeld(false);
    };
    const onBlur = () => setXrayKeyHeld(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    isEditMode,
    currentGraphId,
    selectedEdgeId,
    selectedNodeId,
    selectedNodeIds,
    undo,
    redo,
    copyNodes,
    pasteNodes,
    deleteNode,
    deleteNodesBulk,
    deleteEdge,
  ]);

  // Run ELK layout whenever graph, showGroups, editMode, document, or explicit relayout changes.
  // Camera fitView only runs when fitViewNonce advances, so editing never resets the user's viewport.
  useEffect(() => {
    if (!doc || !currentGraph) {
      setNodes([]);
      setEdges([]);
      return;
    }

    let cancelled = false;
    setLayouting(true);
    const shouldFit = lastFitNonceRef.current !== fitViewNonce;

    computeGraphLayout(doc, currentGraph, {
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
    doc,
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

  // Active walkthrough step info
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

  // Smoothly pan camera to the active walkthrough node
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
  }, [activeWtInfo?.nodeId, nodes, setCenter]);

  // Compute direct (1-layer) or full BFS chain focus & active view highlight sets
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
        // Upstream BFS (with visited set to prevent loop cycles from hanging)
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

        // Downstream BFS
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
      const isRelated = Boolean(focusedNodeId) && !isSelected && !isWtCurr && neighborSet.has(node.id);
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
  }, [
    nodes,
    selectedNodeId,
    focusedNodeId,
    visibleNodeSet,
    neighborSet,
    activeWtInfo,
  ]);

  const styledEdges = useMemo(() => {
    // 1. Absolute node bounds & dynamic pin coordinates
    const groupPosMap = new Map<string, { x: number; y: number }>();
    const nodeBounds = new Map<string, Rect>();
    const nodePinMap = new Map<string, Map<string, DynamicPin>>();

    for (const node of nodes) {
      if (node.type === "blueprintGroup") {
        groupPosMap.set(node.id, node.position);
      }
    }

    for (const node of nodes) {
      if (node.type !== "blueprintNode") continue;
      const d = node.data as BlueprintNodeData;
      const parentPos = node.parentId ? groupPosMap.get(node.parentId) : undefined;
      const est = estimateNodeSize(d.bpNode, isEditMode);
      const w = node.measured?.width ?? est.width ?? NODE_WIDTH;
      const h = node.measured?.height ?? est.height;
      nodeBounds.set(node.id, {
        x: (parentPos?.x ?? 0) + node.position.x,
        y: (parentPos?.y ?? 0) + node.position.y,
        w,
        h,
      });
      const pinLookup = new Map<string, DynamicPin>();
      for (const p of d.pins ?? []) {
        pinLookup.set(p.id, p);
      }
      nodePinMap.set(node.id, pinLookup);
    }

    const getPinCoord = (
      nodeId: string,
      handleId: string | null | undefined,
      isSource: boolean
    ): { x: number; y: number; pos: Position } | null => {
      const b = nodeBounds.get(nodeId);
      if (!b) return null;
      const pin = handleId ? nodePinMap.get(nodeId)?.get(handleId) : undefined;
      if (pin) {
        if (pin.side === "left") return { x: b.x, y: b.y + b.h * pin.ratio, pos: Position.Left };
        if (pin.side === "right") return { x: b.x + b.w, y: b.y + b.h * pin.ratio, pos: Position.Right };
        if (pin.side === "top") return { x: b.x + b.w * pin.ratio, y: b.y, pos: Position.Top };
        return { x: b.x + b.w * pin.ratio, y: b.y + b.h, pos: Position.Bottom };
      }
      return isSource
        ? { x: b.x + b.w, y: b.y + b.h * 0.54, pos: Position.Right }
        : { x: b.x, y: b.y + b.h * 0.54, pos: Position.Left };
    };

    // 2. Build base orthogonal ground polylines for visible edges
    const prepared = edges.map((edge) => {
      const d = edge.data as BlueprintEdgeData;
      const kindOk = !allowedEdgeKinds || allowedEdgeKinds.has(d.kind);
      const viewNodesOk =
        !visibleNodeSet || (visibleNodeSet.has(edge.source) && visibleNodeSet.has(edge.target));
      const inFocus = !focusedNodeId || relatedEdgeSet.has(edge.id);

      const isSelected = edge.id === selectedEdgeId;
      const isHovered = edge.id === hoveredEdgeId;
      const isWtEdge = activeWtInfo?.edgeId === edge.id;
      const isHighlight =
        (Boolean(focusedNodeId) && relatedEdgeSet.has(edge.id)) || isWtEdge || isSelected;
      const isLifted = isHighlight || isHovered;
      const hiddenByKind = Boolean(hiddenEdgeKinds[d.kind]) && !isWtEdge && !isSelected;
      const hiddenByZ = (!visibleZLevels[d.zLevel] && !isWtEdge && !isSelected) || hiddenByKind;
      const isDimmed =
        !kindOk || !viewNodesOk || (!inFocus && !isHovered && !isXrayActive && !isWtEdge && !isSelected);
      const showLabel =
        !hiddenByZ &&
        edgeLabelMode !== "off" &&
        (edgeLabelMode === "all" ? !isDimmed : isLifted);

      const src = getPinCoord(edge.source, edge.sourceHandle, true);
      const tgt = getPinCoord(edge.target, edge.targetHandle, false);
      const rawGroundPts =
        !hiddenByZ && src && tgt
          ? buildOrthogonalPoints({
              sourceX: src.x,
              sourceY: src.y,
              targetX: tgt.x,
              targetY: tgt.y,
              sourcePosition: src.pos,
              targetPosition: tgt.pos,
              handleRole: d.handleRole,
              routedPoints: d.routedPoints,
              loopLaneY: d.loopLaneY,
              parallelIndex: d.parallelIndex ?? 0,
              parallelCount: d.parallelCount ?? 1,
            })
          : [];

      return {
        edge,
        d,
        src,
        tgt,
        rawGroundPts,
        isSelected,
        isHovered,
        isHighlight,
        isLifted,
        hiddenByZ,
        isDimmed,
        showLabel,
      };
    });

    // 3. Separate parallel lanes inside shared corridors so lines never overlap
    const visibleForRouting = prepared.filter((p) => !p.hiddenByZ && p.rawGroundPts.length >= 2);
    const laneSeparatedMap = separateCorridorLanes(
      visibleForRouting.map((p) => ({
        id: p.edge.id,
        points: p.rawGroundPts,
        zLevel: p.d.zLevel,
      })),
      14
    );

    // 4. Elevate ALL edges (Z1: -6px, Z2: -15px, Z3: -24px) with 45-degree takeoff/landing ramps & chamfers
    const elevatedItems = visibleForRouting.map((p) => {
      const groundPts = laneSeparatedMap.get(p.edge.id) ?? p.rawGroundPts;
      const sourcePos = p.src ? p.src.pos : sideToPosition("right");
      const targetPos = p.tgt ? p.tgt.pos : sideToPosition("left");
      const elevatedRaw = buildElevatedOverpassPoints(groundPts, p.d.liftY, sourcePos, targetPos);
      const chamferR = p.d.zLevel === 1 ? 5 : 8;
      const renderPts = chamferPoints(elevatedRaw, chamferR);
      const priority = p.isLifted ? 10 + p.d.zLevel : p.d.zLevel;

      return { p, groundPts, elevatedRaw, renderPts, priority };
    });

    // 5. Same-layer air-gap breaks (cross-layer uses 3D perspective lift + shadow)
    const underpassMap = computeUnderpassPoints(
      elevatedItems
        .filter((item) => !item.p.isDimmed)
        .map((item) => ({
          id: item.p.edge.id,
          points: item.elevatedRaw,
          priority: item.priority,
          zLevel: item.p.d.zLevel,
        }))
    );

    // 6. Clip ALL elevated bridges crossing intermediate cards (auto-faded) & cast card-free ground shadows
    const allCardRects = Array.from(nodeBounds.entries());
    const geomMap = new Map<
      string,
      {
        clearPath: string;
        overCardPath: string;
        shadowPath: string;
        hitPath: string;
        labelPos: { x: number; y: number };
      }
    >();

    for (const item of elevatedItems) {
      const { p, groundPts, renderPts } = item;
      const obstacleRects = allCardRects
        .filter(([nodeId]) => nodeId !== p.edge.source && nodeId !== p.edge.target)
        .map(([, rect]) => rect);

      const split = splitPolylineByObstacles(
        renderPts,
        obstacleRects,
        underpassMap.get(p.edge.id),
        5,
        4
      );
      const shadowPath = splitPolylineByObstacles(groundPts, obstacleRects, undefined, 5, 4).clearPath;

      const labelPos = findLabelPosition(renderPts, {
        handleRole: p.d.handleRole,
        labelAlign: p.d.labelAlign,
        parallelIndex: p.d.parallelIndex ?? 0,
        parallelCount: p.d.parallelCount ?? 1,
        obstacles: allCardRects.map(([, rect]) => rect),
      });

      geomMap.set(p.edge.id, {
        clearPath: split.clearPath,
        overCardPath: split.overCardPath,
        shadowPath,
        hitPath: split.hitPath,
        labelPos,
      });
    }

    // 6b. Resolve collisions across currently visible edge labels (prioritizing lifted & higher-Z labels)
    const visibleLabelItems = prepared
      .filter((p) => p.showLabel && p.d.label && geomMap.has(p.edge.id))
      .map((p) => {
        const lp = geomMap.get(p.edge.id)!.labelPos;
        return {
          id: p.edge.id,
          x: lp.x,
          y: lp.y,
          text: p.d.label!,
          zLevel: p.d.zLevel,
          priority: p.isLifted ? 10 : p.d.zLevel,
        };
      });
    const resolvedLabelPos = resolveLabelCollisions(visibleLabelItems);

    // 7. Layer zIndex: all three overpass tiers float cleanly above cards (10) with over-card fade
    return prepared.map((p) => {
      const geom = geomMap.get(p.edge.id);
      const markerColor = theme === "light" ? p.d.colorLight : p.d.color;
      const edgeZ = p.isSelected
        ? 21
        : p.isLifted
          ? 20
          : p.d.zLevel === 1
            ? 13
            : p.d.zLevel === 2
              ? 15
              : 17;

      return {
        ...p.edge,
        hidden: p.hiddenByZ,
        zIndex: edgeZ,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: p.isSelected ? "#ff7b00" : markerColor,
        },
        data: {
          ...p.d,
          isHighlight: p.isHighlight,
          isSelected: p.isSelected,
          isHovered: p.isHovered,
          isDimmed: p.isDimmed,
          showLabel: p.showLabel,
          clearPath: geom?.clearPath,
          overCardPath: geom?.overCardPath,
          shadowPath: geom?.shadowPath,
          hitPath: geom?.hitPath,
          labelPos: resolvedLabelPos.get(p.edge.id) ?? geom?.labelPos,
        } satisfies BlueprintEdgeData,
      };
    });
  }, [
    nodes,
    edges,
    allowedEdgeKinds,
    visibleNodeSet,
    focusedNodeId,
    selectedEdgeId,
    relatedEdgeSet,
    hoveredEdgeId,
    visibleZLevels,
    hiddenEdgeKinds,
    activeWtInfo,
    edgeLabelMode,
    isXrayActive,
    theme,
  ]);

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

  const parsePortId = (handleId: string | null | undefined): string | undefined => {
    if (!handleId) return undefined;
    return handleId.startsWith(CUSTOM_PORT_PREFIX)
      ? handleId.slice(CUSTOM_PORT_PREFIX.length)
      : undefined;
  };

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

  const contextMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextMenu || !currentGraphId || !currentGraph) return [];
    const flowPos = screenToFlowPosition({ x: contextMenu.x, y: contextMenu.y });

    if (contextMenu.kind === "pane") {
      return [
        {
          label: "+ 在此处新建函数",
          onClick: () => {
            snapshotCurrentPositions();
            addNode(currentGraphId, {
              position: { x: flowPos.x - NODE_WIDTH / 2, y: flowPos.y - 50 },
              withDefaultPorts: true,
            });
          },
        },
        {
          label: "+ 新建分组框",
          onClick: () => handleAddGroup(flowPos),
        },
        {
          label: "粘贴节点",
          shortcut: "Ctrl+V",
          disabled: !clipboard || clipboard.nodes.length === 0,
          onClick: () => {
            snapshotCurrentPositions();
            pasteNodes(currentGraphId, undefined, { x: flowPos.x, y: flowPos.y });
          },
        },
        { label: "", separator: true },
        {
          label: "适应画布",
          onClick: () => fitView({ padding: 0.16, duration: 220 }),
        },
      ];
    }

    if (contextMenu.kind === "group" && contextMenu.targetId) {
      const rawGroupId = contextMenu.targetId.startsWith(GROUP_PREFIX)
        ? contextMenu.targetId.slice(GROUP_PREFIX.length)
        : contextMenu.targetId;
      const groupNode = nodes.find((n) => n.id === contextMenu.targetId);
      const relPos = groupNode
        ? {
            x: Math.round(flowPos.x - groupNode.position.x - NODE_WIDTH / 2),
            y: Math.round(flowPos.y - groupNode.position.y - 50),
          }
        : { x: 40, y: 64 };
      return [
        {
          label: "+ 在此分组新建函数",
          onClick: () => {
            snapshotCurrentPositions();
            addNode(currentGraphId, {
              groupId: rawGroupId,
              position: { x: Math.max(20, relPos.x), y: Math.max(52, relPos.y) },
              withDefaultPorts: true,
            });
          },
        },
        {
          label: "粘贴节点",
          shortcut: "Ctrl+V",
          disabled: !clipboard || clipboard.nodes.length === 0,
          onClick: () => {
            snapshotCurrentPositions();
            pasteNodes(currentGraphId, undefined, { x: flowPos.x, y: flowPos.y });
          },
        },
        { label: "", separator: true },
        {
          label: "删除分组框",
          danger: true,
          onClick: () => deleteGroup(currentGraphId, rawGroupId),
        },
      ];
    }

    if (contextMenu.kind === "node" && contextMenu.targetId) {
      const targetNode = currentGraph.nodes.find((n) => n.id === contextMenu.targetId);
      if (!targetNode) return [];
      return [
        {
          label: "复制节点",
          shortcut: "Ctrl+C",
          onClick: () => copyNodes(currentGraphId, [targetNode.id]),
        },
        {
          label: "克隆副本",
          onClick: () => {
            snapshotCurrentPositions();
            duplicateNode(currentGraphId, targetNode.id);
          },
        },
        {
          label: targetNode.subgraphId ? "进入子图" : "+ 新建并绑定子图",
          onClick: () => {
            if (targetNode.subgraphId) {
              drillInto(targetNode.subgraphId);
            } else {
              const sid = createAndBindSubgraph(currentGraphId, targetNode.id);
              if (sid) drillInto(sid);
            }
          },
        },
        { label: "", separator: true },
        {
          label: "+ 添加 IN 引脚",
          onClick: () =>
            addPort(currentGraphId, targetNode.id, {
              label: "in",
              direction: "in",
              side: "left",
              kind: "call",
            }),
        },
        {
          label: "+ 添加 OUT 引脚",
          onClick: () =>
            addPort(currentGraphId, targetNode.id, {
              label: "out",
              direction: "out",
              side: "right",
              kind: "call",
            }),
        },
        { label: "", separator: true },
        {
          label: "删除节点",
          shortcut: "Del",
          danger: true,
          onClick: () => deleteNode(currentGraphId, targetNode.id),
        },
      ];
    }

    if (contextMenu.kind === "edge" && contextMenu.targetId) {
      const targetEdge = currentGraph.edges.find((e) => e.id === contextMenu.targetId);
      if (!targetEdge) return [];
      return [
        {
          label: "编辑连线属性",
          onClick: () => selectEdge(targetEdge.id),
        },
        {
          label: "反转方向",
          onClick: () =>
            updateEdge(currentGraphId, targetEdge.id, {
              from: targetEdge.to,
              to: targetEdge.from,
              fromPort: targetEdge.toPort,
              toPort: targetEdge.fromPort,
            }),
        },
        { label: "", separator: true },
        {
          label: "删除连线",
          shortcut: "Del",
          danger: true,
          onClick: () => deleteEdge(currentGraphId, targetEdge.id),
        },
      ];
    }

    return [];
  }, [
    contextMenu,
    currentGraphId,
    currentGraph,
    nodes,
    screenToFlowPosition,
    snapshotCurrentPositions,
    addNode,
    handleAddGroup,
    deleteGroup,
    clipboard,
    pasteNodes,
    fitView,
    copyNodes,
    duplicateNode,
    createAndBindSubgraph,
    drillInto,
    addPort,
    deleteNode,
    selectEdge,
    updateEdge,
    deleteEdge,
  ]);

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
          if (targetEl?.closest(".bp-handle, .bp-pin-label, .bp-ghost-pin, .bp-radial-anchor")) return;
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

      {isEditMode && (
        <div className="edit-toolbar" role="toolbar" aria-label="编辑工具栏">
          <span className="edit-badge">EDIT</span>
          <button
            type="button"
            className="btn-ind is-accent"
            style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
            onClick={handleAddNodeAtCenter}
          >
            + 新建函数
          </button>
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 9px", fontSize: 11.5 }}
            onClick={() => handleAddGroup()}
          >
            + 分组
          </button>
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 9px", fontSize: 11.5 }}
            onClick={() => setShowConfigModal(true)}
          >
            视角 / 剧本
          </button>
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 9px", fontSize: 11.5 }}
            onClick={() => openKindsModal("edge")}
          >
            自定义类型
          </button>
          {selectedNodeIds.length > 1 && currentGraphId && (
            <button
              type="button"
              className="btn-ind is-danger"
              style={{ height: 28, padding: "0 9px", fontSize: 11.5 }}
              onClick={() => {
                deleteNodesBulk(currentGraphId, selectedNodeIds);
                setSelectedNodeIds([]);
              }}
            >
              批量删除 ({selectedNodeIds.length})
            </button>
          )}
          <span className="toolbar-sep" aria-hidden="true" />
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 8px", fontSize: 11.5 }}
            disabled={historyLen === 0}
            onClick={undo}
            title="撤销 (Ctrl+Z)"
          >
            撤销
          </button>
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 8px", fontSize: 11.5 }}
            disabled={futureLen === 0}
            onClick={redo}
            title="重做 (Ctrl+Y)"
          >
            重做
          </button>
          <span className="edit-hint">右键菜单 · 滑到边缘加引脚 · 右键引脚删 · Shift框选 · Ctrl+C/V</span>
        </div>
      )}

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

      <div className="canvas-toolbar">
        <button
          type="button"
          className="btn-ind"
          onClick={triggerRelayout}
          title="清除手动拖动坐标并重新执行 ELK 自动排版"
        >
          <IconReset />
          <span>{layouting ? "排版中..." : "重排布局"}</span>
        </button>
        <button
          type="button"
          className="btn-ind"
          onClick={() => fitView({ padding: 0.16, duration: 220 })}
          title="缩放并居中全部节点"
        >
          <IconFit />
          <span>适应画布</span>
        </button>
        <button
          type="button"
          className={`btn-ind${showGroups ? " is-active" : ""}`}
          onClick={toggleShowGroups}
          title="显示或隐藏 Comment Box 分组框"
        >
          <IconLayers />
          <span>分组框</span>
        </button>

        <span className="toolbar-sep" aria-hidden="true" />

        <div className="seg-group" role="group" aria-label="立体走线层开关">
          {(
            [
              [1, "Z1 低架"],
              [2, "Z2 中架"],
              [3, "Z3 高架"],
            ] as Array<[ZLevel, string]>
          ).map(([lvl, label]) => (
            <button
              key={lvl}
              type="button"
              className={`seg-btn z-toggle is-z${lvl}${visibleZLevels[lvl] ? " active" : ""}`}
              aria-pressed={visibleZLevels[lvl]}
              onClick={() => toggleZLevel(lvl)}
              title={`切换显示/隐藏 ${label} 层`}
            >
              <span className={`z-dot is-z${lvl}`} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <span className="toolbar-sep" aria-hidden="true" />

        <div className="seg-group" role="group" aria-label="连线文字模式">
          {(
            [
              ["focus", "聚焦显字"],
              ["all", "全部显字"],
              ["off", "隐藏"],
            ] as Array<[EdgeLabelMode, string]>
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`seg-btn${edgeLabelMode === mode ? " active" : ""}`}
              onClick={() => setEdgeLabelMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="toolbar-sep" aria-hidden="true" />

        <button
          type="button"
          className={`btn-ind${isXrayActive ? " is-accent" : ""}`}
          onClick={toggleXrayMode}
          title="透视模式：虚化前景函数块（也可按住 X 键瞬时透视）"
        >
          <span>X-RAY</span>
        </button>

        <button
          type="button"
          className={`btn-ind${showMiniMap ? " is-active" : ""}`}
          onClick={toggleMiniMap}
          title="显示或隐藏小地图"
        >
          <span>小地图</span>
        </button>
      </div>

      <div className="canvas-legend" aria-label="立体走线图例">
        <span className="legend-item">
          <span className="z-dot is-z1" />
          <span>Z1 低架(-6)</span>
        </span>
        <span className="legend-item">
          <span className="z-dot is-z2" />
          <span>Z2 中架(-15)</span>
        </span>
        <span className="legend-item">
          <span className="z-dot is-z3" />
          <span>Z3 高架(-24)</span>
        </span>
        <span className="legend-sep" aria-hidden="true" />
        <span className="legend-item">
          <span
            className="legend-swatch is-dashed"
            style={{ color: "var(--mute)", opacity: 0.45 }}
          />
          <span>跨卡自动虚化</span>
        </span>
      </div>
    </div>
  );
}
