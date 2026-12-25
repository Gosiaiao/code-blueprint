import {
  resolveEdgeStyle,
  type BlueprintDocument,
  type BlueprintNode,
  type BlueprintPort,
  type NormalizedBlueprintGraph,
  type PortSide,
} from "@code-blueprint/schema";

export const CARD_WIDTH = 272;
export const SLOT_PITCH_Y = 24;
export const SLOT_BAND_TOP_PAD = 10;
export const SLOT_BAND_BOTTOM_PAD = 12;
export const EDIT_TRAIL_SLOT_H = 18;
export const CUSTOM_PORT_PREFIX = "port:";

export type PinZLevel = 1 | 2 | 3;

export interface ManagedPin {
  id: string;
  type: "source" | "target";
  side: PortSide;
  ratio: number; // 0..1 along that side
  role: "main" | "event" | "loop";
  zLevel: PinZLevel;
  label?: string;
  isCustom?: boolean;
  accentColor?: string;
  accentColorLight?: string;
}

export interface CardGeometry {
  width: number;
  baseHeight: number;
  pinBandHeight: number;
  totalHeight: number;
  hasCustomPorts: boolean;
  leftCount: number;
  rightCount: number;
}

export interface EdgeFollowHit {
  side: PortSide;
  ratio: number;
}

export function getPortSide(port: Pick<BlueprintPort, "side" | "direction">): PortSide {
  return port.side ?? (port.direction === "in" ? "left" : "right");
}

function makeUniquePortId(used: Set<string>, prefix: string): string {
  let idx = 1;
  while (used.has(`${prefix}_${idx}`)) {
    idx += 1;
  }
  const id = `${prefix}_${idx}`;
  used.add(id);
  return id;
}

/**
 * Single source of truth for card dimensions and custom pin band geometry.
 */
export function computeCardGeometry(node: BlueprintNode, editMode = false): CardGeometry {
  const shortLines = Math.max(1, Math.min(2, Math.ceil((node.short?.length || 0) / 18)));
  const hasFooter =
    Boolean(node.reads?.length) ||
    Boolean(node.writes?.length) ||
    Boolean(node.source?.lineRange);
  const baseHeight = Math.max(
    98,
    Math.min(148, 36 + 18 + shortLines * 18 + (hasFooter ? 32 : 10))
  );

  const ports = node.ports ?? [];
  const hasCustomPorts = ports.length > 0;
  let leftCount = 0;
  let rightCount = 0;
  for (const p of ports) {
    const side = getPortSide(p);
    if (side === "left") leftCount += 1;
    if (side === "right") rightCount += 1;
  }

  const maxVert = Math.max(leftCount, rightCount);
  const pinBandHeight = hasCustomPorts
    ? Math.max(
        38,
        maxVert * SLOT_PITCH_Y +
          SLOT_BAND_TOP_PAD +
          SLOT_BAND_BOTTOM_PAD +
          (editMode ? EDIT_TRAIL_SLOT_H : 0)
      )
    : 0;

  return {
    width: CARD_WIDTH,
    baseHeight,
    pinBandHeight,
    totalHeight: baseHeight + pinBandHeight,
    hasCustomPorts,
    leftCount,
    rightCount,
  };
}

/**
 * Compute strictly uniform sequential slot ratio (0..1) along `side`.
 * Left/Right pins always maintain exact `SLOT_PITCH_Y` (24px) spacing.
 */
export function computeSlotRatio(
  side: PortSide,
  slotIndex: number,
  slotCount: number,
  geom: CardGeometry
): number {
  if (side === "left" || side === "right") {
    const y =
      geom.baseHeight + SLOT_BAND_TOP_PAD + slotIndex * SLOT_PITCH_Y + SLOT_PITCH_Y / 2;
    return Number(Math.max(0.08, Math.min(0.96, y / geom.totalHeight)).toFixed(4));
  }
  if (slotCount <= 1) return 0.5;
  return Number((0.16 + (0.68 * slotIndex) / (slotCount - 1)).toFixed(4));
}

/**
 * Build rendered custom pins + handle lookup map for a node using uniform sequential slots.
 */
export function buildCustomNodePins(
  doc: Pick<BlueprintDocument, "meta">,
  bpNode: BlueprintNode,
  editMode = false
): {
  pins: ManagedPin[];
  lookup: Map<string, { handleId: string; type: "source" | "target" }>;
} {
  const ports = bpNode.ports ?? [];
  const pins: ManagedPin[] = [];
  const lookup = new Map<string, { handleId: string; type: "source" | "target" }>();
  if (ports.length === 0) return { pins, lookup };

  const bySide = new Map<PortSide, BlueprintPort[]>();
  for (const port of ports) {
    const side = getPortSide(port);
    const list = bySide.get(side) ?? [];
    list.push(port);
    bySide.set(side, list);
  }

  const geom = computeCardGeometry(bpNode, editMode);
  for (const [side, portsOnSide] of bySide.entries()) {
    portsOnSide.forEach((port, idx) => {
      const handleId = `${CUSTOM_PORT_PREFIX}${port.id}`;
      const style = resolveEdgeStyle(doc, port.kind);
      const type: "source" | "target" = port.direction === "in" ? "target" : "source";
      const zLevel: PinZLevel =
        style.handleRole === "loop" ? 3 : port.kind && port.kind !== "call" ? 2 : 1;
      const ratio = computeSlotRatio(side, idx, portsOnSide.length, geom);

      pins.push({
        id: handleId,
        type,
        side,
        ratio,
        role: style.handleRole,
        zLevel,
        label: port.label,
        isCustom: true,
        accentColor: style.color,
        accentColorLight: style.colorLight ?? style.color,
      });
      lookup.set(port.id, { handleId, type });
    });
  }

  return { pins, lookup };
}

