import { Position, getSmoothStepPath } from "@xyflow/react";

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const EPS = 1.0;

/**
 * Remove duplicate consecutive points and collapse collinear / 180-degree backtracking triples.
 * Collapsing (x, 100) -> (x, 140) -> (x, 115) into (x, 100) -> (x, 115) eliminates
 * dangling T-junction stubs caused by ELK bend-point snapping.
 */
export function simplifyOrthogonalPoints(rawPts: Point[]): Point[] {
  const dedup: Point[] = [];
  for (const p of rawPts) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > EPS) {
      dedup.push({ x: p.x, y: p.y });
    }
  }
  if (dedup.length <= 2) return dedup;

  let pts = dedup;
  let changed = true;
  while (changed && pts.length > 2) {
    changed = false;
    const next: Point[] = [pts[0]];
    for (let i = 1; i < pts.length - 1; i += 1) {
      const a = next[next.length - 1];
      const b = pts[i];
      const c = pts[i + 1];
      const sameX = Math.abs(a.x - b.x) <= EPS && Math.abs(b.x - c.x) <= EPS;
      const sameY = Math.abs(a.y - b.y) <= EPS && Math.abs(b.y - c.y) <= EPS;
      if (sameX || sameY) {
        changed = true;
        continue;
      }
      if (Math.hypot(b.x - a.x, b.y - a.y) <= EPS) {
        changed = true;
        continue;
      }
      next.push(b);
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }

  return pts;
}

function orthogonalizePoints(rawPts: Point[]): Point[] {
  if (rawPts.length <= 1) return rawPts.slice();
  const out: Point[] = [{ x: rawPts[0].x, y: rawPts[0].y }];
  for (let i = 1; i < rawPts.length; i += 1) {
    const prev = out[out.length - 1];
    const curr = rawPts[i];
    if (Math.abs(curr.x - prev.x) > EPS && Math.abs(curr.y - prev.y) > EPS) {
      out.push({ x: curr.x, y: prev.y });
    }
    out.push({ x: curr.x, y: curr.y });
  }
  return simplifyOrthogonalPoints(out);
}

function parseStepPathToPoints(svgPath: string, fallbackStart: Point, fallbackEnd: Point): Point[] {
  const pts: Point[] = [];
  const re = /([ML])\s*(-?\d+(?:\.\d+)?)\s*,?\s*(-?\d+(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(svgPath)) !== null) {
    pts.push({ x: Number(match[2]), y: Number(match[3]) });
  }
  if (pts.length >= 2) {
    return orthogonalizePoints(pts);
  }
  return orthogonalizePoints([fallbackStart, fallbackEnd]);
}

export interface BuildOrthogonalPointsParams {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  sourcePosition: Position;
  targetPosition: Position;
  handleRole: "main" | "event" | "loop";
  routedPoints?: Point[];
  loopLaneY?: number;
  parallelIndex?: number;
  parallelCount?: number;
}

