import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { BlueprintNodeData, DynamicPin } from "../layout/elkLayout";
import {
  CUSTOM_PORT_PREFIX,
  computeCardGeometry,
  detectEdgeFollowPin,
  type EdgeFollowHit,
} from "../layout/pinManager";
import { useBlueprintStore } from "../store/useBlueprintStore";
import { PinRadialMenu } from "./PinRadialMenu";

function sideToPosition(side: DynamicPin["side"]): Position {
  if (side === "left") return Position.Left;
  if (side === "right") return Position.Right;
  if (side === "top") return Position.Top;
  return Position.Bottom;
}

const DEFAULT_SIDE_DIR: Record<DynamicPin["side"], "in" | "out"> = {
  left: "in",
  right: "out",
  top: "out",
  bottom: "out",
};

export function BlueprintNodeCard({ data }: NodeProps) {
  const d = data as BlueprintNodeData;
  const theme = useBlueprintStore((s) => s.theme);
  const mode = useBlueprintStore((s) => s.mode);
  const graphStack = useBlueprintStore((s) => s.graphStack);
  const drillInto = useBlueprintStore((s) => s.drillInto);
  const addPort = useBlueprintStore((s) => s.addPort);
  const deletePort = useBlueprintStore((s) => s.deletePort);
  const currentGraphId = graphStack[graphStack.length - 1];
  const {
    bpNode,
    kindTag,
    isSelected,
    isRelated,
    isDimmed,
    isWalkthroughCurrent,
    hasSubgraph,
    pins,
  } = d;

  const isEditMode = mode === "edit";
  const accent = theme === "light" ? d.accentLight : d.accent;
  const geom = useMemo(() => computeCardGeometry(bpNode, isEditMode), [bpNode, isEditMode]);
  const hasCustomPins = pins.some((p) => p.isCustom);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const [ghostPin, setGhostPin] = useState<EdgeFollowHit | null>(null);
  const [pendingRadial, setPendingRadial] = useState<EdgeFollowHit | null>(null);

  useEffect(() => {
    if (!isEditMode) {
      setGhostPin(null);
      setPendingRadial(null);
    }
  }, [isEditMode]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isEditMode || !cardRef.current || pendingRadial) return;
    if (e.buttons !== 0) {
      if (ghostPin) setGhostPin(null);
      return;
    }
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(".bp-handle") ||
      targetEl?.closest(".bp-node-drill") ||
      targetEl?.closest(".bp-radial-anchor")
    ) {
      if (ghostPin) setGhostPin(null);
      return;
    }

    const rect = cardRef.current.getBoundingClientRect();
    const hit = detectEdgeFollowPin(
      e.clientX - rect.left,
      e.clientY - rect.top,
      rect.width,
      rect.height,
      pins
    );

    if (!hit) {
      if (ghostPin) setGhostPin(null);
      return;
    }

    setGhostPin((prev) =>
      prev && prev.side === hit.side && Math.abs(prev.ratio - hit.ratio) < 0.006
        ? prev
        : hit
    );
  };

  const handlePointerLeave = () => {
    if (!pendingRadial && ghostPin) setGhostPin(null);
  };

  const handleOpenRadial = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!ghostPin) return;
    setPendingRadial(ghostPin);
    setGhostPin(null);
  };

  const handlePinContextMenu = (e: React.MouseEvent, pin: DynamicPin) => {
    if (!isEditMode || !currentGraphId) return;
    e.preventDefault();
    e.stopPropagation();
    if (pin.isCustom && pin.id.startsWith(CUSTOM_PORT_PREFIX)) {
      const rawPortId = pin.id.slice(CUSTOM_PORT_PREFIX.length);
      deletePort(currentGraphId, bpNode.id, rawPortId);
    }
  };

  const style = {
    "--node-accent": accent,
    ...(hasCustomPins ? { minHeight: geom.totalHeight } : {}),
  } as CSSProperties;

  const reads = bpNode.reads?.slice(0, 2) ?? [];
  const writes = bpNode.writes?.slice(0, 2) ?? [];
  const lineRange = bpNode.source?.lineRange;

  const classNames = ["bp-node"];
  if (isWalkthroughCurrent) classNames.push("is-wt-current");
  else if (isSelected) classNames.push("is-selected");
  else if (isRelated) classNames.push("is-related");
  if (isDimmed) classNames.push("is-dimmed");
  if (hasCustomPins) classNames.push("has-custom-pins");
  if (isEditMode) classNames.push("is-pin-drop-zone");
  if (pendingRadial) classNames.push("has-radial-open");

  const buildEdgeStyle = (side: DynamicPin["side"], ratio: number): CSSProperties =>
    side === "left" || side === "right"
      ? { top: `${(ratio * 100).toFixed(2)}%` }
      : { left: `${(ratio * 100).toFixed(2)}%` };

  return (
    <div
      ref={cardRef}
      className={classNames.join(" ")}
      style={style}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      {/* Handles: uniform sequential pins managed by PinManager */}
      {pins.map((pin) => {
        const isVert = pin.side === "left" || pin.side === "right";
        const pinColor =
          theme === "light" ? (pin.accentColorLight ?? pin.accentColor) : pin.accentColor;
        const pinStyle: CSSProperties = {
          ...(isVert
            ? { top: `${(pin.ratio * 100).toFixed(2)}%` }
            : { left: `${(pin.ratio * 100).toFixed(2)}%` }),
          ...(pin.isCustom && pinColor ? { borderColor: pinColor } : {}),
        };
        const zClass =
          pin.zLevel === 3
            ? "bp-handle-z3"
            : pin.zLevel === 2
              ? "bp-handle-z2"
              : "bp-handle-z1";
        return (
          <Handle
            key={pin.id}
            id={pin.id}
            type={pin.type}
            position={sideToPosition(pin.side)}
            style={pinStyle}
            className={`bp-handle ${zClass}${isEditMode ? " is-editable" : ""}${pin.isCustom ? " is-custom" : ""}`}
            isConnectable={isEditMode}
            title={isEditMode && pin.isCustom ? "左键拖动连线 · 右键删除引脚" : undefined}
            onContextMenu={(e) => handlePinContextMenu(e, pin)}
          />
        );
      })}

      {/* Smooth mouse-following square "+" pin; clicking opens pop-out menu & appends in order */}
      {isEditMode && currentGraphId && ghostPin && !pendingRadial && (
        <button
          type="button"
          className={`bp-ghost-pin is-${ghostPin.side} nodrag nopan`}
          style={buildEdgeStyle(ghostPin.side, ghostPin.ratio)}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={handleOpenRadial}
          title="左键弹出选择类型并按顺序添加引脚"
        >
          <span className="bp-ghost-pin-plus" aria-hidden="true">
            +
          </span>
        </button>
      )}

      {/* Backdrop-free outward pop-out type menu */}
      {isEditMode && currentGraphId && pendingRadial && (
        <PinRadialMenu
          side={pendingRadial.side}
          anchorStyle={buildEdgeStyle(pendingRadial.side, pendingRadial.ratio)}
          defaultDirection={DEFAULT_SIDE_DIR[pendingRadial.side]}
          onPick={({ kind, direction, label }) => {
            addPort(currentGraphId, bpNode.id, {
              label,
              direction,
              side: pendingRadial.side,
              kind,
            });
            setPendingRadial(null);
          }}
          onClose={() => setPendingRadial(null)}
        />
      )}

      <div className="bp-node-head">
        <span className="bp-node-name" title={bpNode.name}>
          {bpNode.name}
        </span>
        <div className="bp-node-badges">
          {hasSubgraph && bpNode.subgraphId && (
            <button
              type="button"
              className="bp-node-drill nodrag"
              title="下钻进入子图（也可直接双击卡片）"
              onClick={(e) => {
                e.stopPropagation();
                drillInto(bpNode.subgraphId!);
              }}
            >
              ⤵ 子图
            </button>
          )}
          <span className="bp-node-kind">{kindTag}</span>
        </div>
      </div>

      <div className="bp-node-body">
        <div className="bp-node-short" title={bpNode.short}>
          {bpNode.short}
        </div>

        {(reads.length > 0 || writes.length > 0 || lineRange) && (
          <div className="bp-node-foot">
            <div className="bp-node-rw">
              {reads.map((r) => (
                <span key={`r:${r}`} className="bp-rw-chip is-read" title={`读取 ${r}`}>
                  R:{r}
                </span>
              ))}
              {writes.map((w) => (
                <span key={`w:${w}`} className="bp-rw-chip is-write" title={`写入 ${w}`}>
                  W:{w}
                </span>
              ))}
            </div>
            {lineRange && (
              <span className="bp-node-line">
                L{lineRange[0]}–{lineRange[1]}
              </span>
            )}
          </div>
        )}

        {geom.pinBandHeight > 0 && (
          <div
            className={`bp-custom-pin-spacer${isEditMode ? " is-edit-band" : ""}`}
            style={{ height: geom.pinBandHeight }}
            aria-hidden="true"
          />
        )}
      </div>

      {/* Inline UE-style custom pin labels strictly aligned to PinManager ratios */}
      {hasCustomPins && (
        <div className="bp-pin-labels-layer" aria-hidden="true">
          {pins
            .filter((p) => p.isCustom)
            .map((pin) => {
              const isVert = pin.side === "left" || pin.side === "right";
              const pinColor =
                theme === "light" ? (pin.accentColorLight ?? pin.accentColor) : pin.accentColor;
              const posStyle: CSSProperties = isVert
                ? { top: `${(pin.ratio * 100).toFixed(2)}%` }
                : { left: `${(pin.ratio * 100).toFixed(2)}%` };
              return (
                <span
                  key={`lbl:${pin.id}`}
                  className={`bp-pin-label is-${pin.side}`}
                  style={posStyle}
                  title={isEditMode ? `${pin.label}（右键删除引脚）` : pin.label}
                  onContextMenu={(e) => handlePinContextMenu(e, pin)}
                >
                  {pin.side !== "right" && (
                    <span
                      className="bp-pin-dot"
                      style={{ background: pinColor ?? "var(--ink-2)" }}
                    />
                  )}
                  <span className="bp-pin-text">{pin.label}</span>
                  {pin.side === "right" && (
                    <span
                      className="bp-pin-dot"
                      style={{ background: pinColor ?? "var(--ink-2)" }}
                    />
                  )}
                </span>
              );
            })}
        </div>
      )}
    </div>
  );
}