/**
 * Smooth continuous edge-follow detector for the floating "+" square pin.
 * Tracks cursor position continuously along all 4 borders; clicking always appends
 * sequentially into the side's uniform slot order instead of locking onto cursor ratio.
 */
export function detectEdgeFollowPin(
  lx: number,
  ly: number,
  width: number,
  height: number,
  existingPins: Array<Pick<ManagedPin, "side" | "ratio">>
): EdgeFollowHit | null {
  if (width <= 0 || height <= 0) return null;
  const threshold = Math.max(14, Math.min(22, Math.min(width, height) * 0.18));
  const candidates: Array<{ side: PortSide; dist: number }> = [
    { side: "left", dist: lx },
    { side: "right", dist: width - lx },
    { side: "top", dist: ly },
    { side: "bottom", dist: height - ly },
  ];
  candidates.sort((a, b) => a.dist - b.dist);
  const nearest = candidates[0];
  if (nearest.dist > threshold) return null;

  const ratio = Number(
    (
      nearest.side === "left" || nearest.side === "right"
        ? Math.max(0.36, Math.min(0.92, ly / height))
        : Math.max(0.14, Math.min(0.86, lx / width))
    ).toFixed(3)
  );

  // Only hide when hovering directly on top of an existing handle center
  const directlyOnExisting = existingPins.some(
    (p) => p.side === nearest.side && Math.abs(p.ratio - ratio) < 0.032
  );
  if (directlyOnExisting) return null;

  return { side: nearest.side, ratio };
}

/* ---------- Pure Port Mutation Operations (Used by Store & Tests) ---------- */

export function materializeNodePorts(
  graph: NormalizedBlueprintGraph,
  doc: Pick<BlueprintDocument, "meta">,
  nodeId: string
): BlueprintPort[] {
  const target = graph.nodes.find((n) => n.id === nodeId);
  if (!target) return [];

  const ports: BlueprintPort[] = target.ports ? [...target.ports] : [];
  const usedIds = new Set(ports.map((p) => p.id));

  for (const edge of graph.edges) {
    const style = resolveEdgeStyle(doc, edge.kind);
    if (edge.to === nodeId && !edge.toPort) {
      const side: PortSide =
        style.handleRole === "event"
          ? "top"
          : style.handleRole === "loop"
            ? "bottom"
            : "left";
      const pid = makeUniquePortId(usedIds, "in");
      ports.push({
        id: pid,
        label: edge.label ? edge.label.slice(0, 12) : "in",
        direction: "in",
        side,
        kind: edge.kind ?? "call",
      });
      edge.toPort = pid;
    }
    if (edge.from === nodeId && !edge.fromPort) {
      const side: PortSide =
        style.handleRole === "event"
          ? "top"
          : style.handleRole === "loop"
            ? "bottom"
            : "right";
      const pid = makeUniquePortId(usedIds, "out");
      ports.push({
        id: pid,
        label: edge.label ? edge.label.slice(0, 12) : "out",
        direction: "out",
        side,
        kind: edge.kind ?? "call",
      });
      edge.fromPort = pid;
    }
  }

  target.ports = ports;
  return ports;
}

/**
 * Append a new custom port sequentially in order on its side.
 * Automatically materializes existing auto-wired edges first so no wire detaches.
 */
export function appendPortToNode(
  graph: NormalizedBlueprintGraph,
  doc: Pick<BlueprintDocument, "meta">,
  nodeId: string,
  port: Omit<BlueprintPort, "id"> & { id?: string }
): string | null {
  const target = graph.nodes.find((n) => n.id === nodeId);
  if (!target) return null;

  if (!target.ports || target.ports.length === 0) {
    materializeNodePorts(graph, doc, nodeId);
  }
  const ports = target.ports ?? (target.ports = []);
  const usedIds = new Set(ports.map((p) => p.id));
  const newId =
    port.id && !usedIds.has(port.id)
      ? port.id
      : makeUniquePortId(usedIds, port.direction === "in" ? "in" : "out");

  ports.push({
    id: newId,
    label: port.label || newId,
    direction: port.direction,
    side: getPortSide(port),
    kind: port.kind ?? "call",
  });
  return newId;
}

export function updatePortOnNode(
  node: BlueprintNode | undefined,
  portId: string,
  patch: Partial<BlueprintPort>
): boolean {
  const port = node?.ports?.find((p) => p.id === portId);
  if (!port) return false;
  Object.assign(port, patch);
  return true;
}

export function removePortFromNode(
  graph: NormalizedBlueprintGraph,
  nodeId: string,
  portId: string
): boolean {
  const node = graph.nodes.find((n) => n.id === nodeId);
  if (!node?.ports) return false;
  const before = node.ports.length;
  node.ports = node.ports.filter((p) => p.id !== portId);
  if (node.ports.length === before) return false;
  for (const edge of graph.edges) {
    if (edge.from === nodeId && edge.fromPort === portId) {
      delete edge.fromPort;
    }
    if (edge.to === nodeId && edge.toPort === portId) {
      delete edge.toPort;
    }
  }
  return true;
}

export function reorderPortOnNode(
  node: BlueprintNode | undefined,
  portId: string,
  delta: -1 | 1
): boolean {
  if (!node?.ports || node.ports.length < 2) return false;
  const idx = node.ports.findIndex((p) => p.id === portId);
  if (idx === -1) return false;
  const nextIdx = idx + delta;
  if (nextIdx < 0 || nextIdx >= node.ports.length) return false;
  const tmp = node.ports[idx];
  node.ports[idx] = node.ports[nextIdx];
  node.ports[nextIdx] = tmp;
  return true;
}