export function buildOrthogonalPoints(params: BuildOrthogonalPointsParams): Point[] {
  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    handleRole,
    routedPoints,
    loopLaneY,
    parallelIndex = 0,
    parallelCount = 1,
  } = params;

  if (handleRole === "loop") {
    const fallbackLaneY = Math.max(sourceY, targetY) + 52;
    const laneY =
      typeof loopLaneY === "number"
        ? Math.max(loopLaneY, Math.max(sourceY, targetY) + 46)
        : fallbackLaneY;
    return simplifyOrthogonalPoints([
      { x: sourceX, y: sourceY },
      { x: sourceX, y: laneY },
      { x: targetX, y: laneY },
      { x: targetX, y: targetY },
    ]);
  }

  if (routedPoints && routedPoints.length >= 2 && parallelCount === 1) {
    const first = routedPoints[0];
    const last = routedPoints[routedPoints.length - 1];
    const startDist = Math.hypot(first.x - sourceX, first.y - sourceY);
    const endDist = Math.hypot(last.x - targetX, last.y - targetY);

    if (startDist < 180 && endDist < 180) {
      const pts: Point[] = routedPoints.map((p) => ({ x: p.x, y: p.y }));
      const origFirstHoriz =
        Math.abs(routedPoints[1].y - routedPoints[0].y) <=
        Math.abs(routedPoints[1].x - routedPoints[0].x);
      const origLastHoriz =
        Math.abs(routedPoints[pts.length - 1].y - routedPoints[pts.length - 2].y) <=
        Math.abs(routedPoints[pts.length - 1].x - routedPoints[pts.length - 2].x);

      pts[0] = { x: sourceX, y: sourceY };
      if (pts.length === 2) {
        pts[1] = { x: targetX, y: targetY };
      } else {
        if (origFirstHoriz) {
          pts[1].y = sourceY;
        } else {
          pts[1].x = sourceX;
        }

        const lastIdx = pts.length - 1;
        pts[lastIdx] = { x: targetX, y: targetY };
        if (origLastHoriz) {
          pts[lastIdx - 1].y = targetY;
        } else {
          pts[lastIdx - 1].x = targetX;
        }
      }

      return orthogonalizePoints(pts);
    }
  }

  const baseOffset = handleRole === "event" ? 34 : 26;
  const [stepPath] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 0,
    offset: baseOffset + parallelIndex * 14,
  });

  return parseStepPathToPoints(
    stepPath,
    { x: sourceX, y: sourceY },
    { x: targetX, y: targetY }
  );
}

/**
 * Separate parallel interior vertical/horizontal segments inside shared corridors
 * so lines never collapse on top of each other.
 */
export function separateCorridorLanes<T extends { id: string; points: Point[]; zLevel: number }>(
  items: T[],
  laneStep = 14
): Map<string, Point[]> {
  const cloned = new Map<string, Point[]>();
  for (const item of items) {
    cloned.set(
      item.id,
      item.points.map((p) => ({ x: p.x, y: p.y }))
    );
  }

  interface InteriorSeg {
    edgeId: string;
    segIdx: number;
    zLevel: number;
    coord: number; // x for vertical, y for horizontal
    lo: number;
    hi: number;
  }

  const separateAxis = (isVert: boolean) => {
    const segs: InteriorSeg[] = [];
    for (const item of items) {
      const pts = cloned.get(item.id)!;
      // Only separate interior segments (never move the endpoint attached to a pin)
      for (let i = 1; i < pts.length - 2; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        const vert = Math.abs(b.x - a.x) <= EPS && Math.abs(b.y - a.y) > 12;
        const horiz = Math.abs(b.y - a.y) <= EPS && Math.abs(b.x - a.x) > 12;
        if (isVert && vert) {
          segs.push({
            edgeId: item.id,
            segIdx: i,
            zLevel: item.zLevel,
            coord: (a.x + b.x) / 2,
            lo: Math.min(a.y, b.y),
            hi: Math.max(a.y, b.y),
          });
        } else if (!isVert && horiz) {
          segs.push({
            edgeId: item.id,
            segIdx: i,
            zLevel: item.zLevel,
            coord: (a.y + b.y) / 2,
            lo: Math.min(a.x, b.x),
            hi: Math.max(a.x, b.x),
          });
        }
      }
    }

    segs.sort((a, b) => a.coord - b.coord || a.lo - b.lo);
    const used = new Set<number>();

    for (let i = 0; i < segs.length; i += 1) {
      if (used.has(i)) continue;
      const cluster: InteriorSeg[] = [segs[i]];
      used.add(i);

      for (let j = i + 1; j < segs.length; j += 1) {
        if (used.has(j)) continue;
        const s = segs[j];
        if (s.coord - cluster[0].coord > 9) break;
        const overlapsAny = cluster.some(
          (c) => c.edgeId !== s.edgeId && c.lo < s.hi - 4 && s.lo < c.hi - 4
        );
        if (overlapsAny) {
          cluster.push(s);
          used.add(j);
        }
      }

      if (cluster.length <= 1) continue;
      cluster.sort((a, b) => a.zLevel - b.zLevel || a.lo - b.lo);
      const baseCoord = cluster.reduce((sum, c) => sum + c.coord, 0) / cluster.length;

      cluster.forEach((seg, idx) => {
        const offset = (idx - (cluster.length - 1) / 2) * laneStep;
        const targetCoord = Math.round(baseCoord + offset);
        const pts = cloned.get(seg.edgeId)!;
        if (isVert) {
          pts[seg.segIdx].x = targetCoord;
          pts[seg.segIdx + 1].x = targetCoord;
        } else {
          pts[seg.segIdx].y = targetCoord;
          pts[seg.segIdx + 1].y = targetCoord;
        }
      });
    }
  };

  separateAxis(true);
  separateAxis(false);

  for (const [id, pts] of cloned.entries()) {
    cloned.set(id, simplifyOrthogonalPoints(pts));
  }
  return cloned;
}

