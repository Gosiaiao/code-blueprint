import { useEffect, useState } from "react";
import type { WalkthroughStep } from "@code-blueprint/schema";
import { IconClose } from "./Icons";
import { listEdgeKinds } from "../layout/kindsCatalog";
import { useBlueprintStore } from "../store/useBlueprintStore";

interface ViewWalkthroughModalProps {
  graphId: string;
  onClose: () => void;
}

function stateToText(state?: Record<string, string>): string {
  if (!state) return "";
  return Object.entries(state)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

function textToState(text: string): Record<string, string> | undefined {
  const obj: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const idx = line.indexOf("=");
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    if (k) obj[k] = v;
  }
  return Object.keys(obj).length > 0 ? obj : undefined;
}

export function ViewWalkthroughModal({ graphId, onClose }: ViewWalkthroughModalProps) {
  const doc = useBlueprintStore((s) => s.document);
  const addView = useBlueprintStore((s) => s.addView);
  const updateView = useBlueprintStore((s) => s.updateView);
  const deleteView = useBlueprintStore((s) => s.deleteView);
  const addWalkthrough = useBlueprintStore((s) => s.addWalkthrough);
  const updateWalkthrough = useBlueprintStore((s) => s.updateWalkthrough);
  const deleteWalkthrough = useBlueprintStore((s) => s.deleteWalkthrough);
  const startWalkthrough = useBlueprintStore((s) => s.startWalkthrough);

  const graph = doc?.graphs[graphId];
  const [tab, setTab] = useState<"views" | "walkthroughs">("views");
  const [selectedViewId, setSelectedViewId] = useState<string | null>(
    graph?.views?.[0]?.id ?? null
  );
  const [selectedWtId, setSelectedWtId] = useState<string | null>(
    graph?.walkthroughs?.[0]?.id ?? null
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (!doc || !graph) return null;

  const views = graph.views ?? [];
  const walkthroughs = graph.walkthroughs ?? [];
  const activeView = views.find((v) => v.id === selectedViewId) ?? views[0] ?? null;
  const activeWt =
    walkthroughs.find((w) => w.id === selectedWtId) ?? walkthroughs[0] ?? null;

  const toggleViewEdgeKind = (kind: string) => {
    if (!activeView) return;
    const curr = new Set(activeView.edgeKinds ?? []);
    if (curr.has(kind)) curr.delete(kind);
    else curr.add(kind);
    updateView(graphId, activeView.id, {
      edgeKinds: curr.size > 0 ? Array.from(curr) : undefined,
    });
  };

  const toggleViewNode = (nodeId: string) => {
    if (!activeView) return;
    const curr = new Set(activeView.nodeIds ?? []);
    if (curr.has(nodeId)) curr.delete(nodeId);
    else curr.add(nodeId);
    updateView(graphId, activeView.id, {
      nodeIds: curr.size > 0 ? Array.from(curr) : undefined,
    });
  };

  const updateStep = (idx: number, patch: Partial<WalkthroughStep>) => {
    if (!activeWt) return;
    const next = activeWt.steps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    updateWalkthrough(graphId, activeWt.id, { steps: next });
  };

  const moveStep = (idx: number, delta: -1 | 1) => {
    if (!activeWt) return;
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= activeWt.steps.length) return;
    const next = [...activeWt.steps];
    const tmp = next[idx];
    next[idx] = next[nextIdx];
    next[nextIdx] = tmp;
    updateWalkthrough(graphId, activeWt.id, { steps: next });
  };

  const removeStep = (idx: number) => {
    if (!activeWt) return;
    updateWalkthrough(graphId, activeWt.id, {
      steps: activeWt.steps.filter((_, i) => i !== idx),
    });
  };

  const appendStep = () => {
    if (!activeWt) return;
    const fallbackNode = graph.nodes[0]?.id ?? "";
    updateWalkthrough(graphId, activeWt.id, {
      steps: [...activeWt.steps, { nodeId: fallbackNode, text: "说明该步骤作用" }],
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="视角与剧本编辑"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-box">
        <div className="modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="edit-badge">CONFIG</span>
            <span style={{ fontWeight: 800, fontSize: 14 }}>
              预设视角与单步剧本 · {graph.title}
            </span>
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
              aria-selected={tab === "views"}
              className={`task-log-tab${tab === "views" ? " active" : ""}`}
              onClick={() => setTab("views")}
            >
              预设视角 ({views.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "walkthroughs"}
              className={`task-log-tab${tab === "walkthroughs" ? " active" : ""}`}
              onClick={() => setTab("walkthroughs")}
            >
              单步剧本 ({walkthroughs.length})
            </button>
          </div>
          <span className="outline-tag">自动保存并支持 Ctrl+Z 撤销</span>
        </div>

        <div className="modal-body">
          {tab === "views" ? (
            <div className="modal-split">
              <div className="modal-list">
                <button
                  type="button"
                  className="btn-ind is-accent"
                  style={{ width: "100%", height: 28, fontSize: 11.5 }}
                  onClick={() => {
                    const id = addView(graphId);
                    if (id) setSelectedViewId(id);
                  }}
                >
                  + 新建视角
                </button>
                {views.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className={`modal-list-item${activeView?.id === v.id ? " active" : ""}`}
                    onClick={() => setSelectedViewId(v.id)}
                  >
                    <span>{v.name}</span>
                    <span className="outline-tag">{v.nodeIds?.length ?? "ALL"}</span>
                  </button>
                ))}
                {views.length === 0 && (
                  <span style={{ fontSize: 11.5, color: "var(--mute)", padding: 6 }}>
                    暂无视角
                  </span>
                )}
              </div>

              <div className="modal-editor">
                {activeView ? (
                  <>
                    <div className="insp-field-row">
                      <label className="insp-field" style={{ flex: 1 }}>
                        <span className="insp-field-label">视角名称</span>
                        <input
                          type="text"
                          className="insp-input"
                          value={activeView.name}
                          onChange={(e) =>
                            updateView(graphId, activeView.id, { name: e.target.value })
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="btn-ind is-danger"
                        style={{ height: 29, padding: "0 10px", fontSize: 11.5 }}
                        onClick={() => {
                          deleteView(graphId, activeView.id);
                          setSelectedViewId(null);
                        }}
                      >
                        删除视角
                      </button>
                    </div>

                    <div className="insp-field">
                      <span className="insp-field-label">
                        限定连线类型（不选表示不限）
                      </span>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {listEdgeKinds(doc).map((k) => {
                          const on = Boolean(activeView.edgeKinds?.includes(k.key));
                          return (
                            <button
                              key={k.key}
                              type="button"
                              className={`btn-ind${on ? " is-active" : ""}`}
                              style={{ height: 25, padding: "0 9px", fontSize: 11 }}
                              onClick={() => toggleViewEdgeKind(k.key)}
                              title={k.label}
                            >
                              {k.key}
                              {k.isCustom ? ` (${k.label})` : ""}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="insp-field">
                      <div className="insp-label-row">
                        <span className="insp-field-label">
                          限定节点范围（不选表示全部节点）
                        </span>
                        <div style={{ display: "flex", gap: 5 }}>
                          <button
                            type="button"
                            className="btn-ind"
                            style={{ height: 22, padding: "0 7px", fontSize: 10.5 }}
                            onClick={() =>
                              updateView(graphId, activeView.id, {
                                nodeIds: graph.nodes.map((n) => n.id),
                              })
                            }
                          >
                            全选
                          </button>
                          <button
                            type="button"
                            className="btn-ind"
                            style={{ height: 22, padding: "0 7px", fontSize: 10.5 }}
                            onClick={() =>
                              updateView(graphId, activeView.id, { nodeIds: undefined })
                            }
                          >
                            清空
                          </button>
                        </div>
                      </div>
                      <div className="modal-node-checklist">
                        {graph.nodes.map((n) => {
                          const checked = Boolean(activeView.nodeIds?.includes(n.id));
                          return (
                            <label key={n.id} className="modal-check-item">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleViewNode(n.id)}
                              />
                              <span>{n.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={{ color: "var(--mute)", fontSize: 12.5 }}>
                    点击左侧「+ 新建视角」创建预设过滤视角（会出现在顶栏 Tab）。
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="modal-split">
              <div className="modal-list">
                <button
                  type="button"
                  className="btn-ind is-accent"
                  style={{ width: "100%", height: 28, fontSize: 11.5 }}
                  onClick={() => {
                    const id = addWalkthrough(graphId);
                    if (id) setSelectedWtId(id);
                  }}
                >
                  + 新建剧本
                </button>
                {walkthroughs.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    className={`modal-list-item${activeWt?.id === w.id ? " active" : ""}`}
                    onClick={() => setSelectedWtId(w.id)}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                      {w.title}
                    </span>
                    <span className="outline-tag">{w.steps.length}</span>
                  </button>
                ))}
                {walkthroughs.length === 0 && (
                  <span style={{ fontSize: 11.5, color: "var(--mute)", padding: 6 }}>
                    暂无剧本
                  </span>
                )}
              </div>

              <div className="modal-editor">
                {activeWt ? (
                  <>
                    <div className="insp-field-row">
                      <label className="insp-field" style={{ flex: 1 }}>
                        <span className="insp-field-label">剧本标题</span>
                        <input
                          type="text"
                          className="insp-input"
                          value={activeWt.title}
                          onChange={(e) =>
                            updateWalkthrough(graphId, activeWt.id, {
                              title: e.target.value,
                            })
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="btn-ind"
                        style={{ height: 29, padding: "0 10px", fontSize: 11.5 }}
                        onClick={() => {
                          startWalkthrough(activeWt.id);
                          onClose();
                        }}
                      >
                        ▶ 立即预览
                      </button>
                      <button
                        type="button"
                        className="btn-ind is-danger"
                        style={{ height: 29, padding: "0 10px", fontSize: 11.5 }}
                        onClick={() => {
                          deleteWalkthrough(graphId, activeWt.id);
                          setSelectedWtId(null);
                        }}
                      >
                        删除
                      </button>
                    </div>

                    <div className="modal-steps-list">
                      {activeWt.steps.map((step, idx) => (
                        <div key={`${idx}:${step.nodeId}`} className="modal-step-card">
                          <div className="insp-label-row">
                            <span className="solid-tag">STEP {idx + 1}</span>
                            <div style={{ display: "flex", gap: 4 }}>
                              <button
                                type="button"
                                className="btn-ind"
                                style={{ width: 24, height: 24, padding: 0, fontSize: 11 }}
                                disabled={idx === 0}
                                onClick={() => moveStep(idx, -1)}
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                className="btn-ind"
                                style={{ width: 24, height: 24, padding: 0, fontSize: 11 }}
                                disabled={idx === activeWt.steps.length - 1}
                                onClick={() => moveStep(idx, 1)}
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                className="btn-ind is-danger"
                                style={{ width: 24, height: 24, padding: 0, fontSize: 12 }}
                                onClick={() => removeStep(idx)}
                              >
                                ×
                              </button>
                            </div>
                          </div>

                          <div className="insp-field-row">
                            <label className="insp-field" style={{ flex: 1 }}>
                              <span className="insp-field-label">聚焦节点</span>
                              <select
                                className="insp-select"
                                value={step.nodeId}
                                onChange={(e) =>
                                  updateStep(idx, { nodeId: e.target.value })
                                }
                              >
                                {graph.nodes.map((n) => (
                                  <option key={n.id} value={n.id}>
                                    {n.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="insp-field" style={{ flex: 1 }}>
                              <span className="insp-field-label">跃迁高亮连线 (可选)</span>
                              <select
                                className="insp-select"
                                value={step.edgeId ?? ""}
                                onChange={(e) =>
                                  updateStep(idx, {
                                    edgeId: e.target.value || undefined,
                                  })
                                }
                              >
                                <option value="">无 / 自动匹配</option>
                                {graph.edges.map((e) => (
                                  <option key={e.id} value={e.id}>
                                    {e.from} → {e.to} {e.label ? `(${e.label})` : ""}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>

                          <label className="insp-field">
                            <span className="insp-field-label">解说文案</span>
                            <textarea
                              className="insp-textarea"
                              rows={2}
                              value={step.text}
                              onChange={(e) => updateStep(idx, { text: e.target.value })}
                            />
                          </label>

                          <label className="insp-field">
                            <span className="insp-field-label">
                              状态看板（每行 key=value）
                            </span>
                            <textarea
                              className="insp-textarea"
                              rows={2}
                              style={{ fontFamily: "var(--mono)", fontSize: 11 }}
                              placeholder={"phase=emit\nsignal=task_completed"}
                              value={stateToText(step.state)}
                              onChange={(e) =>
                                updateStep(idx, { state: textToState(e.target.value) })
                              }
                            />
                          </label>
                        </div>
                      ))}

                      <button
                        type="button"
                        className="btn-ind"
                        style={{ height: 28, fontSize: 11.5, alignSelf: "flex-start" }}
                        onClick={appendStep}
                      >
                        + 添加步骤
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ color: "var(--mute)", fontSize: 12.5 }}>
                    点击左侧「+ 新建剧本」编写单步模拟演示。
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
