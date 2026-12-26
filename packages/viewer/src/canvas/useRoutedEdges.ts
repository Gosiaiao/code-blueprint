import { useMemo } from "react";
import { MarkerType, Position, type Edge, type Node } from "@xyflow/react";
import {
  NODE_WIDTH,
  estimateNodeSize,
  type BlueprintEdgeData,
  type BlueprintNodeData,
  type DynamicPin,
  type ZLevel,
} from "../layout/elkLayout";
import type { EdgeLabelMode, ThemeMode } from "../store/useBlueprintStore";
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

function sideToPosition(side: DynamicPin["side"]): Position {
  if (side === "left") return Position.Left;
  if (side === "right") return Position.Right;
  if (side === "top") return Position.Top;
  return Position.Bottom;
}

interface EdgeGeomEntry {
  clearPath: string;
  overCardPath: string;
  shadowPath: string;
  hitPath: string;
  labelPos: { x: number; y: number };
}

interface UseRoutedEdgesParams {
  nodes: Node[];
  edges: Edge[];
  isEditMode: boolean;
  visibleZLevels: Record<ZLevel, boolean>;
  hiddenEdgeKinds: Record<string, boolean>;
  allowedEdgeKinds: Set<string> | null;
  visibleNodeSet: Set<string> | null;
  focusedNodeId: string | null;
  selectedEdgeId: string | null;
  relatedEdgeSet: Set<string>;
  hoveredEdgeId: string | null;
  activeWtEdgeId: string | null;
  edgeLabelMode: EdgeLabelMode;
  isXrayActive: boolean;
  theme: ThemeMode;
}

/**
 * Two-tier memoized routing pipeline:
 * - Tier 1 computes all orthogonal ground paths, lane separation, 3D elevation,
 *   same-layer air-gap breaks, and card-clipping geometry. It does NOT depend on
 *   `hoveredEdgeId` or `focusedNodeId`, so hovering edges never triggers full geometry recomputation.
 * - Tier 2 applies highlight/dim/hover/selected states, zIndex layering, and
 *   collision resolution across currently visible edge labels.
 */
export function useRoutedEdges({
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
  activeWtEdgeId,
  edgeLabelMode,
  isXrayActive,
  theme,
}: UseRoutedEdgesParams): Edge[] {
  // Tier 1: expensive global geometry computation (stable across edge hovers)
  const baseRouted = useMemo(() => {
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

    const preparedBase = edges.map((edge) => {
      const d = edge.data as BlueprintEdgeData;
      const isSelected = edge.id === selectedEdgeId;
      const isWtEdge = activeWtEdgeId === edge.id;
      const hiddenByKind = Boolean(hiddenEdgeKinds[d.kind]) && !isWtEdge && !isSelected;
      const hiddenByZ = (!visibleZLevels[d.zLevel] && !isWtEdge && !isSelected) || hiddenByKind;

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

      return { edge, d, src, tgt, rawGroundPts, hiddenByZ };
    });

    const visibleForRouting = preparedBase.filter(
      (p) => !p.hiddenByZ && p.rawGroundPts.length >= 2
    );
    const laneSeparatedMap = separateCorridorLanes(
      visibleForRouting.map((p) => ({
        id: p.edge.id,
        points: p.rawGroundPts,
        zLevel: p.d.zLevel,
      })),
      14
    );

    const elevatedItems = visibleForRouting.map((p) => {
      const groundPts = laneSeparatedMap.get(p.edge.id) ?? p.rawGroundPts;
      const sourcePos = p.src ? p.src.pos : sideToPosition("right");
      const targetPos = p.tgt ? p.tgt.pos : sideToPosition("left");
      const elevatedRaw = buildElevatedOverpassPoints(groundPts, p.d.liftY, sourcePos, targetPos);
      const chamferR = p.d.zLevel === 1 ? 5 : 8;
      const renderPts = chamferPoints(elevatedRaw, chamferR);
      const basePriority =
        p.edge.id === selectedEdgeId || p.edge.id === activeWtEdgeId
          ? 10 + p.d.zLevel
          : p.d.zLevel;

      return { p, groundPts, elevatedRaw, renderPts, priority: basePriority };
    });

    const underpassMap = computeUnderpassPoints(
      elevatedItems.map((item) => ({
        id: item.p.edge.id,
        points: item.elevatedRaw,
        priority: item.priority,
        zLevel: item.p.d.zLevel,
      }))
    );

    const allCardRects = Array.from(nodeBounds.entries());
    const geomMap = new Map<string, EdgeGeomEntry>();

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
      const shadowPath = splitPolylineByObstacles(
        groundPts,
        obstacleRects,
        undefined,
        5,
        4
      ).clearPath;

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

    return { preparedBase, geomMap };
  }, [nodes, edges, isEditMode, visibleZLevels, hiddenEdgeKinds, activeWtEdgeId, selectedEdgeId]);

  // Tier 2: cheap visual state styling & visible label collision resolution
  return useMemo(() => {
    const { preparedBase, geomMap } = baseRouted;

    const styled = preparedBase.map((item) => {
      const { edge, d, hiddenByZ } = item;
      const kindOk = !allowedEdgeKinds || allowedEdgeKinds.has(d.kind);
      const viewNodesOk =
        !visibleNodeSet || (visibleNodeSet.has(edge.source) && visibleNodeSet.has(edge.target));
      const inFocus = !focusedNodeId || relatedEdgeSet.has(edge.id);

      const isSelected = edge.id === selectedEdgeId;
      const isHovered = edge.id === hoveredEdgeId;
      const isWtEdge = activeWtEdgeId === edge.id;
      const isHighlight =
        (Boolean(focusedNodeId) && relatedEdgeSet.has(edge.id)) || isWtEdge || isSelected;
      const isLifted = isHighlight || isHovered;
      const isDimmed =
        !kindOk ||
        !viewNodesOk ||
        (!inFocus && !isHovered && !isXrayActive && !isWtEdge && !isSelected);
      const showLabel =
        !hiddenByZ &&
        edgeLabelMode !== "off" &&
        (edgeLabelMode === "all" ? !isDimmed : isLifted);

      return { edge, d, hiddenByZ, isSelected, isHovered, isHighlight, isLifted, isDimmed, showLabel };
    });

    const visibleLabelItems = styled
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

    return styled.map((p) => {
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
    baseRouted,
    allowedEdgeKinds,
    visibleNodeSet,
    focusedNodeId,
    selectedEdgeId,
    relatedEdgeSet,
    hoveredEdgeId,
    activeWtEdgeId,
    edgeLabelMode,
    isXrayActive,
    theme,
  ]);
}