/**
 * Raise Z1 / Z2 edges straight up off the 2D paper plane with 45-degree takeoff/landing ramps.
 * Ground points stay anchored at the exact source/target pin coordinates.
 */
export function buildElevatedOverpassPoints(
  groundPts: Point[],
  liftY: number,
  sourcePos: Position,
  targetPos: Position
): Point[] {
  if (liftY <= 0 || groundPts.length < 2) {
    return groundPts.map((p) => ({ x: p.x, y: p.y }));
  }

  const pts = groundPts;
  const start = pts[0];
  const end = pts[pts.length - 1];

  const dirOutX =
    sourcePos === Position.Right ? 1 : sourcePos === Position.Left ? -1 : 0;
  const dirInX =
    targetPos === Position.Right ? 1 : targetPos === Position.Left ? -1 : 0;

  const elevated: Point[] = [{ x: start.x, y: start.y }];

  // 45-degree takeoff ramp (never backtrack straight up into the card on Bottom pins)
  const firstNext = pts[1];
  const firstHoriz = Math.abs(firstNext.y - start.y) <= EPS;
  const firstLen = Math.hypot(firstNext.x - start.x, firstNext.y - start.y);
  if (firstHoriz && firstLen > liftY + 6) {
    const sx = Math.sign(firstNext.x - start.x || dirOutX || 1);
    elevated.push({ x: start.x + sx * liftY, y: start.y - liftY });
  } else if (sourcePos === Position.Bottom) {
    // Bottom-exit loop edge: drop cleanly outward by a small ramp without backtracking into the card
    const drop = Math.min(12, Math.max(4, firstLen * 0.35));
    elevated.push({ x: start.x, y: start.y + drop });
  } else {
    elevated.push({ x: start.x, y: start.y - liftY });
  }

  // Elevated interior orthogonal route shifted straight upward by liftY
  for (let i = 1; i < pts.length - 1; i += 1) {
    elevated.push({ x: pts[i].x, y: pts[i].y - liftY });
  }

  // 45-degree landing ramp (never backtrack straight up into the card on Bottom pins)
  const lastPrev = pts[pts.length - 2];
  const lastHoriz = Math.abs(end.y - lastPrev.y) <= EPS;
  const lastLen = Math.hypot(end.x - lastPrev.x, end.y - lastPrev.y);
  if (lastHoriz && lastLen > liftY + 6) {
    const sx = Math.sign(lastPrev.x - end.x || dirInX || -1);
    elevated.push({ x: end.x + sx * liftY, y: end.y - liftY });
  } else if (targetPos === Position.Bottom) {
    const drop = Math.min(12, Math.max(4, lastLen * 0.35));
    elevated.push({ x: end.x, y: end.y + drop });
  } else {
    elevated.push({ x: end.x, y: end.y - liftY });
  }

  elevated.push({ x: end.x, y: end.y });

  const dedup: Point[] = [];
  for (const p of elevated) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > EPS) {
      dedup.push(p);
    }
  }
  return simplifyOrthogonalPoints(dedup);
}

