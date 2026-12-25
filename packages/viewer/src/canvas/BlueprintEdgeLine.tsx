import { useEffect, useState, type CSSProperties } from "react";
import { EdgeLabelRenderer, type EdgeProps } from "@xyflow/react";
import type { BlueprintEdgeData } from "../layout/elkLayout";
import { useBlueprintStore } from "../store/useBlueprintStore";
import {
  buildElevatedOverpassPoints,
  buildOrthogonalPoints,
  buildSvgPaths,
  chamferPoints,
  findLabelPosition,
} from "./edgeGeometry";

export function BlueprintEdgeLine({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps) {
  const theme = useBlueprintStore((s) => s.theme);
  const mode = useBlueprintStore((s) => s.mode);
  const graphStack = useBlueprintStore((s) => s.graphStack);
  const updateEdge = useBlueprintStore((s) => s.updateEdge);
  const d = data as BlueprintEdgeData | undefined;
  const isEditMode = mode === "edit";
  const currentGraphId = graphStack[graphStack.length - 1];

  const [editingLabel, setEditingLabel] = useState(false);
  const [draftLabel, setDraftLabel] = useState(d?.label ?? "");

  useEffect(() => {
    setDraftLabel(d?.label ?? "");
  }, [d?.label]);

  const commitLabel = () => {
    setEditingLabel(false);
    const trimmed = draftLabel.trim();
    if (currentGraphId && trimmed !== (d?.label ?? "")) {
      updateEdge(currentGraphId, id, { label: trimmed || undefined });
    } else {
      setDraftLabel(d?.label ?? "");
    }
  };

  const color = d ? (theme === "light" ? d.colorLight : d.color) : "#9aa0a8";
  const dashed = d?.dashed ?? false;
  const animated = d?.animated ?? false;
  const handleRole = d?.handleRole ?? "main";
  const zLevel = d?.zLevel ?? 1;
  const liftY = d?.liftY ?? (zLevel === 3 ? 24 : zLevel === 2 ? 15 : 6);
  const isSelected = d?.isSelected ?? false;
  const isHighlight = (d?.isHighlight ?? false) || isSelected;
  const isHovered = d?.isHovered ?? false;
  const isDimmed = d?.isDimmed ?? false;
  const showLabel = d?.showLabel ?? false;
  const isLifted = isHighlight || isHovered;
  const strokeColor = isSelected ? "#ff7b00" : color;

  // Use globally-computed lane-separated / obstacle-clipped elevated geometry when available
  let clearPath = d?.clearPath ?? "";
  let overCardPath = d?.overCardPath ?? "";
  let shadowPath = d?.shadowPath ?? "";
  let hitPath = d?.hitPath ?? "";
  let labelPos = d?.labelPos;

  if (!clearPath && !overCardPath && !hitPath) {
    const groundPts = buildOrthogonalPoints({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      handleRole,
      routedPoints: d?.routedPoints,
      loopLaneY: d?.loopLaneY,
      parallelIndex: d?.parallelIndex ?? 0,
      parallelCount: d?.parallelCount ?? 1,
    });
    const chamferR = zLevel === 1 ? 5 : 8;
    const elevatedPts = chamferPoints(
      buildElevatedOverpassPoints(groundPts, liftY, sourcePosition, targetPosition),
      chamferR
    );
    const svg = buildSvgPaths(elevatedPts);
    clearPath = svg.visiblePath;
    hitPath = svg.hitPath;
    shadowPath = buildSvgPaths(groundPts).visiblePath;
    labelPos = findLabelPosition(elevatedPts, {
      handleRole,
      labelAlign: d?.labelAlign,
      parallelIndex: d?.parallelIndex ?? 0,
      parallelCount: d?.parallelCount ?? 1,
    });
  }

  if (!labelPos) {
    labelPos = { x: (sourceX + targetX) / 2, y: (sourceY + targetY) / 2 - liftY };
  }

  // Visual weight hierarchy across Z1 (low -6) / Z2 (mid -15) / Z3 (high -24)
  const baseOpacity = zLevel === 1 ? 0.88 : zLevel === 2 ? 0.72 : 0.52;
  const baseWidth = zLevel === 1 ? 1.65 : zLevel === 2 ? 1.6 : 1.55;

  const strokeWidth = isSelected ? 2.75 : isLifted ? 2.35 : baseWidth;
  const opacity = isLifted ? 1 : isDimmed ? 0.1 : baseOpacity;

  const shadowColor =
    theme === "light" ? "rgba(17, 18, 20, 0.24)" : "rgba(0, 0, 0, 0.78)";
  const shadowBaseOpacity = zLevel === 1 ? 0.28 : zLevel === 2 ? 0.36 : 0.46;
  const shadowOpacity = isLifted ? 0.82 : isDimmed ? 0.04 : shadowBaseOpacity;
  const shadowBaseWidth = zLevel === 1 ? 2.6 : zLevel === 2 ? 3.4 : 4.6;
  const shadowWidth = isLifted ? 5.4 : shadowBaseWidth;
  const shadowBlur = zLevel === 1 ? "blur(1.0px)" : zLevel === 2 ? "blur(1.5px)" : "blur(2.3px)";

  const showPads = !isDimmed || isLifted;
  const padHalf = zLevel === 1 ? 3 : 3.5;
  const padSize = padHalf * 2;
  const padColor = isLifted ? color : theme === "light" ? "#2d2f33" : "#6c7078";

  return (
    <>
      <g className="bp-edge-group">
        {/* Layer 1: Wide invisible hit path for effortless hover */}
        <path
          id={`${id}-hit`}
          d={hitPath}
          fill="none"
          stroke="transparent"
          strokeWidth={14}
          className="react-flow__edge-interaction"
        />

        {/* Layer 2: Height-graded ground shadow cast onto the 2D paper plane (clipped off cards) */}
        {shadowPath && (
          <path
            d={shadowPath}
            fill="none"
            stroke={shadowColor}
            strokeWidth={shadowWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              opacity: shadowOpacity,
              filter: shadowBlur,
              pointerEvents: "none",
              transition: "opacity 0.15s ease",
            }}
          />
        )}

        {/* Layer 3: Auto-faded sub-segments crossing over intermediate cards so text stays 100% legible */}
        {overCardPath && (
          <path
            d={overCardPath}
            fill="none"
            stroke={color}
            strokeWidth={isLifted ? 1.45 : 1.1}
            strokeDasharray="3 4"
            style={{
              opacity: isLifted ? 0.42 : isDimmed ? 0.04 : 0.16,
              pointerEvents: "none",
              transition: "opacity 0.15s ease",
            }}
          />
        )}

        {/* Layer 4: Crisp elevated orthogonal bridge trace in open corridors */}
        {clearPath && (
          <path
            id={id}
            d={clearPath}
            fill="none"
            markerEnd={markerEnd}
            className={`react-flow__edge-path${animated && !isDimmed ? " bp-edge-animated" : ""}`}
            style={{
              stroke: strokeColor,
              strokeWidth,
              strokeDasharray: dashed ? "6 4" : undefined,
              strokeLinecap: "butt",
              strokeLinejoin: "miter",
              opacity,
              filter: isLifted ? `drop-shadow(0 0 4px ${strokeColor})` : undefined,
              transition: "opacity 0.15s ease, stroke-width 0.15s ease, filter 0.15s ease",
              pointerEvents: "none",
            }}
          />
        )}

        {/* Layer 5: Takeoff / landing anchor pads grounding elevated ramps on chip pins */}
        {showPads && (
          <>
            <rect
              x={sourceX - padHalf}
              y={sourceY - padHalf}
              width={padSize}
              height={padSize}
              fill="var(--card)"
              stroke={padColor}
              strokeWidth={1.4}
              style={{ pointerEvents: "none" }}
            />
            <rect
              x={targetX - padHalf}
              y={targetY - padHalf}
              width={padSize}
              height={padSize}
              fill={padColor}
              stroke="var(--card)"
              strokeWidth={1}
              style={{ pointerEvents: "none" }}
            />
          </>
        )}
      </g>

      {(editingLabel || (showLabel && d?.label) || (isEditMode && isSelected && !d?.label)) && (
        <EdgeLabelRenderer>
          {editingLabel && isEditMode ? (
            <div
              className="bp-edge-label is-z3 is-highlight nodrag nopan"
              style={
                {
                  "--edge-color": strokeColor,
                  transform: `translate(-50%, -50%) translate(${labelPos.x}px, ${labelPos.y}px)`,
                } as CSSProperties
              }
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="text"
                className="bp-edge-label-input nodrag nopan"
                value={draftLabel}
                placeholder="输入连线说明..."
                autoFocus
                onChange={(e) => setDraftLabel(e.target.value)}
                onBlur={commitLabel}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitLabel();
                  } else if (e.key === "Escape") {
                    setDraftLabel(d?.label ?? "");
                    setEditingLabel(false);
                  }
                }}
              />
            </div>
          ) : showLabel && d?.label ? (
            <div
              className={`bp-edge-label is-z${zLevel}${isLifted ? " is-highlight" : ""}${isDimmed ? " is-dimmed" : ""}${isEditMode ? " is-editable" : ""}`}
              style={
                {
                  "--edge-color": strokeColor,
                  transform: `translate(-50%, -50%) translate(${labelPos.x}px, ${labelPos.y}px)`,
                } as CSSProperties
              }
              title={isEditMode ? `${d.label}（双击编辑文字）` : d.label}
              onPointerDown={(e) => {
                if (isEditMode) e.stopPropagation();
              }}
              onClick={(e) => {
                if (isEditMode) e.stopPropagation();
              }}
              onDoubleClick={(e) => {
                if (!isEditMode) return;
                e.stopPropagation();
                setEditingLabel(true);
              }}
            >
              <span className={`bp-edge-layer-tag is-z${zLevel}`}>Z{zLevel}</span>
              <span>{d.label}</span>
            </div>
          ) : (
            <button
              type="button"
              className="bp-edge-label is-z3 is-highlight bp-edge-label-add nodrag nopan"
              style={
                {
                  "--edge-color": "#ff7b00",
                  transform: `translate(-50%, -50%) translate(${labelPos.x}px, ${labelPos.y}px)`,
                } as CSSProperties
              }
              onClick={(e) => {
                e.stopPropagation();
                setEditingLabel(true);
              }}
            >
              + 标签
            </button>
          )}
        </EdgeLabelRenderer>
      )}
    </>
  );
}
