import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PortDirection, PortSide } from "@code-blueprint/schema";
import { computeRadialPetalPositions, listEdgeKinds } from "../layout/kindsCatalog";
import { useBlueprintStore } from "../store/useBlueprintStore";

interface PinRadialMenuProps {
  side: PortSide;
  anchorStyle: CSSProperties;
  defaultDirection: PortDirection;
  onPick: (choice: { kind: string; direction: PortDirection; label: string }) => void;
  onClose: () => void;
}

/**
 * Backdrop-free outward pop-out type menu anchored on the clicked edge pin.
 * Dynamically reflects built-in edge kinds (including `async`) and `meta.customEdgeKinds`.
 */
export function PinRadialMenu({
  side,
  anchorStyle,
  defaultDirection,
  onPick,
  onClose,
}: PinRadialMenuProps) {
  const doc = useBlueprintStore((s) => s.document);
  const theme = useBlueprintStore((s) => s.theme);
  const [direction, setDirection] = useState<PortDirection>(defaultDirection);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo(() => (doc ? listEdgeKinds(doc) : []), [doc]);
  const positions = useMemo(
    () => computeRadialPetalPositions(side, items.length),
    [side, items.length]
  );

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && wrapRef.current.contains(e.target as Node)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  return (
    <div
      ref={wrapRef}
      className={`bp-radial-anchor is-${side} nodrag nopan`}
      style={anchorStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      role="menu"
      aria-label="选择新引脚类型"
    >
      {items.map((item, idx) => {
        const pos = positions[idx] ?? { tx: 0, ty: 0 };
        const petalColor = theme === "light" ? item.colorLight : item.color;
        return (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            className={`bp-radial-petal${item.dashed ? " is-dashed" : ""}`}
            style={
              {
                "--petal-color": petalColor,
                "--tx": `${pos.tx.toFixed(1)}px`,
                "--ty": `${pos.ty.toFixed(1)}px`,
                "--delay": `${idx * 24}ms`,
              } as CSSProperties
            }
            onClick={() => {
              const label =
                item.key === "call"
                  ? direction
                  : item.isCustom
                    ? item.label.trim() || item.key
                    : item.key;
              onPick({ kind: item.key, direction, label });
            }}
            title={`按顺序添加 ${direction.toUpperCase()} · ${item.label} (${item.key}) 引脚`}
          >
            <span className="bp-radial-dot" style={{ background: petalColor }} />
            <span className="bp-radial-tag">{item.tag}</span>
          </button>
        );
      })}

      <button
        type="button"
        className={`bp-radial-hub${direction === "in" ? " is-in" : " is-out"}`}
        onClick={() => setDirection((prev) => (prev === "in" ? "out" : "in"))}
        title="点击切换输入 / 输出方向 (IN ↔ OUT)"
      >
        {direction.toUpperCase()}
      </button>
    </div>
  );
}
