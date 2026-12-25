import {
  PRESETS,
  resolveEdgeStyle,
  resolveNodeStyle,
  type BlueprintDocument,
  type PortSide,
} from "@code-blueprint/schema";

export const BUILTIN_EDGE_ORDER = ["call", "data", "event", "loop", "async"] as const;

export interface ResolvedEdgeKindEntry {
  key: string;
  label: string;
  tag: string;
  color: string;
  colorLight: string;
  dashed: boolean;
  animated: boolean;
  handleRole: "main" | "event" | "loop";
  isBuiltin: boolean;
  isOverridden: boolean;
  isCustom: boolean;
}

export interface ResolvedNodeKindEntry {
  key: string;
  label: string;
  tag: string;
  accent: string;
  accentLight: string;
  isBuiltin: boolean;
  isOverridden: boolean;
  isCustom: boolean;
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function linspace(start: number, end: number, count: number): number[] {
  if (count <= 1) return [(start + end) / 2];
  return Array.from({ length: count }, (_, i) => start + ((end - start) * i) / (count - 1));
}

export function listEdgeKinds(doc: Pick<BlueprintDocument, "meta">): ResolvedEdgeKindEntry[] {
  const preset = PRESETS[doc.meta.preset] ?? PRESETS.generic;
  const builtinSet = new Set<string>([...BUILTIN_EDGE_ORDER, ...Object.keys(preset.edgeKinds)]);
  const builtinOrderSet = new Set<string>(BUILTIN_EDGE_ORDER);
  const customMap = doc.meta.customEdgeKinds ?? {};
  const orderedKeys = Array.from(
    new Set([...BUILTIN_EDGE_ORDER, ...Object.keys(preset.edgeKinds), ...Object.keys(customMap)])
  );

  return orderedKeys.map((key) => {
    const style = resolveEdgeStyle(doc, key);
    const isBuiltin = builtinSet.has(key);
    const isOverridden = isBuiltin && Boolean(customMap[key]);
    const isCustom = !isBuiltin;
    const tag = builtinOrderSet.has(key)
      ? key.toUpperCase()
      : style.label.trim() || key.toUpperCase();

    return {
      key,
      label: style.label,
      tag,
      color: style.color,
      colorLight: style.colorLight ?? style.color,
      dashed: Boolean(style.dashed),
      animated: Boolean(style.animated),
      handleRole: style.handleRole,
      isBuiltin,
      isOverridden,
      isCustom,
    };
  });
}

export function listNodeKinds(doc: Pick<BlueprintDocument, "meta">): ResolvedNodeKindEntry[] {
  const preset = PRESETS[doc.meta.preset] ?? PRESETS.generic;
  const customMap = doc.meta.customNodeKinds ?? {};
  const orderedKeys = Array.from(
    new Set([...Object.keys(preset.nodeKinds), ...Object.keys(customMap)])
  );

  return orderedKeys.map((key) => {
    const style = resolveNodeStyle(doc, key);
    const isBuiltin = key in preset.nodeKinds;
    const isOverridden = isBuiltin && Boolean(customMap[key]);
    const isCustom = !isBuiltin;

    return {
      key,
      label: style.label,
      tag: style.tag,
      accent: style.accent,
      accentLight: style.accentLight ?? style.accent,
      isBuiltin,
      isOverridden,
      isCustom,
    };
  });
}

export function deriveLightColor(hex: string): string {
  const normalized = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(normalized)) return hex;
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  const darken = (c: number) =>
    Math.max(0, Math.min(255, Math.round(c * 0.65)))
      .toString(16)
      .padStart(2, "0");
  return `#${darken(r)}${darken(g)}${darken(b)}`;
}

/**
 * Compute overlap-free radial petal offsets (tx, ty) relative to the hub center (0, 0).
 * Guarantees non-overlapping bounding boxes for max petal size 78x22px and hub size 30x19px
 * across any number of edge kinds on all 4 card sides.
 */
export function computeRadialPetalPositions(
  side: PortSide,
  count: number
): Array<{ tx: number; ty: number }> {
  if (count <= 0) return [];
  const positions: Array<{ tx: number; ty: number }> = [];
  const ringSizes: number[] = [];
  let remaining = count;
  while (remaining > 0) {
    const take = Math.min(5, remaining);
    ringSizes.push(take);
    remaining -= take;
  }

  if (side === "left" || side === "right") {
    const dir = side === "right" ? 1 : -1;
    ringSizes.forEach((m, ringIdx) => {
      if (ringIdx === 0) {
        const rx = 74;
        const ry = m <= 1 ? 0 : m === 2 ? 42 : m === 3 ? 56 : m === 4 ? 66 : 80;
        const halfDeg = m <= 1 ? 0 : m === 2 ? 32 : m === 3 ? 48 : m === 4 ? 58 : 64;
        const angles = m === 1 ? [0] : linspace(-halfDeg, halfDeg, m);
        for (const deg of angles) {
          const rad = degToRad(deg);
          positions.push({
            tx: Number((dir * Math.cos(rad) * rx).toFixed(1)),
            ty: Number((Math.sin(rad) * ry).toFixed(1)),
          });
        }
      } else {
        for (let idx = 0; idx < m; idx += 1) {
          const t = m <= 1 ? 0 : (idx / (m - 1)) * 2 - 1;
          const tx = dir * (74 + ringIdx * 96) + dir * (1 - Math.abs(t)) * 12;
          const ty = (idx - (m - 1) / 2) * 30;
          positions.push({
            tx: Number(tx.toFixed(1)),
            ty: Number(ty.toFixed(1)),
          });
        }
      }
    });
    return positions;
  }

  // top / bottom
  const dir = side === "bottom" ? 1 : -1;
  ringSizes.forEach((m, ringIdx) => {
    if (ringIdx === 0) {
      if (m === 1) {
        positions.push({ tx: 0, ty: dir * 50 });
      } else {
        const cfg =
          m === 2
            ? { angles: [-34, 34], rx: 104, ry: 54 }
            : m === 3
              ? { angles: [-54, 0, 54], rx: 114, ry: 56 }
              : m === 4
                ? { angles: [-66, -22, 22, 66], rx: 122, ry: 58 }
                : { angles: [-68, -34, 0, 34, 68], rx: 156, ry: 66 };
        for (const deg of cfg.angles) {
          const rad = degToRad(deg);
          positions.push({
            tx: Number((Math.sin(rad) * cfg.rx).toFixed(1)),
            ty: Number((dir * Math.cos(rad) * cfg.ry).toFixed(1)),
          });
        }
      }
    } else {
      const baseY = 98 + (ringIdx - 1) * 34;
      for (let idx = 0; idx < m; idx += 1) {
        const t = m <= 1 ? 0 : (idx / (m - 1)) * 2 - 1;
        const tx = (idx - (m - 1) / 2) * 88;
        const ty = dir * (baseY + (1 - Math.abs(t)) * 12);
        positions.push({
          tx: Number(tx.toFixed(1)),
          ty: Number(ty.toFixed(1)),
        });
      }
    }
  });

  return positions;
}
