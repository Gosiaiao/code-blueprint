import { Fragment, useMemo, type CSSProperties } from "react";
import { resolveNodeStyle, type BlueprintNode } from "@code-blueprint/schema";
import { useBlueprintStore } from "../store/useBlueprintStore";
import { parseRichTextSegments } from "../utils/richTextParse";

interface RichTextProps {
  text: string;
  nodeId?: string;
  className?: string;
}

interface NodeLookupMatch {
  graphId: string;
  node: BlueprintNode;
}

function normalizeToken(raw: string): string {
  return raw.trim().replace(/\(\s*\)$/, "");
}

function matchesVarList(token: string, vars?: string[]): boolean {
  if (!vars || vars.length === 0) return false;
  const cleaned = normalizeToken(token);
  const rootId = cleaned.split(/[.:[\s]/)[0];
  return vars.some((v) => {
    const nv = v.trim();
    return nv === cleaned || nv === rootId || (nv.endsWith("*") && cleaned.startsWith(nv.slice(0, -1)));
  });
}

/**
 * Semantic inline Markdown renderer with interactive blueprint node chips,
 * read/write state coloring, and file badges. Safe against HTML injection.
 */
export function RichText({ text, nodeId, className }: RichTextProps) {
  const doc = useBlueprintStore((s) => s.document);
  const graphStack = useBlueprintStore((s) => s.graphStack);
  const theme = useBlueprintStore((s) => s.theme);
  const jumpToNode = useBlueprintStore((s) => s.jumpToNode);
  const drillInto = useBlueprintStore((s) => s.drillInto);
  const setInspectorTab = useBlueprintStore((s) => s.setInspectorTab);

  const currentGraphId = graphStack[graphStack.length - 1];

  const lookup = useMemo(() => {
    const currentNodeMap = new Map<string, NodeLookupMatch>();
    const globalNodeMap = new Map<string, NodeLookupMatch>();
    const fileKeys = new Set<string>();
    const fileBasenames = new Set<string>();
    let currentNode: BlueprintNode | undefined;

    if (!doc) {
      return { currentNodeMap, globalNodeMap, fileKeys, fileBasenames, currentNode };
    }

    for (const fk of Object.keys(doc.files ?? {})) {
      fileKeys.add(fk);
      const base = fk.split(/[\\/]/).pop();
      if (base) fileBasenames.add(base);
    }

    const currentGraph = currentGraphId ? doc.graphs[currentGraphId] : undefined;
    if (currentGraph) {
      for (const n of currentGraph.nodes) {
        if (n.id === nodeId) currentNode = n;
        const entry: NodeLookupMatch = { graphId: currentGraph.id, node: n };
        currentNodeMap.set(n.name, entry);
        currentNodeMap.set(n.id, entry);
      }
    }

    for (const g of Object.values(doc.graphs)) {
      for (const n of g.nodes) {
        const entry: NodeLookupMatch = { graphId: g.id, node: n };
        if (!globalNodeMap.has(n.name)) globalNodeMap.set(n.name, entry);
        if (!globalNodeMap.has(n.id)) globalNodeMap.set(n.id, entry);
      }
    }

    return { currentNodeMap, globalNodeMap, fileKeys, fileBasenames, currentNode };
  }, [doc, currentGraphId, nodeId]);

  const segments = useMemo(() => parseRichTextSegments(text), [text]);

  const renderCodeToken = (rawValue: string, idx: number) => {
    const token = normalizeToken(rawValue);
    const match =
      lookup.currentNodeMap.get(token) ?? lookup.globalNodeMap.get(token);

    if (doc && match) {
      const style = resolveNodeStyle(doc, match.node.kind);
      const accent = theme === "light" ? (style.accentLight ?? style.accent) : style.accent;
      const isSelf = match.graphId === currentGraphId && match.node.id === nodeId;
      const title = isSelf
        ? match.node.subgraphId
          ? `点击下钻进入子图：${match.node.name}`
          : match.node.source?.file
            ? `点击查看源码：${match.node.name}`
            : match.node.short
        : `跳转至 ${match.node.name}（${match.node.short}）`;

      return (
        <button
          key={idx}
          type="button"
          className="rt-chip is-node"
          style={{ "--chip-accent": accent } as CSSProperties}
          title={title}
          onClick={(e) => {
            e.stopPropagation();
            if (isSelf && match.node.subgraphId) {
              drillInto(match.node.subgraphId);
            } else if (isSelf && match.node.source?.file) {
              setInspectorTab("source");
            } else {
              jumpToNode(match.graphId, match.node.id);
            }
          }}
        >
          <span className="rt-dot" style={{ background: accent }} aria-hidden="true" />
          <span>{rawValue}</span>
        </button>
      );
    }

    if (matchesVarList(token, lookup.currentNode?.writes)) {
      return (
        <code key={idx} className="rt-chip is-write" title="当前节点写入状态">
          {rawValue}
        </code>
      );
    }

    if (matchesVarList(token, lookup.currentNode?.reads)) {
      return (
        <code key={idx} className="rt-chip is-read" title="当前节点读取状态">
          {rawValue}
        </code>
      );
    }

    const baseName = token.split(/[\\/]/).pop() ?? token;
    if (lookup.fileKeys.has(token) || lookup.fileBasenames.has(baseName)) {
      return (
        <code key={idx} className="rt-chip is-file" title={`源码文件：${rawValue}`}>
          {rawValue}
        </code>
      );
    }

    return (
      <code key={idx} className="rt-chip is-code">
        {rawValue}
      </code>
    );
  };

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === "break") return <br key={idx} />;
        if (seg.type === "bold") return <strong key={idx}>{seg.value}</strong>;
        if (seg.type === "italic") return <em key={idx}>{seg.value}</em>;
        if (seg.type === "code") return renderCodeToken(seg.value, idx);
        return <Fragment key={idx}>{seg.value}</Fragment>;
      })}
    </span>
  );
}
