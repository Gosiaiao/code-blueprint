import { useEffect, useState } from "react";
import {
  resolveNodeStyle,
  type PortDirection,
  type PortSide,
} from "@code-blueprint/schema";
import { IconClose, IconDrill } from "../components/Icons";
import { RichText } from "../components/RichText";
import { listEdgeKinds, listNodeKinds } from "../layout/kindsCatalog";
import { useBlueprintStore } from "../store/useBlueprintStore";
import { CodeViewer } from "./CodeViewer";
import { EdgeEditorDrawer } from "./EdgeEditorDrawer";

const DEFAULT_WIDTH = 480;
const MIN_WIDTH = 340;

function getMaxWidth(viewportWidth: number): number {
  return Math.max(460, viewportWidth - 140);
}

export function InspectorDrawer() {
  const doc = useBlueprintStore((s) => s.document);
  const graphStack = useBlueprintStore((s) => s.graphStack);
  const mode = useBlueprintStore((s) => s.mode);
  const selectedNodeId = useBlueprintStore((s) => s.selectedNodeId);
  const selectedEdgeId = useBlueprintStore((s) => s.selectedEdgeId);
  const inspectorTab = useBlueprintStore((s) => s.inspectorTab);
  const inspectorWidth = useBlueprintStore((s) => s.inspectorWidth);
  const setInspectorTab = useBlueprintStore((s) => s.setInspectorTab);
  const setInspectorWidth = useBlueprintStore((s) => s.setInspectorWidth);
  const selectNode = useBlueprintStore((s) => s.selectNode);
  const selectEdge = useBlueprintStore((s) => s.selectEdge);
  const drillInto = useBlueprintStore((s) => s.drillInto);
  const updateNode = useBlueprintStore((s) => s.updateNode);
  const deleteNode = useBlueprintStore((s) => s.deleteNode);
  const addPort = useBlueprintStore((s) => s.addPort);
  const updatePort = useBlueprintStore((s) => s.updatePort);
  const deletePort = useBlueprintStore((s) => s.deletePort);
  const reorderPort = useBlueprintStore((s) => s.reorderPort);
  const materializeAutoPorts = useBlueprintStore((s) => s.materializeAutoPorts);
  const createAndBindSubgraph = useBlueprintStore((s) => s.createAndBindSubgraph);
  const openKindsModal = useBlueprintStore((s) => s.openKindsModal);

  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === "undefined" ? 1280 : window.innerWidth
  );
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const currentGraphId = graphStack[graphStack.length - 1];
  const currentGraph = doc && currentGraphId ? doc.graphs[currentGraphId] : null;
  if (!doc || !currentGraph) return null;

  const isEditMode = mode === "edit";
  const maxWidth = getMaxWidth(viewportWidth);
  const clampedWidth = Math.min(maxWidth, Math.max(MIN_WIDTH, inspectorWidth));
  const isExpanded = clampedWidth >= Math.round(viewportWidth * 0.6);

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    setDragging(true);
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMove = (ev: PointerEvent) => {
      const next = window.innerWidth - ev.clientX;
      const limit = getMaxWidth(window.innerWidth);
      setInspectorWidth(Math.min(limit, Math.max(MIN_WIDTH, next)));
    };

    const onUp = () => {
      setDragging(false);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  if (isEditMode && selectedEdgeId && !selectedNodeId) {
    return (
      <EdgeEditorDrawer
        graphId={currentGraph.id}
        edgeId={selectedEdgeId}
        width={clampedWidth}
        dragging={dragging}
        onResizePointerDown={handleResizePointerDown}
        onResetWidth={() => setInspectorWidth(DEFAULT_WIDTH)}
      />
    );
  }

  if (!selectedNodeId) return null;
  const node = currentGraph.nodes.find((n) => n.id === selectedNodeId);
  if (!node) return null;

  const handleToggleWide = () => {
    if (isExpanded) {
      setInspectorWidth(DEFAULT_WIDTH);
    } else {
      setInspectorWidth(Math.min(maxWidth, Math.round(viewportWidth * 0.68)));
    }
  };

  const nodeStyle = resolveNodeStyle(doc, node.kind);
  const fileEntry = node.source?.file ? doc.files?.[node.source.file] : undefined;
  const nodeKinds = listNodeKinds(doc);
  const edgeKinds = listEdgeKinds(doc);

  const incoming = currentGraph.edges
    .filter((e) => e.to === node.id)
    .map((e) => ({ edge: e, target: currentGraph.nodes.find((n) => n.id === e.from) }))
    .filter((item) => item.target);

  const outgoing = currentGraph.edges
    .filter((e) => e.from === node.id)
    .map((e) => ({ edge: e, target: currentGraph.nodes.find((n) => n.id === e.to) }))
    .filter((item) => item.target);

  const parseCsv = (val: string): string[] | undefined => {
    const items = val
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return items.length > 0 ? items : undefined;
  };

  return (
    <aside
      className="inspector-drawer"
      style={{ width: clampedWidth }}
      aria-label="节点检查器"
    >
      <div
        className={`inspector-resizer${dragging ? " is-dragging" : ""}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="调节检查器宽度"
        title="左右拖动调节宽度（双击恢复默认）"
        onPointerDown={handleResizePointerDown}
        onDoubleClick={() => setInspectorWidth(DEFAULT_WIDTH)}
      >
        <span className="inspector-resizer-grip" aria-hidden="true" />
      </div>

      <div className="inspector-head">
        <div className="inspector-title-wrap">
          <div className="inspector-meta-row">
            <span className="meta-chip meta-chip-accent">{nodeStyle.tag}</span>
            {node.source?.file && <span className="meta-chip">{node.source.file}</span>}
            {node.source?.lineRange && (
              <span className="meta-chip">
                L{node.source.lineRange[0]}–{node.source.lineRange[1]}
              </span>
            )}
          </div>
          <div className="inspector-name">{node.name}</div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {isEditMode && (
            <button
              type="button"
              className="btn-ind is-danger"
              style={{ height: 28, padding: "0 9px", fontSize: 11 }}
              onClick={() => deleteNode(currentGraph.id, node.id)}
              title="删除该节点及其关联连线"
            >
              删除
            </button>
          )}
          {node.subgraphId ? (
            <button
              type="button"
              className="btn-ind is-accent"
              style={{ height: 28, padding: "0 9px", fontSize: 11 }}
              onClick={() => drillInto(node.subgraphId!)}
            >
              <IconDrill />
              <span>进入子图</span>
            </button>
          ) : isEditMode ? (
            <button
              type="button"
              className="btn-ind"
              style={{ height: 28, padding: "0 9px", fontSize: 11 }}
              onClick={() => {
                const sid = createAndBindSubgraph(currentGraph.id, node.id);
                if (sid) drillInto(sid);
              }}
              title="为该节点创建并绑定一个新的子图"
            >
              <IconDrill />
              <span>+ 子图</span>
            </button>
          ) : null}
          <button
            type="button"
            className="btn-ind"
            style={{ width: 28, height: 28, padding: 0 }}
            onClick={() => selectNode(null)}
            title="关闭检查器"
          >
            <IconClose />
          </button>
        </div>
      </div>

      <div className="inspector-tabs-bar">
        <div className="task-log-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={inspectorTab === "detail"}
            className={`task-log-tab${inspectorTab === "detail" ? " active" : ""}`}
            onClick={() => setInspectorTab("detail")}
          >
            {isEditMode ? "属性与引脚" : "详解与依赖"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={inspectorTab === "source"}
            className={`task-log-tab${inspectorTab === "source" ? " active" : ""}`}
            onClick={() => setInspectorTab("source")}
          >
            {isEditMode ? "源码编辑" : "真实源码"}
          </button>
        </div>
        <span className="outline-tag">
          IN {incoming.length} / OUT {outgoing.length}
        </span>
      </div>

      <div className={`inspector-scroll${inspectorTab === "source" ? " is-source" : ""}`}>
        {inspectorTab === "detail" ? (
          isEditMode ? (
            <>
              <div className="insp-section">
                <div className="insp-label">NODE PROPERTIES</div>
                <label className="insp-field">
                  <span className="insp-field-label">节点 / 函数名 (name)</span>
                  <input
                    type="text"
                    className="insp-input"
                    value={node.name}
                    onChange={(e) =>
                      updateNode(currentGraph.id, node.id, { name: e.target.value })
                    }
                  />
                </label>

                <div className="insp-field-row">
                  <label className="insp-field" style={{ flex: 1 }}>
                    <span className="insp-label-row">
                      <span className="insp-field-label">类型 (kind)</span>
                      <button
                        type="button"
                        className="insp-inline-link"
                        onClick={() => openKindsModal("node")}
                      >
                        管理
                      </button>
                    </span>
                    <select
                      className="insp-select"
                      value={node.kind}
                      onChange={(e) =>
                        updateNode(currentGraph.id, node.id, { kind: e.target.value })
                      }
                    >
                      {nodeKinds.map((k) => (
                        <option key={k.key} value={k.key}>
                          {k.key} · {k.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="insp-field" style={{ flex: 1 }}>
                    <span className="insp-field-label">所属分组 (groupId)</span>
                    <select
                      className="insp-select"
                      value={node.groupId ?? ""}
                      onChange={(e) =>
                        updateNode(currentGraph.id, node.id, {
                          groupId: e.target.value || undefined,
                        })
                      }
                    >
                      <option value="">无分组</option>
                      {(currentGraph.groups ?? []).map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="insp-field">
                  <span className="insp-field-label">一句话摘要 (short)</span>
                  <input
                    type="text"
                    className="insp-input"
                    value={node.short}
                    onChange={(e) =>
                      updateNode(currentGraph.id, node.id, { short: e.target.value })
                    }
                  />
                </label>

                <label className="insp-field">
                  <span className="insp-field-label">详细说明 (plain)</span>
                  <textarea
                    className="insp-textarea"
                    rows={3}
                    value={node.plain ?? ""}
                    onChange={(e) =>
                      updateNode(currentGraph.id, node.id, {
                        plain: e.target.value || undefined,
                      })
                    }
                  />
                </label>

                <label className="insp-field">
                  <span className="insp-field-label">提示 / 避坑 (tip)</span>
                  <input
                    type="text"
                    className="insp-input"
                    value={node.tip ?? ""}
                    onChange={(e) =>
                      updateNode(currentGraph.id, node.id, {
                        tip: e.target.value || undefined,
                      })
                    }
                  />
                </label>

                <div className="insp-field-row">
                  <label className="insp-field" style={{ flex: 1 }}>
                    <span className="insp-field-label">读取 (comma 分隔)</span>
                    <input
                      type="text"
                      className="insp-input"
                      placeholder="deck, hand"
                      value={(node.reads ?? []).join(", ")}
                      onChange={(e) =>
                        updateNode(currentGraph.id, node.id, {
                          reads: parseCsv(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label className="insp-field" style={{ flex: 1 }}>
                    <span className="insp-field-label">写入 (comma 分隔)</span>
                    <input
                      type="text"
                      className="insp-input"
                      placeholder="c.damage, discarded"
                      value={(node.writes ?? []).join(", ")}
                      onChange={(e) =>
                        updateNode(currentGraph.id, node.id, {
                          writes: parseCsv(e.target.value),
                        })
                      }
                    />
                  </label>
                </div>
              </div>

              <div className="insp-section">
                <div className="insp-label-row">
                  <span className="insp-label">CUSTOM PINS / 自定义引脚</span>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <button
                      type="button"
                      className="insp-inline-link"
                      onClick={() => openKindsModal("edge")}
                    >
                      管理类型
                    </button>
                    <button
                      type="button"
                      className="btn-ind"
                      style={{ height: 22, padding: "0 7px", fontSize: 10.5 }}
                      onClick={() =>
                        addPort(currentGraph.id, node.id, {
                          label: "pin",
                          direction: "out",
                          side: "right",
                          kind: "call",
                        })
                      }
                    >
                      + 添加引脚
                    </button>
                  </div>
                </div>

                {(!node.ports || node.ports.length === 0) ? (
                  <div className="port-empty-box">
                    <div style={{ fontSize: 12, color: "var(--mute)" }}>
                      当前使用自动动态引脚。添加自定义引脚后可像 UE 蓝图一样精确命名、分侧与指定连线。
                    </div>
                    <button
                      type="button"
                      className="btn-ind"
                      style={{ height: 26, padding: "0 10px", fontSize: 11, alignSelf: "flex-start" }}
                      onClick={() => materializeAutoPorts(currentGraph.id, node.id)}
                    >
                      从现有连线转为自定义引脚
                    </button>
                  </div>
                ) : (
                  <div className="port-list">
                    {node.ports.map((port, pIdx) => (
                      <div key={port.id} className="port-row">
                        <input
                          type="text"
                          className="insp-input port-label-input"
                          value={port.label}
                          title={`引脚 ID: ${port.id}`}
                          onChange={(e) =>
                            updatePort(currentGraph.id, node.id, port.id, {
                              label: e.target.value,
                            })
                          }
                        />
                        <select
                          className="insp-select port-mini-select"
                          value={port.direction}
                          onChange={(e) =>
                            updatePort(currentGraph.id, node.id, port.id, {
                              direction: e.target.value as PortDirection,
                            })
                          }
                        >
                          <option value="in">IN</option>
                          <option value="out">OUT</option>
                        </select>
                        <select
                          className="insp-select port-mini-select"
                          value={port.side ?? (port.direction === "in" ? "left" : "right")}
                          onChange={(e) =>
                            updatePort(currentGraph.id, node.id, port.id, {
                              side: e.target.value as PortSide,
                            })
                          }
                        >
                          <option value="left">左</option>
                          <option value="right">右</option>
                          <option value="top">上</option>
                          <option value="bottom">下</option>
                        </select>
                        <select
                          className="insp-select port-mini-select"
                          value={port.kind ?? "call"}
                          onChange={(e) =>
                            updatePort(currentGraph.id, node.id, port.id, {
                              kind: e.target.value,
                            })
                          }
                        >
                          {edgeKinds.map((k) => (
                            <option key={k.key} value={k.key}>
                              {k.key} · {k.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn-ind"
                          style={{ width: 22, height: 26, padding: 0, fontSize: 10, flexShrink: 0 }}
                          disabled={pIdx === 0}
                          onClick={() => reorderPort(currentGraph.id, node.id, port.id, -1)}
                          title="上移引脚"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn-ind"
                          style={{ width: 22, height: 26, padding: 0, fontSize: 10, flexShrink: 0 }}
                          disabled={pIdx === node.ports!.length - 1}
                          onClick={() => reorderPort(currentGraph.id, node.id, port.id, 1)}
                          title="下移引脚"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="btn-ind is-danger"
                          style={{ width: 24, height: 26, padding: 0, flexShrink: 0 }}
                          onClick={() => deletePort(currentGraph.id, node.id, port.id)}
                          title="删除该引脚"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="insp-section">
                <div className="insp-label">CONNECTED EDGES (点击编辑连线)</div>
                <div className="dep-list">
                  {incoming.map(({ edge, target }) => (
                    <button
                      key={edge.id}
                      type="button"
                      className="dep-item"
                      onClick={() => selectEdge(edge.id)}
                    >
                      <span className="dep-name">← {target!.name}</span>
                      <span className="dep-meta">
                        {edge.kind ?? "call"}
                        {edge.label ? ` · ${edge.label}` : ""}
                      </span>
                    </button>
                  ))}
                  {outgoing.map(({ edge, target }) => (
                    <button
                      key={edge.id}
                      type="button"
                      className="dep-item"
                      onClick={() => selectEdge(edge.id)}
                    >
                      <span className="dep-name">→ {target!.name}</span>
                      <span className="dep-meta">
                        {edge.kind ?? "call"}
                        {edge.label ? ` · ${edge.label}` : ""}
                      </span>
                    </button>
                  ))}
                  {incoming.length === 0 && outgoing.length === 0 && (
                    <span style={{ fontSize: 12, color: "var(--mute)" }}>暂无连线</span>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="insp-section">
                <div className="insp-label">SUMMARY</div>
                <div className="insp-short">
                  <RichText text={node.short} nodeId={node.id} />
                </div>
                {node.plain && (
                  <div className="insp-plain">
                    <RichText text={node.plain} nodeId={node.id} />
                  </div>
                )}
                {node.tip && (
                  <div className="insp-tip">
                    <RichText text={node.tip} nodeId={node.id} />
                  </div>
                )}
              </div>

              {(node.reads?.length || node.writes?.length) && (
                <div className="insp-section">
                  <div className="insp-label">STATE READS / WRITES</div>
                  <div className="rw-grid">
                    <div className="rw-box">
                      <span className="outline-tag">READS ({node.reads?.length ?? 0})</span>
                      <div className="rw-chips">
                        {(node.reads ?? []).length > 0 ? (
                          node.reads!.map((v) => (
                            <span key={v} className="var-chip is-read">
                              {v}
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: 11, color: "var(--mute)" }}>无</span>
                        )}
                      </div>
                    </div>
                    <div className="rw-box">
                      <span className="outline-tag">WRITES ({node.writes?.length ?? 0})</span>
                      <div className="rw-chips">
                        {(node.writes ?? []).length > 0 ? (
                          node.writes!.map((v) => (
                            <span key={v} className="var-chip is-write">
                              {v}
                            </span>
                          ))
                        ) : (
                          <span style={{ fontSize: 11, color: "var(--mute)" }}>无</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="insp-section">
                <div className="insp-label">UPSTREAM CALLERS ({incoming.length})</div>
                {incoming.length > 0 ? (
                  <div className="dep-list">
                    {incoming.map(({ edge, target }) => (
                      <button
                        key={edge.id}
                        type="button"
                        className="dep-item"
                        onClick={() => selectNode(target!.id)}
                      >
                        <span className="dep-name">← {target!.name}</span>
                        <span className="dep-meta">
                          {edge.kind ?? "call"}
                          {edge.label ? ` · ${edge.label}` : ""}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: 12, color: "var(--mute)" }}>无上游调用节点</span>
                )}
              </div>

              <div className="insp-section">
                <div className="insp-label">DOWNSTREAM TARGETS ({outgoing.length})</div>
                {outgoing.length > 0 ? (
                  <div className="dep-list">
                    {outgoing.map(({ edge, target }) => (
                      <button
                        key={edge.id}
                        type="button"
                        className="dep-item"
                        onClick={() => selectNode(target!.id)}
                      >
                        <span className="dep-name">→ {target!.name}</span>
                        <span className="dep-meta">
                          {edge.kind ?? "call"}
                          {edge.label ? ` · ${edge.label}` : ""}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: 12, color: "var(--mute)" }}>无下游调用节点</span>
                )}
              </div>
            </>
          )
        ) : (
          <CodeViewer
            source={node.source}
            fileEntry={fileEntry}
            isWide={isExpanded}
            onToggleWide={handleToggleWide}
            editMode={isEditMode}
            graphId={currentGraph.id}
            nodeId={node.id}
            doc={doc}
          />
        )}
      </div>
    </aside>
  );
}
