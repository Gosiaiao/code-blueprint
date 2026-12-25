import {
  resolveEdgeStyle,
  resolveNodeStyle,
  type BlueprintDocument,
  type BlueprintGroup,
  type BlueprintNode,
  type NormalizedBlueprintGraph,
} from "@code-blueprint/schema";
import type { Edge, Node } from "@xyflow/react";
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js";
import {
  CARD_WIDTH,
  CUSTOM_PORT_PREFIX,
  buildCustomNodePins,
  computeCardGeometry,
  type ManagedPin,
  type PinZLevel,
} from "./pinManager";

const elk = new ELK();

export const NODE_WIDTH = CARD_WIDTH;
export const GROUP_PREFIX = "__group__:";
export { CUSTOM_PORT_PREFIX };

export type ZLevel = PinZLevel;
export type DynamicPin = ManagedPin;

export interface GroupBoxData extends Record<string, unknown> {
  group: BlueprintGroup;
  orderIndex: number;
  memberCount: number;
}

export interface BlueprintNodeData extends Record<string, unknown> {
  bpNode: BlueprintNode;
  accent: string;
  accentLight: string;
  kindTag: string;
  kindLabel: string;
  isSelected: boolean;
  isRelated: boolean;
  isDimmed: boolean;
  isWalkthroughCurrent?: boolean;
  hasSubgraph: boolean;
  pins: DynamicPin[];
}

export interface BlueprintEdgeData extends Record<string, unknown> {
  bpEdgeId: string;
  kind: string;
  color: string;
  colorLight: string;
  dashed: boolean;
  animated: boolean;
  handleRole: "main" | "event" | "loop";
  zLevel: ZLevel;
  liftY: number;
  label?: string;
  isHighlight: boolean;
  isSelected?: boolean;
  isHovered?: boolean;
  isDimmed: boolean;
  showLabel?: boolean;
  labelAlign?: "center" | "nearTarget" | "nearSource";
  parallelIndex?: number;
  parallelCount?: number;
  loopLaneY?: number;
  routedPoints?: Array<{ x: number; y: number }>;
  // Precomputed globally-consistent geometry for crisp rendering
  clearPath?: string;
  overCardPath?: string;
  shadowPath?: string;
  hitPath?: string;
  labelPos?: { x: number; y: number };
}

function collectElkEdgeSections(
  elkNode: ElkNode,
  offsetX: number,
  offsetY: number,
  outMap: Map<string, Array<{ x: number; y: number }>>
): void {
  if (elkNode.edges) {
    for (const edge of elkNode.edges) {
      const sec = edge.sections?.[0];
      if (!sec) continue;
      const pts: Array<{ x: number; y: number }> = [
        { x: sec.startPoint.x + offsetX, y: sec.startPoint.y + offsetY },
        ...(sec.bendPoints ?? []).map((p) => ({ x: p.x + offsetX, y: p.y + offsetY })),
        { x: sec.endPoint.x + offsetX, y: sec.endPoint.y + offsetY },
      ];
      outMap.set(edge.id, pts);
    }
  }
  if (elkNode.children) {
    for (const child of elkNode.children) {
      collectElkEdgeSections(
        child,
        offsetX + (child.x ?? 0),
        offsetY + (child.y ?? 0),
        outMap
      );
    }
  }
}

export function estimateNodeSize(
  node: BlueprintNode,
  editMode = false
): { width: number; height: number } {
  const geom = computeCardGeometry(node, editMode);
  return { width: geom.width, height: geom.totalHeight };
}

export interface LayoutOptions {
  showGroups: boolean;
  editMode?: boolean;
  savedPositions?: Record<string, { x: number; y: number }>;
  measuredSizes?: Record<string, { width: number; height: number }>;
}

function distributeRatio(idx: number, count: number, min: number, max: number, single: number): number {
  if (count <= 1) return single;
  return min + ((max - min) * idx) / (count - 1);
}

