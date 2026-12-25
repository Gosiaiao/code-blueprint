import { useEffect, useState, type CSSProperties } from "react";
import { NodeResizer, type NodeProps } from "@xyflow/react";
import type { GroupBoxData } from "../layout/elkLayout";
import { useBlueprintStore } from "../store/useBlueprintStore";

const GROUP_COLORS = ["#ff7b00", "#b9e432", "#38bdf8", "#eab308", "#9aa0a8"];

export function BlueprintGroupBox({ data }: NodeProps) {
  const { group, orderIndex, memberCount } = data as GroupBoxData;
  const mode = useBlueprintStore((s) => s.mode);
  const graphStack = useBlueprintStore((s) => s.graphStack);
  const updateGroup = useBlueprintStore((s) => s.updateGroup);
  const deleteGroup = useBlueprintStore((s) => s.deleteGroup);

  const isEditMode = mode === "edit";
  const currentGraphId = graphStack[graphStack.length - 1];
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(group.title);

  useEffect(() => {
    setDraftTitle(group.title);
  }, [group.title]);

  const commitTitle = () => {
    setEditing(false);
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== group.title && currentGraphId) {
      updateGroup(currentGraphId, group.id, { title: trimmed });
    } else {
      setDraftTitle(group.title);
    }
  };

  const style = {
    "--group-color": group.color ?? "var(--ink)",
  } as CSSProperties;

  return (
    <div className="bp-group" style={style}>
      {isEditMode && (
        <NodeResizer
          isVisible
          minWidth={260}
          minHeight={140}
          lineClassName="bp-group-resize-line"
          handleClassName="bp-group-resize-handle"
          onResizeEnd={(_evt, params) => {
            if (!currentGraphId) return;
            updateGroup(currentGraphId, group.id, {
              size: {
                width: Math.round(params.width),
                height: Math.round(params.height),
              },
            });
          }}
        />
      )}
      <span className="tick tick-tr" aria-hidden="true" />
      <span className="tick tick-bl" aria-hidden="true" />
      <span className="tick tick-br" aria-hidden="true" />
      <div className="bp-group-header">
        <span className="bp-group-idx">{String(orderIndex).padStart(2, "0")}</span>
        {editing && isEditMode ? (
          <input
            type="text"
            className="bp-group-title-input nodrag nopan"
            value={draftTitle}
            autoFocus
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitTitle();
              } else if (e.key === "Escape") {
                setDraftTitle(group.title);
                setEditing(false);
              }
            }}
          />
        ) : (
          <span
            className={`bp-group-title${isEditMode ? " is-editable" : ""}`}
            title={isEditMode ? "双击重命名分组" : group.title}
            onDoubleClick={(e) => {
              if (!isEditMode) return;
              e.stopPropagation();
              setEditing(true);
            }}
          >
            {group.title}
          </span>
        )}

        {isEditMode && currentGraphId && (
          <div className="bp-group-actions nodrag nopan">
            {GROUP_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={`bp-group-swatch${(group.color ?? "") === color ? " active" : ""}`}
                style={{ background: color }}
                title={`切换分组颜色 ${color}`}
                onClick={(e) => {
                  e.stopPropagation();
                  updateGroup(currentGraphId, group.id, { color });
                }}
              />
            ))}
            <button
              type="button"
              className="bp-group-del"
              title="删除分组框（保留组内节点）"
              onClick={(e) => {
                e.stopPropagation();
                deleteGroup(currentGraphId, group.id);
              }}
            >
              ×
            </button>
          </div>
        )}
      </div>
      {isEditMode && memberCount === 0 && (
        <div className="bp-group-empty-hint">拖入节点到此分组框 · 拖动边缘可调大小</div>
      )}
    </div>
  );
}
