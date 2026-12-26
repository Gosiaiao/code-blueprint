import { IconFit, IconLayers, IconReset } from "../components/Icons";
import type { ZLevel } from "../layout/elkLayout";
import type { EdgeLabelMode } from "../store/useBlueprintStore";

interface CanvasToolbarsProps {
  isEditMode: boolean;
  layouting: boolean;
  selectedNodeIdsCount: number;
  historyLen: number;
  futureLen: number;
  showGroups: boolean;
  showMiniMap: boolean;
  visibleZLevels: Record<ZLevel, boolean>;
  edgeLabelMode: EdgeLabelMode;
  isXrayActive: boolean;
  onAddNode: () => void;
  onAddGroup: () => void;
  onOpenConfigModal: () => void;
  onOpenKindsModal: () => void;
  onDeleteSelectedBulk: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onRelayout: () => void;
  onFitView: () => void;
  onToggleGroups: () => void;
  onToggleZLevel: (level: ZLevel) => void;
  onSetEdgeLabelMode: (mode: EdgeLabelMode) => void;
  onToggleXray: () => void;
  onToggleMiniMap: () => void;
}

export function CanvasToolbars({
  isEditMode,
  layouting,
  selectedNodeIdsCount,
  historyLen,
  futureLen,
  showGroups,
  showMiniMap,
  visibleZLevels,
  edgeLabelMode,
  isXrayActive,
  onAddNode,
  onAddGroup,
  onOpenConfigModal,
  onOpenKindsModal,
  onDeleteSelectedBulk,
  onUndo,
  onRedo,
  onRelayout,
  onFitView,
  onToggleGroups,
  onToggleZLevel,
  onSetEdgeLabelMode,
  onToggleXray,
  onToggleMiniMap,
}: CanvasToolbarsProps) {
  return (
    <>
      {isEditMode && (
        <div className="edit-toolbar" role="toolbar" aria-label="编辑工具栏">
          <span className="edit-badge">EDIT</span>
          <button
            type="button"
            className="btn-ind is-accent"
            style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
            onClick={onAddNode}
          >
            + 新建函数
          </button>
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 9px", fontSize: 11.5 }}
            onClick={onAddGroup}
          >
            + 分组
          </button>
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 9px", fontSize: 11.5 }}
            onClick={onOpenConfigModal}
          >
            视角 / 剧本
          </button>
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 9px", fontSize: 11.5 }}
            onClick={onOpenKindsModal}
          >
            自定义类型
          </button>
          {selectedNodeIdsCount > 1 && (
            <button
              type="button"
              className="btn-ind is-danger"
              style={{ height: 28, padding: "0 9px", fontSize: 11.5 }}
              onClick={onDeleteSelectedBulk}
            >
              批量删除 ({selectedNodeIdsCount})
            </button>
          )}
          <span className="toolbar-sep" aria-hidden="true" />
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 8px", fontSize: 11.5 }}
            disabled={historyLen === 0}
            onClick={onUndo}
            title="撤销 (Ctrl+Z)"
          >
            撤销
          </button>
          <button
            type="button"
            className="btn-ind"
            style={{ height: 28, padding: "0 8px", fontSize: 11.5 }}
            disabled={futureLen === 0}
            onClick={onRedo}
            title="重做 (Ctrl+Y)"
          >
            重做
          </button>
          <span className="edit-hint">
            右键菜单 · 滑到边缘加引脚 · 右键引脚删 · Shift框选 · Ctrl+C/V
          </span>
        </div>
      )}

      <div className="canvas-toolbar">
        <button
          type="button"
          className="btn-ind"
          onClick={onRelayout}
          title="清除手动拖动坐标并重新执行 ELK 自动排版"
        >
          <IconReset />
          <span>{layouting ? "排版中..." : "重排布局"}</span>
        </button>
        <button
          type="button"
          className="btn-ind"
          onClick={onFitView}
          title="缩放并居中全部节点"
        >
          <IconFit />
          <span>适应画布</span>
        </button>
        <button
          type="button"
          className={`btn-ind${showGroups ? " is-active" : ""}`}
          onClick={onToggleGroups}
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
              onClick={() => onToggleZLevel(lvl)}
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
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              className={`seg-btn${edgeLabelMode === m ? " active" : ""}`}
              onClick={() => onSetEdgeLabelMode(m)}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="toolbar-sep" aria-hidden="true" />

        <button
          type="button"
          className={`btn-ind${isXrayActive ? " is-accent" : ""}`}
          onClick={onToggleXray}
          title="透视模式：虚化前景函数块（也可按住 X 键瞬时透视）"
        >
          <span>X-RAY</span>
        </button>

        <button
          type="button"
          className={`btn-ind${showMiniMap ? " is-active" : ""}`}
          onClick={onToggleMiniMap}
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
    </>
  );
}
