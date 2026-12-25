import { useEffect, useMemo, useRef, useState } from "react";
import type { EdgeStyle, KindStyle } from "@code-blueprint/schema";
import { IconClose } from "./Icons";
import { deriveLightColor, listEdgeKinds, listNodeKinds } from "../layout/kindsCatalog";
import { useBlueprintStore } from "../store/useBlueprintStore";

interface CustomKindsModalProps {
  onClose: () => void;
}

const COLOR_SWATCHES = [
  "#ff7b00",
  "#b9e432",
  "#38bdf8",
  "#eab308",
  "#c084fc",
  "#f43f5e",
  "#14b8a6",
  "#9aa0a8",
];

function sanitizeKindKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function toPickerHex(value: string, fallback = "#c084fc"): string {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : fallback;
}

export function CustomKindsModal({ onClose }: CustomKindsModalProps) {
  const doc = useBlueprintStore((s) => s.document);
  const theme = useBlueprintStore((s) => s.theme);
  const tab = useBlueprintStore((s) => s.kindsModalTab);
  const openKindsModal = useBlueprintStore((s) => s.openKindsModal);
  const upsertCustomEdgeKind = useBlueprintStore((s) => s.upsertCustomEdgeKind);
  const deleteCustomEdgeKind = useBlueprintStore((s) => s.deleteCustomEdgeKind);
  const upsertCustomNodeKind = useBlueprintStore((s) => s.upsertCustomNodeKind);
  const deleteCustomNodeKind = useBlueprintStore((s) => s.deleteCustomNodeKind);

  const edgeKinds = useMemo(() => (doc ? listEdgeKinds(doc) : []), [doc]);
  const nodeKinds = useMemo(() => (doc ? listNodeKinds(doc) : []), [doc]);

  const [selectedEdgeKey, setSelectedEdgeKey] = useState<string>(edgeKinds[0]?.key ?? "call");
  const [selectedNodeKey, setSelectedNodeKey] = useState<string>(nodeKinds[0]?.key ?? "function");

  const [newKeyInput, setNewKeyInput] = useState("");
  const [newLabelInput, setNewLabelInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const manualLightKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    setFormError(null);
  }, [tab]);

  const usageStats = useMemo(() => {
    const edgeCounts = new Map<string, number>();
    const portCounts = new Map<string, number>();
    const nodeCounts = new Map<string, number>();
    if (!doc) return { edgeCounts, portCounts, nodeCounts };
    for (const graph of Object.values(doc.graphs)) {
      for (const edge of graph.edges) {
        const k = edge.kind ?? "call";
        edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
      }
      for (const node of graph.nodes) {
        nodeCounts.set(node.kind, (nodeCounts.get(node.kind) ?? 0) + 1);
        for (const port of node.ports ?? []) {
          const pk = port.kind ?? "call";
          portCounts.set(pk, (portCounts.get(pk) ?? 0) + 1);
        }
      }
    }
    return { edgeCounts, portCounts, nodeCounts };
  }, [doc]);

  if (!doc) return null;

  const activeEdge = edgeKinds.find((k) => k.key === selectedEdgeKey) ?? edgeKinds[0] ?? null;
  const activeNode = nodeKinds.find((k) => k.key === selectedNodeKey) ?? nodeKinds[0] ?? null;

  const handleCreate = () => {
    const cleanKey = sanitizeKindKey(newKeyInput);
    if (!cleanKey) {
      setFormError("请输入有效的英文/数字 ID（如 rpc 或 boss_ai）");
      return;
    }
    if (tab === "edge") {
      if (edgeKinds.some((k) => k.key === cleanKey)) {
        setFormError(`连线类型 "${cleanKey}" 已存在`);
        return;
      }
      const label = newLabelInput.trim() || cleanKey.toUpperCase();
      upsertCustomEdgeKind(cleanKey, {
        label,
        color: "#c084fc",
        colorLight: deriveLightColor("#c084fc"),
        dashed: false,
        animated: false,
        handleRole: "main",
      });
      setSelectedEdgeKey(cleanKey);
    } else {
      if (nodeKinds.some((k) => k.key === cleanKey)) {
        setFormError(`节点类型 "${cleanKey}" 已存在`);
        return;
      }
      const label = newLabelInput.trim() || cleanKey;
      upsertCustomNodeKind(cleanKey, {
        label,
        tag: cleanKey.toUpperCase().slice(0, 6),
        accent: "#c084fc",
        accentLight: deriveLightColor("#c084fc"),
      });
      setSelectedNodeKey(cleanKey);
    }
    setNewKeyInput("");
    setNewLabelInput("");
    setFormError(null);
  };

  const patchEdgeKind = (patch: Partial<EdgeStyle>) => {
    if (!activeEdge) return;
    upsertCustomEdgeKind(activeEdge.key, {
      label: patch.label ?? activeEdge.label,
      color: patch.color ?? activeEdge.color,
      colorLight: patch.colorLight ?? activeEdge.colorLight,
      dashed: patch.dashed ?? activeEdge.dashed,
      animated: patch.animated ?? activeEdge.animated,
      handleRole: patch.handleRole ?? activeEdge.handleRole,
    });
  };

  const patchNodeKind = (patch: Partial<KindStyle>) => {
    if (!activeNode) return;
    upsertCustomNodeKind(activeNode.key, {
      label: patch.label ?? activeNode.label,
      tag: patch.tag ?? activeNode.tag,
      accent: patch.accent ?? activeNode.accent,
      accentLight: patch.accentLight ?? activeNode.accentLight,
    });
  };

  const activeEdgePreviewColor = activeEdge
    ? theme === "light"
      ? activeEdge.colorLight
      : activeEdge.color
    : "#9aa0a8";

  const activeNodePreviewColor = activeNode
    ? theme === "light"
      ? activeNode.accentLight
      : activeNode.accent
    : "#8b95a5";

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="自定义类型管理"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-box">
        <div className="modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="edit-badge">KINDS</span>
            <span style={{ fontWeight: 800, fontSize: 14 }}>自定义类型管理</span>
          </div>
          <button
            type="button"
            className="btn-ind"
            style={{ width: 28, height: 28, padding: 0 }}
            onClick={onClose}
            title="关闭 (Esc)"
          >
            <IconClose />
          </button>
        </div>

        <div className="inspector-tabs-bar">
          <div className="task-log-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "edge"}
              className={`task-log-tab${tab === "edge" ? " active" : ""}`}
              onClick={() => openKindsModal("edge")}
            >
              连线 / 引脚类型 ({edgeKinds.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "node"}
              className={`task-log-tab${tab === "node" ? " active" : ""}`}
              onClick={() => openKindsModal("node")}
            >
              节点类型 ({nodeKinds.length})
            </button>
          </div>
          <span className="outline-tag">
            自动同步扇形菜单 · 属性面板 · 视角过滤
          </span>
        </div>

        <div className="modal-body">
          <div className="modal-split">
            <div className="modal-list">
              <div className="kind-create-box">
                <span className="insp-field-label">
                  {tab === "edge" ? "+ 新建连线 / 引脚类型" : "+ 新建节点类型"}
                </span>
                <input
                  type="text"
                  className="insp-input"
                  style={{ height: 26, fontFamily: "var(--mono)", fontSize: 11 }}
                  placeholder={tab === "edge" ? "ID，如 rpc" : "ID，如 boss_ai"}
                  value={newKeyInput}
                  onChange={(e) => {
                    setNewKeyInput(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreate();
                  }}
                />
                <input
                  type="text"
                  className="insp-input"
                  style={{ height: 26, fontSize: 11.5 }}
                  placeholder={tab === "edge" ? "显示名，如 远程调用" : "显示名，如 Boss AI"}
                  value={newLabelInput}
                  onChange={(e) => setNewLabelInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreate();
                  }}
                />
                {formError && <div className="kind-err">{formError}</div>}
                <button
                  type="button"
                  className="btn-ind is-accent"
                  style={{ height: 26, fontSize: 11, justifyContent: "center" }}
                  onClick={handleCreate}
                >
                  + 创建
                </button>
              </div>

              {tab === "edge"
                ? edgeKinds.map((item) => {
                    const dotColor = theme === "light" ? item.colorLight : item.color;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={`modal-list-item${activeEdge?.key === item.key ? " active" : ""}`}
                        onClick={() => setSelectedEdgeKey(item.key)}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <span
                            className="filter-chip-dot"
                            style={{ background: dotColor, flexShrink: 0 }}
                            aria-hidden="true"
                          />
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {item.label}
                          </span>
                          <span style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--mute)" }}>
                            {item.key}
                          </span>
                        </span>
                        <span className={`kind-badge${item.isCustom ? " is-custom" : item.isOverridden ? " is-override" : ""}`}>
                          {item.isCustom ? "自定义" : item.isOverridden ? "已覆写" : "内置"}
                        </span>
                      </button>
                    );
                  })
                : nodeKinds.map((item) => {
                    const dotColor = theme === "light" ? item.accentLight : item.accent;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={`modal-list-item${activeNode?.key === item.key ? " active" : ""}`}
                        onClick={() => setSelectedNodeKey(item.key)}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <span
                            className="filter-chip-dot"
                            style={{ background: dotColor, flexShrink: 0 }}
                            aria-hidden="true"
                          />
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {item.label}
                          </span>
                          <span style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--mute)" }}>
                            {item.key}
                          </span>
                        </span>
                        <span className={`kind-badge${item.isCustom ? " is-custom" : item.isOverridden ? " is-override" : ""}`}>
                          {item.isCustom ? "自定义" : item.isOverridden ? "已覆写" : "内置"}
                        </span>
                      </button>
                    );
                  })}
            </div>

            <div className="modal-editor">
              {tab === "edge" && activeEdge ? (
                <>
                  <div className="kind-preview-box">
                    <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                      <svg width="160" height="26" viewBox="0 0 160 26" aria-hidden="true">
                        <line
                          x1="6"
                          y1="13"
                          x2="142"
                          y2="13"
                          stroke={activeEdgePreviewColor}
                          strokeWidth="2.5"
                          strokeDasharray={activeEdge.dashed ? "6 4" : undefined}
                        />
                        <polygon points="140,7 154,13 140,19" fill={activeEdgePreviewColor} />
                      </svg>
                      <span
                        className={`bp-radial-petal${activeEdge.dashed ? " is-dashed" : ""}`}
                        style={{
                          position: "relative",
                          opacity: 1,
                          animation: "none",
                          transform: "none",
                          borderColor: activeEdgePreviewColor,
                          cursor: "default",
                        }}
                      >
                        <span
                          className="bp-radial-dot"
                          style={{ background: activeEdgePreviewColor }}
                        />
                        <span className="bp-radial-tag">{activeEdge.tag}</span>
                      </span>
                    </div>
                    <span className="outline-tag">
                      引用: {usageStats.edgeCounts.get(activeEdge.key) ?? 0} 条边 ·{" "}
                      {usageStats.portCounts.get(activeEdge.key) ?? 0} 个引脚
                    </span>
                  </div>

                  <div className="insp-field-row">
                    <label className="insp-field" style={{ flex: 1 }}>
                      <span className="insp-field-label">类型 ID (不可更改)</span>
                      <input
                        type="text"
                        className="insp-input"
                        style={{ fontFamily: "var(--mono)", opacity: 0.72 }}
                        value={activeEdge.key}
                        readOnly
                      />
                    </label>
                    <label className="insp-field" style={{ flex: 1 }}>
                      <span className="insp-field-label">显示名称 (label)</span>
                      <input
                        type="text"
                        className="insp-input"
                        value={activeEdge.label}
                        onChange={(e) => patchEdgeKind({ label: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="insp-field">
                    <span className="insp-field-label">暗色主色 (color · LOCKDOWN)</span>
                    <div className="kind-color-row">
                      <input
                        type="color"
                        className="kind-color-picker"
                        value={toPickerHex(activeEdge.color)}
                        onChange={(e) => {
                          const next = e.target.value;
                          const synced = manualLightKeysRef.current.has(`edge:${activeEdge.key}`)
                            ? {}
                            : { colorLight: deriveLightColor(next) };
                          patchEdgeKind({ color: next, ...synced });
                        }}
                      />
                      <input
                        type="text"
                        className="insp-input"
                        style={{ width: 112, fontFamily: "var(--mono)" }}
                        value={activeEdge.color}
                        onChange={(e) => {
                          const next = e.target.value;
                          const synced = manualLightKeysRef.current.has(`edge:${activeEdge.key}`)
                            ? {}
                            : { colorLight: deriveLightColor(next) };
                          patchEdgeKind({ color: next, ...synced });
                        }}
                      />
                      <div className="kind-swatches">
                        {COLOR_SWATCHES.map((sw) => (
                          <button
                            key={sw}
                            type="button"
                            className={`kind-swatch${activeEdge.color.toLowerCase() === sw ? " active" : ""}`}
                            style={{ background: sw }}
                            title={sw}
                            onClick={() => {
                              const synced = manualLightKeysRef.current.has(`edge:${activeEdge.key}`)
                                ? {}
                                : { colorLight: deriveLightColor(sw) };
                              patchEdgeKind({ color: sw, ...synced });
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="insp-field">
                    <span className="insp-field-label">亮色主色 (colorLight · DAY)</span>
                    <div className="kind-color-row">
                      <input
                        type="color"
                        className="kind-color-picker"
                        value={toPickerHex(activeEdge.colorLight)}
                        onChange={(e) => {
                          manualLightKeysRef.current.add(`edge:${activeEdge.key}`);
                          patchEdgeKind({ colorLight: e.target.value });
                        }}
                      />
                      <input
                        type="text"
                        className="insp-input"
                        style={{ width: 112, fontFamily: "var(--mono)" }}
                        value={activeEdge.colorLight}
                        onChange={(e) => {
                          manualLightKeysRef.current.add(`edge:${activeEdge.key}`);
                          patchEdgeKind({ colorLight: e.target.value });
                        }}
                      />
                      <button
                        type="button"
                        className="btn-ind"
                        style={{ height: 29, fontSize: 11 }}
                        onClick={() => {
                          manualLightKeysRef.current.delete(`edge:${activeEdge.key}`);
                          patchEdgeKind({ colorLight: deriveLightColor(activeEdge.color) });
                        }}
                      >
                        自动暗化
                      </button>
                    </div>
                  </div>

                  <div className="insp-field-row" style={{ flexWrap: "wrap" }}>
                    <label className="insp-field" style={{ minWidth: 220, flex: 1 }}>
                      <span className="insp-field-label">走线槽位角色 (handleRole)</span>
                      <select
                        className="insp-select"
                        value={activeEdge.handleRole}
                        onChange={(e) =>
                          patchEdgeKind({
                            handleRole: e.target.value as EdgeStyle["handleRole"],
                          })
                        }
                      >
                        <option value="main">main（主干 · 左右 / Z1–Z2）</option>
                        <option value="event">event（事件 · 顶部 / Z2）</option>
                        <option value="loop">loop（回绕 · 底部 / Z3）</option>
                      </select>
                    </label>
                    <label className="insp-checkbox-row">
                      <input
                        type="checkbox"
                        checked={activeEdge.dashed}
                        onChange={(e) => patchEdgeKind({ dashed: e.target.checked })}
                      />
                      <span>虚线 (dashed)</span>
                    </label>
                    <label className="insp-checkbox-row">
                      <input
                        type="checkbox"
                        checked={activeEdge.animated}
                        onChange={(e) => patchEdgeKind({ animated: e.target.checked })}
                      />
                      <span>流动动画 (animated)</span>
                    </label>
                  </div>

                  <div className="kind-footer-bar">
                    {activeEdge.isOverridden && (
                      <button
                        type="button"
                        className="btn-ind"
                        style={{ height: 28, fontSize: 11.5 }}
                        onClick={() => deleteCustomEdgeKind(activeEdge.key)}
                      >
                        恢复内置默认
                      </button>
                    )}
                    {activeEdge.isCustom && (
                      <>
                        <button
                          type="button"
                          className="btn-ind is-danger"
                          style={{ height: 28, fontSize: 11.5 }}
                          onClick={() => {
                            const keyToRemove = activeEdge.key;
                            deleteCustomEdgeKind(keyToRemove);
                            setSelectedEdgeKey("call");
                          }}
                        >
                          删除自定义类型
                        </button>
                        <span style={{ fontSize: 11, color: "var(--mute)" }}>
                          删除后已引用该类型的边与引脚会自动回退为 call
                        </span>
                      </>
                    )}
                  </div>
                </>
              ) : tab === "node" && activeNode ? (
                <>
                  <div className="kind-preview-box">
                    <div
                      className="kind-node-preview"
                      style={{ borderLeft: `3px solid ${activeNodePreviewColor}` }}
                    >
                      <span
                        className="meta-chip"
                        style={{
                          borderColor: activeNodePreviewColor,
                          color: activeNodePreviewColor,
                        }}
                      >
                        {activeNode.tag}
                      </span>
                      <span style={{ fontWeight: 700, fontSize: 13 }}>{activeNode.label}</span>
                    </div>
                    <span className="outline-tag">
                      引用: {usageStats.nodeCounts.get(activeNode.key) ?? 0} 个节点
                    </span>
                  </div>

                  <div className="insp-field-row">
                    <label className="insp-field" style={{ flex: 1 }}>
                      <span className="insp-field-label">类型 ID (不可更改)</span>
                      <input
                        type="text"
                        className="insp-input"
                        style={{ fontFamily: "var(--mono)", opacity: 0.72 }}
                        value={activeNode.key}
                        readOnly
                      />
                    </label>
                    <label className="insp-field" style={{ flex: 1 }}>
                      <span className="insp-field-label">中文名称 (label)</span>
                      <input
                        type="text"
                        className="insp-input"
                        value={activeNode.label}
                        onChange={(e) => patchNodeKind({ label: e.target.value })}
                      />
                    </label>
                    <label className="insp-field" style={{ width: 130 }}>
                      <span className="insp-field-label">卡片徽标 (tag)</span>
                      <input
                        type="text"
                        className="insp-input"
                        style={{ fontFamily: "var(--mono)", textTransform: "uppercase" }}
                        value={activeNode.tag}
                        onChange={(e) => patchNodeKind({ tag: e.target.value.toUpperCase() })}
                      />
                    </label>
                  </div>

                  <div className="insp-field">
                    <span className="insp-field-label">暗色强调色 (accent · LOCKDOWN)</span>
                    <div className="kind-color-row">
                      <input
                        type="color"
                        className="kind-color-picker"
                        value={toPickerHex(activeNode.accent)}
                        onChange={(e) => {
                          const next = e.target.value;
                          const synced = manualLightKeysRef.current.has(`node:${activeNode.key}`)
                            ? {}
                            : { accentLight: deriveLightColor(next) };
                          patchNodeKind({ accent: next, ...synced });
                        }}
                      />
                      <input
                        type="text"
                        className="insp-input"
                        style={{ width: 112, fontFamily: "var(--mono)" }}
                        value={activeNode.accent}
                        onChange={(e) => {
                          const next = e.target.value;
                          const synced = manualLightKeysRef.current.has(`node:${activeNode.key}`)
                            ? {}
                            : { accentLight: deriveLightColor(next) };
                          patchNodeKind({ accent: next, ...synced });
                        }}
                      />
                      <div className="kind-swatches">
                        {COLOR_SWATCHES.map((sw) => (
                          <button
                            key={sw}
                            type="button"
                            className={`kind-swatch${activeNode.accent.toLowerCase() === sw ? " active" : ""}`}
                            style={{ background: sw }}
                            title={sw}
                            onClick={() => {
                              const synced = manualLightKeysRef.current.has(`node:${activeNode.key}`)
                                ? {}
                                : { accentLight: deriveLightColor(sw) };
                              patchNodeKind({ accent: sw, ...synced });
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="insp-field">
                    <span className="insp-field-label">亮色强调色 (accentLight · DAY)</span>
                    <div className="kind-color-row">
                      <input
                        type="color"
                        className="kind-color-picker"
                        value={toPickerHex(activeNode.accentLight)}
                        onChange={(e) => {
                          manualLightKeysRef.current.add(`node:${activeNode.key}`);
                          patchNodeKind({ accentLight: e.target.value });
                        }}
                      />
                      <input
                        type="text"
                        className="insp-input"
                        style={{ width: 112, fontFamily: "var(--mono)" }}
                        value={activeNode.accentLight}
                        onChange={(e) => {
                          manualLightKeysRef.current.add(`node:${activeNode.key}`);
                          patchNodeKind({ accentLight: e.target.value });
                        }}
                      />
                      <button
                        type="button"
                        className="btn-ind"
                        style={{ height: 29, fontSize: 11 }}
                        onClick={() => {
                          manualLightKeysRef.current.delete(`node:${activeNode.key}`);
                          patchNodeKind({ accentLight: deriveLightColor(activeNode.accent) });
                        }}
                      >
                        自动暗化
                      </button>
                    </div>
                  </div>

                  <div className="kind-footer-bar">
                    {activeNode.isOverridden && (
                      <button
                        type="button"
                        className="btn-ind"
                        style={{ height: 28, fontSize: 11.5 }}
                        onClick={() => deleteCustomNodeKind(activeNode.key)}
                      >
                        恢复内置默认
                      </button>
                    )}
                    {activeNode.isCustom && (
                      <>
                        <button
                          type="button"
                          className="btn-ind is-danger"
                          style={{ height: 28, fontSize: 11.5 }}
                          onClick={() => {
                            const keyToRemove = activeNode.key;
                            deleteCustomNodeKind(keyToRemove);
                            setSelectedNodeKey("function");
                          }}
                        >
                          删除自定义类型
                        </button>
                        <span style={{ fontSize: 11, color: "var(--mute)" }}>
                          删除后已使用该类型的节点会自动回退为 function
                        </span>
                      </>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