export async function computeGraphLayout(
  doc: Pick<BlueprintDocument, "meta">,
  graph: NormalizedBlueprintGraph,
  options: LayoutOptions
): Promise<{ nodes: Node[]; edges: Edge[] }> {
  const { showGroups, editMode = false, savedPositions = {}, measuredSizes = {} } = options;
  const groups = (graph.groups ?? []).slice().sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  const useGroups = showGroups && groups.length > 0;
  const groupSet = new Set(groups.map((g) => g.id));
  const groupOrderMap = new Map(groups.map((g, idx) => [g.id, idx]));
  const direction = graph.layoutDirection === "TB" ? "DOWN" : "RIGHT";

  const makeElkNode = (node: BlueprintNode): ElkNode => {
    const measured = measuredSizes[node.id];
    const est = estimateNodeSize(node, editMode);
    return {
      id: node.id,
      width: measured?.width ? Math.max(NODE_WIDTH, Math.round(measured.width)) : est.width,
      height: measured?.height ? Math.round(measured.height) : est.height,
    };
  };

  // Feed non-loop edges first so loop back-edges don't invert main left-to-right layers
  const layoutEdges: ElkExtendedEdge[] = [];
  for (const edge of graph.edges) {
    const style = resolveEdgeStyle(doc, edge.kind);
    if (style.handleRole === "loop") continue;
    layoutEdges.push({
      id: edge.id,
      sources: [edge.from],
      targets: [edge.to],
    });
  }

  let elkGraph: ElkNode;
  if (useGroups) {
    const groupedNodes = new Map<string, BlueprintNode[]>();
    const ungroupedNodes: BlueprintNode[] = [];

    for (const node of graph.nodes) {
      if (node.groupId && groupSet.has(node.groupId)) {
        const list = groupedNodes.get(node.groupId) ?? [];
        list.push(node);
        groupedNodes.set(node.groupId, list);
      } else {
        ungroupedNodes.push(node);
      }
    }

    const children: ElkNode[] = [];
    for (const group of groups) {
      const members = groupedNodes.get(group.id) ?? [];
      if (members.length === 0) {
        // Keep empty groups visible so newly created groups appear immediately
        children.push({
          id: `${GROUP_PREFIX}${group.id}`,
          width: group.size?.width ?? 360,
          height: group.size?.height ?? 220,
        });
        continue;
      }
      children.push({
        id: `${GROUP_PREFIX}${group.id}`,
        layoutOptions: {
          "elk.edgeRouting": "ORTHOGONAL",
          "elk.padding": "[top=54,left=30,bottom=38,right=30]",
          "elk.layered.spacing.nodeNodeBetweenLayers": "124",
          "elk.spacing.nodeNode": "44",
          "elk.spacing.edgeEdge": "18",
          "elk.spacing.edgeNode": "34",
        },
        children: members.map(makeElkNode),
      });
    }
    for (const node of ungroupedNodes) {
      children.push(makeElkNode(node));
    }

    elkGraph = {
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": direction,
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.aspectRatio": "1.6",
        "elk.hierarchyHandling": "INCLUDE_CHILDREN",
        "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
        "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
        "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
        "elk.layered.spacing.nodeNodeBetweenLayers": "164",
        "elk.spacing.nodeNode": "50",
        "elk.spacing.edgeEdge": "18",
        "elk.layered.spacing.edgeEdgeBetweenLayers": "18",
        "elk.spacing.edgeNode": "38",
        "elk.layered.spacing.edgeNodeBetweenLayers": "40",
        "elk.spacing.componentComponent": "68",
        "elk.padding": "[top=36,left=28,bottom=36,right=28]",
      },
      children,
      edges: layoutEdges,
    };
  } else {
    elkGraph = {
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": direction,
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.aspectRatio": "1.6",
        "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
        "elk.layered.spacing.nodeNodeBetweenLayers": "164",
        "elk.spacing.nodeNode": "50",
        "elk.spacing.edgeEdge": "18",
        "elk.layered.spacing.edgeEdgeBetweenLayers": "18",
        "elk.spacing.edgeNode": "38",
        "elk.layered.spacing.edgeNodeBetweenLayers": "40",
        "elk.padding": "[top=36,left=28,bottom=36,right=28]",
      },
      children: graph.nodes.map(makeElkNode),
      edges: layoutEdges,
    };
  }

  const laidOut = await elk.layout(elkGraph);
  const elkEdgeRoutes = new Map<string, Array<{ x: number; y: number }>>();
  collectElkEdgeSections(laidOut, 0, 0, elkEdgeRoutes);

  const rfNodes: Node[] = [];
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const groupMap = new Map(groups.map((g, idx) => [g.id, { group: g, orderIndex: idx + 1 }]));

  const buildRfNode = (elkNode: ElkNode, parentGroupKey?: string): Node => {
    const bpNode = nodeMap.get(elkNode.id)!;
    const style = resolveNodeStyle(doc, bpNode.kind);
    const saved = savedPositions[bpNode.id];
    const fallbackPos = bpNode.position ?? { x: elkNode.x ?? 0, y: elkNode.y ?? 0 };
    const pos = saved ?? fallbackPos;

    return {
      id: bpNode.id,
      type: "blueprintNode",
      position: { x: pos.x, y: pos.y },
      parentId: parentGroupKey,
      zIndex: 10,
      data: {
        bpNode,
        accent: style.accent,
        accentLight: style.accentLight ?? style.accent,
        kindTag: style.tag,
        kindLabel: style.label,
        isSelected: false,
        isRelated: false,
        isDimmed: false,
        hasSubgraph: Boolean(bpNode.subgraphId),
        pins: [],
      } satisfies BlueprintNodeData,
    };
  };

  if (useGroups) {
    const childRfNodes: Node[] = [];
    for (const item of laidOut.children ?? []) {
      if (item.id.startsWith(GROUP_PREFIX)) {
        const rawGroupId = item.id.slice(GROUP_PREFIX.length);
        const info = groupMap.get(rawGroupId);
        if (!info) continue;
        const saved = savedPositions[item.id];
        const memberCount = (item.children ?? []).filter((sub) => nodeMap.has(sub.id)).length;
        rfNodes.push({
          id: item.id,
          type: "blueprintGroup",
          position: saved ?? { x: item.x ?? 0, y: item.y ?? 0 },
          style: {
            width: info.group.size?.width ?? Math.max(300, Math.round(item.width ?? 360)),
            height: info.group.size?.height ?? Math.max(150, Math.round(item.height ?? 220)),
          },
          dragHandle: ".bp-group-header",
          selectable: editMode,
          zIndex: 0,
          data: {
            group: info.group,
            orderIndex: info.orderIndex,
            memberCount,
          } satisfies GroupBoxData,
        });

        for (const sub of item.children ?? []) {
          if (nodeMap.has(sub.id)) {
            childRfNodes.push(buildRfNode(sub, item.id));
          }
        }
      } else if (nodeMap.has(item.id)) {
        childRfNodes.push(buildRfNode(item));
      }
    }
    rfNodes.push(...childRfNodes);
  } else {
    for (const item of laidOut.children ?? []) {
      if (nodeMap.has(item.id)) {
        rfNodes.push(buildRfNode(item));
      }
    }
  }

  // Compute absolute bounding boxes of all placed nodes & groups
  interface AbsRect {
    x: number;
    y: number;
    width: number;
    height: number;
    cx: number;
    cy: number;
  }

  const groupRects = new Map<string, { x: number; y: number; width: number; height: number }>();
  const nodeAbsRects = new Map<string, AbsRect>();

  for (const n of rfNodes) {
    if (n.type === "blueprintGroup") {
      const w = typeof n.style?.width === "number" ? n.style.width : 320;
      const h = typeof n.style?.height === "number" ? n.style.height : 180;
      groupRects.set(n.id, { x: n.position.x, y: n.position.y, width: w, height: h });
    }
  }

  for (const n of rfNodes) {
    if (n.type !== "blueprintNode") continue;
    const bpNode = nodeMap.get(n.id);
    const est = bpNode ? estimateNodeSize(bpNode) : { width: NODE_WIDTH, height: 120 };
    const measured = measuredSizes[n.id];
    const w = measured?.width ? Math.max(NODE_WIDTH, Math.round(measured.width)) : est.width;
    const h = measured?.height ? Math.round(measured.height) : est.height;
    const parent = n.parentId ? groupRects.get(n.parentId) : undefined;
    const x = (parent?.x ?? 0) + n.position.x;
    const y = (parent?.y ?? 0) + n.position.y;
    nodeAbsRects.set(n.id, { x, y, width: w, height: h, cx: x + w / 2, cy: y + h / 2 });
  }

  // Assign semantic elevated Z-level to ALL edges (full-3D orthogonal overpass):
  // Z1 (-6px):  same-group short calls (low overpass)
  // Z2 (-15px): cross-group regular calls, event, data, async (mid overpass)
  // Z3 (-24px): loop back-edges or ultra-long cross-group spans (>=2 groups & >650px) (high overpass)
  const edgeZMap = new Map<string, ZLevel>();
  for (const edge of graph.edges) {
    const style = resolveEdgeStyle(doc, edge.kind);
    const kindKey = edge.kind ?? "call";
    const fromNode = nodeMap.get(edge.from);
    const toNode = nodeMap.get(edge.to);
    const sRect = nodeAbsRects.get(edge.from);
    const tRect = nodeAbsRects.get(edge.to);
    const sameGroup = Boolean(fromNode?.groupId && fromNode.groupId === toNode?.groupId);
    const gFrom = fromNode?.groupId ? groupOrderMap.get(fromNode.groupId) : undefined;
    const gTo = toNode?.groupId ? groupOrderMap.get(toNode.groupId) : undefined;
    const groupSpan = gFrom !== undefined && gTo !== undefined ? Math.abs(gTo - gFrom) : sameGroup ? 0 : 1;
    const horizSpan = sRect && tRect ? Math.abs(tRect.cx - sRect.cx) : 0;

    let zLevel: ZLevel = 1;
    if (style.handleRole === "loop" || (groupSpan >= 2 && horizSpan > 650)) {
      zLevel = 3;
    } else if (!sameGroup || kindKey !== "call") {
      zLevel = 2;
    } else {
      zLevel = 1;
    }
    edgeZMap.set(edge.id, zLevel);
  }

  // Dynamic multi-pin assignment (explicit UE-style custom ports take precedence over auto-sorted pins)
  const nodePinsMap = new Map<string, DynamicPin[]>();
  const customPortLookup = new Map<string, Map<string, { handleId: string; type: "source" | "target" }>>();
  const sourceHandleMap = new Map<string, string>();
  const targetHandleMap = new Map<string, string>();

  for (const bpNode of graph.nodes) {
    if (!bpNode.ports || bpNode.ports.length === 0) continue;
    const built = buildCustomNodePins(doc, bpNode, editMode);
    nodePinsMap.set(bpNode.id, built.pins);
    customPortLookup.set(bpNode.id, built.lookup);
  }

  interface PinRequest {
    edgeId: string;
    peerX: number;
    peerY: number;
    type: "source" | "target";
    role: "main" | "event" | "loop";
    zLevel: ZLevel;
  }

  const pinBuckets = new Map<string, PinRequest[]>();
  const bucketKey = (nodeId: string, side: DynamicPin["side"]) => `${nodeId}::${side}`;
  const pushPinReq = (nodeId: string, side: DynamicPin["side"], req: PinRequest) => {
    const key = bucketKey(nodeId, side);
    const list = pinBuckets.get(key) ?? [];
    list.push(req);
    pinBuckets.set(key, list);
  };

  for (const edge of graph.edges) {
    const style = resolveEdgeStyle(doc, edge.kind);
    const zLevel = edgeZMap.get(edge.id) ?? 1;
    const sRect = nodeAbsRects.get(edge.from);
    const tRect = nodeAbsRects.get(edge.to);
    const sx = sRect?.cx ?? 0;
    const sy = sRect?.cy ?? 0;
    const tx = tRect?.cx ?? 0;
    const ty = tRect?.cy ?? 0;

    // Source side: use explicit custom port when defined on source node
    const fromLookup = customPortLookup.get(edge.from);
    if (fromLookup) {
      const explicit = edge.fromPort ? fromLookup.get(edge.fromPort) : undefined;
      if (explicit) {
        sourceHandleMap.set(edge.id, explicit.handleId);
      } else {
        const fallback = Array.from(fromLookup.values()).find((v) => v.type === "source");
        if (fallback) {
          sourceHandleMap.set(edge.id, fallback.handleId);
        }
      }
    } else {
      const srcSide: DynamicPin["side"] =
        style.handleRole === "event"
          ? "top"
          : style.handleRole === "loop"
            ? "bottom"
            : "right";
      pushPinReq(edge.from, srcSide, {
        edgeId: edge.id,
        peerX: tx,
        peerY: ty,
        type: "source",
        role: style.handleRole,
        zLevel,
      });
    }

    // Target side: use explicit custom port when defined on target node
    const toLookup = customPortLookup.get(edge.to);
    if (toLookup) {
      const explicit = edge.toPort ? toLookup.get(edge.toPort) : undefined;
      if (explicit) {
        targetHandleMap.set(edge.id, explicit.handleId);
      } else {
        const fallback = Array.from(toLookup.values()).find((v) => v.type === "target");
        if (fallback) {
          targetHandleMap.set(edge.id, fallback.handleId);
        }
      }
    } else {
      const tgtSide: DynamicPin["side"] =
        style.handleRole === "event"
          ? "top"
          : style.handleRole === "loop"
            ? "bottom"
            : "left";
      pushPinReq(edge.to, tgtSide, {
        edgeId: edge.id,
        peerX: sx,
        peerY: sy,
        type: "target",
        role: style.handleRole,
        zLevel,
      });
    }
  }

  for (const [key, reqs] of pinBuckets.entries()) {
    const [nodeId, side] = key.split("::") as [string, DynamicPin["side"]];
    const isVertEdge = side === "left" || side === "right";
    // Sort by opposite node coordinate to minimize crossings leaving the card
    reqs.sort((a, b) =>
      isVertEdge
        ? a.peerY - b.peerY || a.peerX - b.peerX || a.edgeId.localeCompare(b.edgeId)
        : a.peerX - b.peerX || a.peerY - b.peerY || a.edgeId.localeCompare(b.edgeId)
    );

    const existing = nodePinsMap.get(nodeId) ?? [];
    reqs.forEach((req, idx) => {
      const id = `${req.type === "source" ? "out" : "in"}-${side}-${idx}`;
      const ratio = isVertEdge
        ? distributeRatio(idx, reqs.length, 0.28, 0.80, 0.54)
        : distributeRatio(idx, reqs.length, 0.22, 0.78, 0.50);
      existing.push({
        id,
        type: req.type,
        side,
        ratio,
        role: req.role,
        zLevel: req.zLevel,
      });
      if (req.type === "source") {
        sourceHandleMap.set(req.edgeId, id);
      } else {
        targetHandleMap.set(req.edgeId, id);
      }
    });
    nodePinsMap.set(nodeId, existing);
  }

  // In Edit mode, guarantee every node without explicit ports has at least one IN and OUT handle
  if (editMode) {
    for (const bpNode of graph.nodes) {
      if (customPortLookup.has(bpNode.id)) continue;
      const existing = nodePinsMap.get(bpNode.id) ?? [];
      if (!existing.some((p) => p.type === "target")) {
        existing.push({
          id: "in-left-edit",
          type: "target",
          side: "left",
          ratio: 0.54,
          role: "main",
          zLevel: 1,
        });
      }
      if (!existing.some((p) => p.type === "source")) {
        existing.push({
          id: "out-right-edit",
          type: "source",
          side: "right",
          ratio: 0.54,
          role: "main",
          zLevel: 1,
        });
      }
      nodePinsMap.set(bpNode.id, existing);
    }
  }

  // Write computed dynamic pins back onto node data
  for (const n of rfNodes) {
    if (n.type !== "blueprintNode") continue;
    const d = n.data as BlueprintNodeData;
    d.pins = nodePinsMap.get(n.id) ?? [];
  }

  // Degree counts & parallel edge grouping
  const outDegree = new Map<string, number>();
  const inDegree = new Map<string, number>();
  const parallelMap = new Map<string, string[]>();

  for (const edge of graph.edges) {
    const style = resolveEdgeStyle(doc, edge.kind);
    if (style.handleRole !== "loop") {
      outDegree.set(edge.from, (outDegree.get(edge.from) ?? 0) + 1);
      inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    }
    const pairKey = `${edge.from}=>${edge.to}`;
    const list = parallelMap.get(pairKey) ?? [];
    list.push(edge.id);
    parallelMap.set(pairKey, list);
  }

  // Allocate obstacle-free horizontal return lanes for loop edges
  const loopEdgeItems = graph.edges
    .filter((edge) => resolveEdgeStyle(doc, edge.kind).handleRole === "loop")
    .map((edge) => {
      const sRect = nodeAbsRects.get(edge.from);
      const tRect = nodeAbsRects.get(edge.to);
      const minX = Math.min(sRect?.x ?? 0, tRect?.x ?? 0) - 24;
      const maxX =
        Math.max(
          (sRect?.x ?? 0) + (sRect?.width ?? NODE_WIDTH),
          (tRect?.x ?? 0) + (tRect?.width ?? NODE_WIDTH)
        ) + 24;
      const minTop = Math.min(sRect?.y ?? 0, tRect?.y ?? 0) - 20;
      let obstacleMaxY = Math.max(
        (sRect?.y ?? 0) + (sRect?.height ?? 120),
        (tRect?.y ?? 0) + (tRect?.height ?? 120)
      );

      for (const rect of nodeAbsRects.values()) {
        if (rect.x < maxX && rect.x + rect.width > minX && rect.y >= minTop) {
          obstacleMaxY = Math.max(obstacleMaxY, rect.y + rect.height);
        }
      }
      for (const rect of groupRects.values()) {
        if (rect.x < maxX && rect.x + rect.width > minX && rect.y >= minTop) {
          obstacleMaxY = Math.max(obstacleMaxY, rect.y + rect.height);
        }
      }

      return { id: edge.id, minX, obstacleMaxY };
    })
    .sort((a, b) => a.minX - b.minX);

  const loopLaneMap = new Map<string, number>();
  loopEdgeItems.forEach((item, laneIdx) => {
    loopLaneMap.set(item.id, Math.round(item.obstacleMaxY + 46 + laneIdx * 36));
  });

  const rfEdges: Edge[] = graph.edges.map((edge) => {
    const style = resolveEdgeStyle(doc, edge.kind);
    const kindKey = edge.kind ?? "call";
    const zLevel = edgeZMap.get(edge.id) ?? 1;
    const liftY = zLevel === 3 ? 24 : zLevel === 2 ? 15 : 6;

    const pairList = parallelMap.get(`${edge.from}=>${edge.to}`) ?? [edge.id];
    const parallelIndex = Math.max(0, pairList.indexOf(edge.id));
    const parallelCount = pairList.length;

    let labelAlign: "center" | "nearTarget" | "nearSource" = "center";
    if (style.handleRole !== "loop") {
      const fromOut = outDegree.get(edge.from) ?? 0;
      const toIn = inDegree.get(edge.to) ?? 0;
      if (fromOut > 1 && toIn === 1) {
        labelAlign = "nearTarget";
      } else if (toIn > 1 && fromOut === 1) {
        labelAlign = "nearSource";
      }
    }

    const fromNode = nodeMap.get(edge.from);
    const toNode = nodeMap.get(edge.to);
    const fromParentMoved = fromNode?.groupId
      ? Boolean(savedPositions[`${GROUP_PREFIX}${fromNode.groupId}`])
      : false;
    const toParentMoved = toNode?.groupId
      ? Boolean(savedPositions[`${GROUP_PREFIX}${toNode.groupId}`])
      : false;
    const endpointsMoved =
      Boolean(savedPositions[edge.from]) ||
      Boolean(savedPositions[edge.to]) ||
      fromParentMoved ||
      toParentMoved;

    return {
      id: edge.id,
      source: edge.from,
      target: edge.to,
      sourceHandle: sourceHandleMap.get(edge.id),
      targetHandle: targetHandleMap.get(edge.id),
      type: "blueprintEdge",
      zIndex: zLevel === 1 ? 13 : zLevel === 2 ? 15 : 17,
      data: {
        bpEdgeId: edge.id,
        kind: kindKey,
        color: style.color,
        colorLight: style.colorLight ?? style.color,
        dashed: edge.dashed ?? Boolean(style.dashed),
        animated: Boolean(style.animated),
        handleRole: style.handleRole,
        zLevel,
        liftY,
        label: edge.label,
        isHighlight: false,
        isHovered: false,
        isDimmed: false,
        showLabel: false,
        labelAlign,
        parallelIndex,
        parallelCount,
        loopLaneY: loopLaneMap.get(edge.id),
        routedPoints: endpointsMoved ? undefined : elkEdgeRoutes.get(edge.id),
      } satisfies BlueprintEdgeData,
    };
  });

  return { nodes: rfNodes, edges: rfEdges };
}
