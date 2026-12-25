import type { BlueprintPort } from "@code-blueprint/schema";
import { IconClose } from "../components/Icons";
import { listEdgeKinds } from "../layout/kindsCatalog";
import { useBlueprintStore } from "../store/useBlueprintStore";

interface EdgeEditorDrawerProps {
  graphId: string;
  edgeId: string;
  width: number;
  dragging: boolean;
  onResizePointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResetWidth: () => void;
}

export function EdgeEditorDrawer({
  graphId,
  edgeId,
  width,
  dragging,
  onResizePointerDown,
  onResetWidth,
}: EdgeEditorDrawerProps) {
  const doc = useBlueprintStore((s) => s.document);
  const selectEdge = useBlueprintStore((s) => s.selectEdge);
  const selectNode = useBlueprintStore((s) => s.selectNode);
  const updateEdge = useBlueprintStore((s) => s.updateEdge);
  const deleteEdge = useBlueprintStore((s) => s.deleteEdge);
  const openKindsModal = useBlueprintStore((s) => s.openKindsModal);

  const graph = doc?.graphs[graphId];
  const edge = graph?.edges.find((e) => e.id === edgeId);
  if (!doc || !graph || !edge) return null;

  const edgeKinds = listEdgeKinds(doc);

  const fromNode = graph.nodes.find((n) => n.id === edge.from);
  const toNode = graph.nodes.find((n) => n.id === edge.to);
  const fromOutPorts: BlueprintPort[] = (fromNode?.ports ?? []).filter(
    (p) => p.direction === "out"
  );
  const toInPorts: BlueprintPort[] = (toNode?.ports ?? []).filter((p) => p.direction === "in");

  const handleReverse = () => {
    updateEdge(graphId, edge.id, {
      from: edge.to,
      to: edge.from,
      fromPort: edge.toPort,
      toPort: edge.fromPort,
    });
  };

  return (
    <aside className="inspector-drawer" style={{ width }} aria-label="连线编辑器">
      <div
        className={`inspector-resizer${dragging ? " is-dragging" : ""}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="调节检查器宽度"
        title="左右拖动调节宽度（双击恢复默认）"
        onPointerDown={onResizePointerDown}
        onDoubleClick={onResetWidth}
      >
        <span className="inspector-resizer-grip" aria-hidden="true" />
      </div>

      <div className="inspector-head">
        <div className="inspector-title-wrap">
          <div className="inspector-meta-row">
            <span className="meta-chip meta-chip-accent">EDGE</span>
            <span className="meta-chip">{edge.kind ?? "call"}</span>
          </div>
          <div className="inspector-name">
            {fromNode?.name ?? edge.from} → {toNode?.name ?? edge.to}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            className="btn-ind is-danger"
            style={{ height: 28, padding: "0 9px", fontSize: 11 }}
            onClick={() => deleteEdge(graphId, edge.id)}
          >
            删除连线
          </button>
          <button
            type="button"
            className="btn-ind"
            style={{ width: 28, height: 28, padding: 0 }}
            onClick={() => selectEdge(null)}
            title="关闭连线编辑器"
          >
            <IconClose />
          </button>
        </div>
      </div>

      <div className="inspector-scroll">
        <div className="insp-section">
          <div className="insp-label">EDGE PROPERTIES</div>

          <label className="insp-field">
            <span className="insp-field-label">连线文字说明 (label)</span>
            <input
              type="text"
              className="insp-input"
              placeholder="例如：触发暴击 / 返回牌堆"
              value={edge.label ?? ""}
              onChange={(e) =>
                updateEdge(graphId, edge.id, {
                  label: e.target.value || undefined,
                })
              }
            />
          </label>

          <div className="insp-field-row">
            <label className="insp-field" style={{ flex: 1 }}>
              <span className="insp-label-row">
                <span className="insp-field-label">语义类型 (kind)</span>
                <button
                  type="button"
                  className="insp-inline-link"
                  onClick={() => openKindsModal("edge")}
                >
                  管理类型
                </button>
              </span>
              <select
                className="insp-select"
                value={edge.kind ?? "call"}
                onChange={(e) => updateEdge(graphId, edge.id, { kind: e.target.value })}
              >
                {edgeKinds.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.key} · {k.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="insp-checkbox-row" style={{ marginTop: 18 }}>
              <input
                type="checkbox"
                checked={Boolean(edge.dashed)}
                onChange={(e) => updateEdge(graphId, edge.id, { dashed: e.target.checked })}
              />
              <span>虚线</span>
            </label>
          </div>
        </div>

        <div className="insp-section">
          <div className="insp-label">ENDPOINTS & PINS</div>

          <div className="insp-field-row">
            <label className="insp-field" style={{ flex: 1 }}>
              <span className="insp-field-label">起点节点 (from)</span>
              <select
                className="insp-select"
                value={edge.from}
                onChange={(e) =>
                  updateEdge(graphId, edge.id, { from: e.target.value, fromPort: undefined })
                }
              >
                {graph.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
            {fromOutPorts.length > 0 && (
              <label className="insp-field" style={{ width: 120 }}>
                <span className="insp-field-label">出口引脚</span>
                <select
                  className="insp-select"
                  value={edge.fromPort ?? ""}
                  onChange={(e) =>
                    updateEdge(graphId, edge.id, {
                      fromPort: e.target.value || undefined,
                    })
                  }
                >
                  <option value="">自动</option>
                  {fromOutPorts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="insp-field-row">
            <label className="insp-field" style={{ flex: 1 }}>
              <span className="insp-field-label">终点节点 (to)</span>
              <select
                className="insp-select"
                value={edge.to}
                onChange={(e) =>
                  updateEdge(graphId, edge.id, { to: e.target.value, toPort: undefined })
                }
              >
                {graph.nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
            {toInPorts.length > 0 && (
              <label className="insp-field" style={{ width: 120 }}>
                <span className="insp-field-label">入口引脚</span>
                <select
                  className="insp-select"
                  value={edge.toPort ?? ""}
                  onChange={(e) =>
                    updateEdge(graphId, edge.id, {
                      toPort: e.target.value || undefined,
                    })
                  }
                >
                  <option value="">自动</option>
                  {toInPorts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
            <button
              type="button"
              className="btn-ind"
              style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
              onClick={handleReverse}
            >
              ⇄ 反转方向
            </button>
            {fromNode && (
              <button
                type="button"
                className="btn-ind"
                style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
                onClick={() => selectNode(fromNode.id)}
              >
                编辑起点
              </button>
            )}
            {toNode && (
              <button
                type="button"
                className="btn-ind"
                style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
                onClick={() => selectNode(toNode.id)}
              >
                编辑终点
              </button>
            )}
          </div>
        </div>

        <div className="insp-section">
          <div className="insp-label">EDGE ID</div>
          <div className="outline-tag" style={{ alignSelf: "flex-start" }}>
            {edge.id}
          </div>
        </div>
      </div>
    </aside>
  );
}