/**
 * Apply small industrial 45-degree chamfers (default 8px) to 90-degree corners on elevated Z1/Z2 bridges.
 */
export function chamferPoints(pts: Point[], radius = 8): Point[] {
  if (pts.length <= 2 || radius <= 0) return pts;
  const out: Point[] = [pts[0]];

  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    const isOrthCorner =
      (Math.abs(v1y) <= EPS && Math.abs(v2x) <= EPS) ||
      (Math.abs(v1x) <= EPS && Math.abs(v2y) <= EPS);

    if (!isOrthCorner || len1 < 10 || len2 < 10) {
      out.push(curr);
      continue;
    }

    const r = Math.min(radius, len1 * 0.35, len2 * 0.35);
    out.push({ x: curr.x - (v1x / len1) * r, y: curr.y - (v1y / len1) * r });
    out.push({ x: curr.x + (v2x / len2) * r, y: curr.y + (v2y / len2) * r });
  }

  out.push(pts[pts.length - 1]);
  return out;
}

export interface LabelPositionOptions {
  handleRole: "main" | "event" | "loop";
  labelAlign?: "center" | "nearTarget" | "nearSource";
  parallelIndex?: number;
  parallelCount?: number;
  obstacles?: Rect[];
}

function pointInsideAnyRect(p: Point, rects: Rect[], pad = 6): boolean {
  for (const r of rects) {
    if (p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad) {
      return true;
    }
  }
  return false;
}

export function findLabelPosition(pts: Point[], options: LabelPositionOptions): Point {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1) return pts[0];

  const {
    handleRole,
    labelAlign = "center",
    parallelIndex = 0,
    parallelCount = 1,
    obstacles = [],
  } = options;
  const start = pts[0];
  const end = pts[pts.length - 1];

  const pickClearHorizPoint = (): Point | null => {
    const candidates: Array<{ pt: Point; score: number }> = [];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const dy = Math.abs(b.y - a.y);
      const dx = Math.abs(b.x - a.x);
      if (dy <= EPS && dx >= 28) {
        const fractions = handleRole === "loop" ? [0.5, 0.35, 0.65] : [0.5, 0.25, 0.75];
        for (const t of fractions) {
          const cand = pointAt(a, b, t);
          if (obstacles.length === 0 || !pointInsideAnyRect(cand, obstacles, 10)) {
            const centerBonus = t === 0.5 ? 20 : 0;
            candidates.push({ pt: cand, score: dx + centerBonus });
          }
        }
      }
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].pt;
  };

  let pos: Point;

  if (handleRole === "loop") {
    const clearPt = pickClearHorizPoint();
    if (clearPt) {
      pos = clearPt;
    } else {
      let bestHorizLen = -1;
      let bestHorizMid: Point = { x: (start.x + end.x) / 2, y: Math.max(start.y, end.y) };
      for (let i = 0; i < pts.length - 1; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        const dy = Math.abs(b.y - a.y);
        const dx = Math.abs(b.x - a.x);
        if (dy <= EPS && dx > bestHorizLen) {
          bestHorizLen = dx;
          bestHorizMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        }
      }
      pos = bestHorizMid;
    }
  } else {
    let preferred: Point | null = null;

    if (labelAlign === "nearTarget" && pts.length >= 3) {
      const lastH = pts[pts.length - 2];
      const endP = pts[pts.length - 1];
      if (Math.abs(lastH.x - endP.x) >= 60 && Math.abs(lastH.y - endP.y) <= EPS) {
        const pull = Math.min(84, Math.abs(lastH.x - endP.x) * 0.45);
        const cand = { x: endP.x - Math.sign(endP.x - lastH.x || 1) * pull, y: endP.y };
        if (obstacles.length === 0 || !pointInsideAnyRect(cand, obstacles, 10)) {
          preferred = cand;
        }
      }
    } else if (labelAlign === "nearSource" && pts.length >= 3) {
      const firstH = pts[1];
      if (Math.abs(firstH.x - start.x) >= 60 && Math.abs(firstH.y - start.y) <= EPS) {
        const push = Math.min(84, Math.abs(firstH.x - start.x) * 0.45);
        const cand = { x: start.x + Math.sign(firstH.x - start.x || 1) * push, y: start.y };
        if (obstacles.length === 0 || !pointInsideAnyRect(cand, obstacles, 10)) {
          preferred = cand;
        }
      }
    }

    if (preferred) {
      pos = preferred;
    } else {
      const clearHoriz = pickClearHorizPoint();
      if (clearHoriz) {
        pos = clearHoriz;
      } else {
        let bestLen = -1;
        let bestMid: Point = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
        for (let i = 0; i < pts.length - 1; i += 1) {
          const a = pts[i];
          const b = pts[i + 1];
          const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
          if (len > bestLen) {
            bestLen = len;
            bestMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          }
        }
        pos = bestMid;
      }
    }
  }

  if (parallelCount > 1) {
    pos = {
      x: pos.x,
      y: pos.y + (parallelIndex - (parallelCount - 1) / 2) * 26,
    };
  }
  return pos;
}

