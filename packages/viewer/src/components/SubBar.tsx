import { useMemo } from "react";
import { resolveEdgeStyle } from "@code-blueprint/schema";
import { IconUp } from "./Icons";
import { useBlueprintStore } from "../store/useBlueprintStore";

export function SubBar() {
  const document = useBlueprintStore((s) => s.document);
  const theme = useBlueprintStore((s) => s.theme);
  const graphStack = useBlueprintStore((s) => s.graphStack);
  const navigateBreadcrumb = useBlueprintStore((s) => s.navigateBreadcrumb);
  const goUp = useBlueprintStore((s) => s.goUp);
  const focusedNodeId = useBlueprintStore((s) => s.focusedNodeId);
  const selectNode = useBlueprintStore((s) => s.selectNode);
  const traceDepth = useBlueprintStore((s) => s.traceDepth);
  const setTraceDepth = useBlueprintStore((s) => s.setTraceDepth);
  const hiddenEdgeKinds = useBlueprintStore((s) => s.hiddenEdgeKinds);
  const toggleEdgeKind = useBlueprintStore((s) => s.toggleEdgeKind);
  const activeWalkthroughId = useBlueprintStore((s) => s.activeWalkthroughId);
  const startWalkthrough = useBlueprintStore((s) => s.startWalkthrough);
  const stopWalkthrough = useBlueprintStore((s) => s.stopWalkthrough);

  const currentGraphId = graphStack[graphStack.length - 1];
  const currentGraph = document && currentGraphId ? document.graphs[currentGraphId] : null;
  const focusedNode = currentGraph?.nodes.find((n) => n.id === focusedNodeId) ?? null;

  const edgeKindsInGraph = useMemo(() => {
    if (!document || !currentGraph) return [];
    const counts = new Map<string, number>();
    for (const edge of currentGraph.edges) {
      const k = edge.kind ?? "call";
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([kind, count]) => ({
      kind,
      count,
      style: resolveEdgeStyle(document, kind),
    }));
  }, [document, currentGraph]);

  if (!document || !currentGraph || graphStack.length === 0) return null;

  const hasWalkthroughs = (currentGraph.walkthroughs?.length ?? 0) > 0;

  return (
    <div className="subbar">
      <div className="breadcrumbs">
        {graphStack.length > 1 && (
          <button
            type="button"
            className="btn-ind"
            style={{ height: 24, padding: "0 8px", fontSize: 11 }}
            onClick={goUp}
          >
            <IconUp />
            <span>返回</span>
          </button>
        )}
        {graphStack.map((gid, idx) => {
          const g = document.graphs[gid];
          const isLast = idx === graphStack.length - 1;
          return (
            <span key={gid} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              {idx > 0 && <span className="crumb-sep">/</span>}
              <button
                type="button"
                className={`crumb-btn${isLast ? " active" : ""}`}
                onClick={() => navigateBreadcrumb(idx)}
              >
                <span className="crumb-idx">{String(idx + 1).padStart(2, "0")}</span>
                <span>{g?.title ?? gid}</span>
              </button>
            </span>
          );
        })}

        {edgeKindsInGraph.length > 0 && (
          <div className="edge-filter-chips" role="group" aria-label="连线语义过滤">
            {edgeKindsInGraph.map(({ kind, count, style }) => {
              const active = !hiddenEdgeKinds[kind];
              return (
                <button
                  key={kind}
                  type="button"
                  className={`filter-chip${active ? " active" : ""}`}
                  aria-pressed={active}
                  onClick={() => toggleEdgeKind(kind)}
                  title={`${active ? "隐藏" : "显示"} ${style.label}（${kind}）连线`}
                >
                  <span
                    className="filter-chip-dot"
                    style={{
                      background:
                        theme === "light" ? (style.colorLight ?? style.color) : style.color,
                    }}
                    aria-hidden="true"
                  />
                  <span>{kind}</span>
                  <span className="filter-chip-count">{count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="subbar-right">
        <div className="seg-group subbar-seg" role="group" aria-label="追踪深度">
          <button
            type="button"
            className={`seg-btn${traceDepth === "direct" ? " active" : ""}`}
            onClick={() => setTraceDepth("direct")}
            title="聚焦选中节点的直接上下游（1 层）"
          >
            1 层
          </button>
          <button
            type="button"
            className={`seg-btn${traceDepth === "chain" ? " active" : ""}`}
            onClick={() => setTraceDepth("chain")}
            title="BFS 全链路溯源与下游影响面追踪"
          >
            全链路
          </button>
        </div>

        {hasWalkthroughs && (
          <button
            type="button"
            className={`btn-ind${activeWalkthroughId ? " is-accent" : ""}`}
            style={{ height: 24, padding: "0 9px", fontSize: 11 }}
            onClick={() => (activeWalkthroughId ? stopWalkthrough() : startWalkthrough())}
          >
            <span>{activeWalkthroughId ? "■ 退出演示" : "▶ 单步演示"}</span>
          </button>
        )}

        {focusedNode && (
          <button
            type="button"
            className="tele-chip is-focus"
            style={{ cursor: "pointer" }}
            onClick={() => selectNode(null)}
            title="点击清除聚焦"
          >
            <span>{traceDepth === "chain" ? "CHAIN" : "FOCUS"}</span>
            <b>{focusedNode.name}</b>
            <span>×</span>
          </button>
        )}
      </div>
    </div>
  );
}