export interface LabelCollisionItem {
  id: string;
  x: number;
  y: number;
  text: string;
  zLevel: number;
  priority: number;
}

function estimateLabelWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    w += ch.charCodeAt(0) > 127 ? 11.2 : 6.8;
  }
  return Math.min(230, Math.max(58, Math.ceil(w) + 42));
}

/**
 * Push overlapping visible edge labels apart vertically (prioritizing higher priority & higher Z-level)
 * so labels never sit on top of each other even in "Show All Labels" mode.
 */
export function resolveLabelCollisions(items: LabelCollisionItem[]): Map<string, Point> {
  const result = new Map<string, Point>();
  if (items.length === 0) return result;

  const boxes = items
    .map((it) => ({
      ...it,
      px: it.x,
      py: it.y,
      w: estimateLabelWidth(it.text),
      h: 24,
    }))
    .sort((a, b) => b.priority - a.priority || b.zLevel - a.zLevel || a.py - b.py);

  const PAD_X = 6;
  const PAD_Y = 4;

  for (let pass = 0; pass < 6; pass += 1) {
    let moved = false;
    for (let i = 0; i < boxes.length; i += 1) {
      const a = boxes[i];
      for (let j = i + 1; j < boxes.length; j += 1) {
        const b = boxes[j];
        const overlapX = (a.w + b.w) / 2 + PAD_X - Math.abs(b.px - a.px);
        const overlapY = (a.h + b.h) / 2 + PAD_Y - Math.abs(b.py - a.py);
        if (overlapX > 0 && overlapY > 0) {
          const dir = b.py >= a.py ? 1 : -1;
          b.py += dir * (overlapY + 1);
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  for (const b of boxes) {
    result.set(b.id, { x: Math.round(b.px), y: Math.round(b.py) });
  }
  return result;
}

interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isHoriz: boolean;
  isVert: boolean;
}

function getSegments(pts: Point[]): Segment[] {
  const segs: Segment[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = Math.abs(b.x - a.x);
    const dy = Math.abs(b.y - a.y);
    if (dx <= EPS && dy <= EPS) continue;
    segs.push({
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      isHoriz: dy <= EPS,
      isVert: dx <= EPS,
    });
  }
  return segs;
}

/**
 * Compute exact perpendicular crossing points for same-layer air-gap bridges.
 * Different Z-levels rely on vertical perspective offset + ground shadow instead of breaking.
 */
export function computeUnderpassPoints(
  edges: Array<{ id: string; points: Point[]; priority: number; zLevel: number }>
): Map<string, Point[]> {
  const CORNER_MARGIN = 7;
  const result = new Map<string, Point[]>();

  const addPoint = (edgeId: string, pt: Point) => {
    const list = result.get(edgeId) ?? [];
    if (!list.some((p) => Math.abs(p.x - pt.x) < 2 && Math.abs(p.y - pt.y) < 2)) {
      list.push(pt);
    }
    result.set(edgeId, list);
  };

  const withSegs = edges.map((e) => ({
    ...e,
    segs: getSegments(e.points),
  }));

  for (let i = 0; i < withSegs.length; i += 1) {
    for (let j = i + 1; j < withSegs.length; j += 1) {
      const a = withSegs[i];
      const b = withSegs[j];
      // Only create air-gap breaks on SAME Z-level crossings; cross-layer uses 3D lift + shadow
      if (a.zLevel !== b.zLevel) continue;

      for (const sa of a.segs) {
        for (const sb of b.segs) {
          let h: Segment | null = null;
          let v: Segment | null = null;
          let hId = "";
          let vId = "";
          let hPri = 0;
          let vPri = 0;

          if (sa.isHoriz && sb.isVert) {
            h = sa;
            v = sb;
            hId = a.id;
            vId = b.id;
            hPri = a.priority;
            vPri = b.priority;
          } else if (sa.isVert && sb.isHoriz) {
            h = sb;
            v = sa;
            hId = b.id;
            vId = a.id;
            hPri = b.priority;
            vPri = a.priority;
          } else {
            continue;
          }

          const minHX = Math.min(h.x1, h.x2);
          const maxHX = Math.max(h.x1, h.x2);
          const minVY = Math.min(v.y1, v.y2);
          const maxVY = Math.max(v.y1, v.y2);

          const crosses =
            v.x1 > minHX + CORNER_MARGIN &&
            v.x1 < maxHX - CORNER_MARGIN &&
            h.y1 > minVY + CORNER_MARGIN &&
            h.y1 < maxVY - CORNER_MARGIN;

          if (!crosses) continue;

          const crossPt = { x: v.x1, y: h.y1 };
          if (hPri < vPri) {
            addPoint(hId, crossPt);
          } else if (vPri < hPri) {
            addPoint(vId, crossPt);
          } else {
            addPoint(vId, crossPt);
          }
        }
      }
    }
  }

  return result;
}

/**
 * Liang-Barsky clip returning [t0, t1] in [0, 1] where segment a->b lies inside rect.
 */
function clipSegmentToRect(a: Point, b: Point, r: Rect): [number, number] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;

  const p = [-dx, dx, -dy, dy];
  const q = [a.x - r.x, r.x + r.w - a.x, a.y - r.y, r.y + r.h - a.y];

  for (let i = 0; i < 4; i += 1) {
    if (Math.abs(p[i]) < 1e-9) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
  }
  return t1 - t0 > 1e-4 ? [t0, t1] : null;
}

function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  if (intervals.length <= 1) return intervals;
  intervals.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [intervals[0]];
  for (let i = 1; i < intervals.length; i += 1) {
    const prev = merged[merged.length - 1];
    if (intervals[i][0] <= prev[1] + 0.002) {
      prev[1] = Math.max(prev[1], intervals[i][1]);
    } else {
      merged.push(intervals[i]);
    }
  }
  return merged;
}

function pointAt(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function formatSeg(p0: Point, p1: Point): string {
  return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
}

export interface SplitPathsResult {
  clearPath: string;
  overCardPath: string;
  hitPath: string;
}

/**
 * Split a polyline into:
 * - clearPath: corridor segments outside all obstacle cards (with optional air-gap breaks)
 * - overCardPath: sub-segments crossing over intermediate cards (auto-faded so card text stays 100% legible)
 * - hitPath: full continuous path for hover interaction
 */
export function splitPolylineByObstacles(
  pts: Point[],
  obstacles: Rect[],
  underpassPoints?: Point[],
  gapHalf = 5,
  cardPad = 4
): SplitPathsResult {
  if (pts.length < 2) {
    return { clearPath: "", overCardPath: "", hitPath: "" };
  }

  const hitPath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const paddedRects: Rect[] = obstacles.map((r) => ({
    x: r.x - cardPad,
    y: r.y - cardPad,
    w: r.w + cardPad * 2,
    h: r.h + cardPad * 2,
  }));

  const clearParts: string[] = [];
  const overParts: string[] = [];

  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < EPS) continue;

    // 1. Collect card-overlap intervals
    const overRaw: Array<[number, number]> = [];
    for (const rect of paddedRects) {
      const hit = clipSegmentToRect(a, b, rect);
      if (hit) overRaw.push(hit);
    }
    const overIntervals = mergeIntervals(overRaw);

    for (const [t0, t1] of overIntervals) {
      overParts.push(formatSeg(pointAt(a, b, t0), pointAt(a, b, t1)));
    }

    // 2. Collect complement intervals (corridor segments)
    const clearIntervals: Array<[number, number]> = [];
    let cursor = 0;
    for (const [t0, t1] of overIntervals) {
      if (t0 > cursor + 0.002) clearIntervals.push([cursor, t0]);
      cursor = Math.max(cursor, t1);
    }
    if (1 > cursor + 0.002) clearIntervals.push([cursor, 1]);

    // 3. Punch exact same-layer air-gap breaks into corridor segments only
    const isHoriz = Math.abs(b.y - a.y) <= EPS;
    const isVert = Math.abs(b.x - a.x) <= EPS;

    const gapRaw: Array<[number, number]> = [];
    if (underpassPoints && underpassPoints.length > 0 && (isHoriz || isVert)) {
      const dir = isHoriz ? Math.sign(b.x - a.x || 1) : Math.sign(b.y - a.y || 1);
      for (const up of underpassPoints) {
        if (isHoriz && Math.abs(up.y - a.y) <= 3) {
          const dist = (up.x - a.x) * dir;
          if (dist >= 6 && dist <= segLen - 6) {
            gapRaw.push([
              Math.max(0, (dist - gapHalf) / segLen),
              Math.min(1, (dist + gapHalf) / segLen),
            ]);
          }
        } else if (isVert && Math.abs(up.x - a.x) <= 3) {
          const dist = (up.y - a.y) * dir;
          if (dist >= 6 && dist <= segLen - 6) {
            gapRaw.push([
              Math.max(0, (dist - gapHalf) / segLen),
              Math.min(1, (dist + gapHalf) / segLen),
            ]);
          }
        }
      }
    }
    const gaps = mergeIntervals(gapRaw);

    for (const [cs, ce] of clearIntervals) {
      if (gaps.length === 0) {
        clearParts.push(formatSeg(pointAt(a, b, cs), pointAt(a, b, ce)));
        continue;
      }
      let cur = cs;
      for (const [gs, ge] of gaps) {
        if (ge <= cur || gs >= ce) continue;
        if (gs > cur + 0.002) {
          clearParts.push(formatSeg(pointAt(a, b, cur), pointAt(a, b, Math.min(gs, ce))));
        }
        cur = Math.max(cur, ge);
      }
      if (ce > cur + 0.002) {
        clearParts.push(formatSeg(pointAt(a, b, cur), pointAt(a, b, ce)));
      }
    }
  }

  return {
    clearPath: clearParts.join(" "),
    overCardPath: overParts.join(" "),
    hitPath,
  };
}

export function buildSvgPaths(
  pts: Point[],
  underpassPoints?: Point[],
  gapHalf = 5
): { visiblePath: string; hitPath: string } {
  const res = splitPolylineByObstacles(pts, [], underpassPoints, gapHalf, 0);
  return { visiblePath: res.clearPath, hitPath: res.hitPath };
}
