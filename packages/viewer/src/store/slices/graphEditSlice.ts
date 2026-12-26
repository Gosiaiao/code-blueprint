import {
  PRESETS,
  makeDeterministicEdgeId,
  type BlueprintGroup,
  type BlueprintNode,
  type BlueprintPort,
  type BlueprintView,
  type EdgeStyle,
  type KindStyle,
  type NormalizedBlueprintEdge,
  type NormalizedBlueprintGraph,
  type Walkthrough,
} from "@code-blueprint/schema";
import type { StateCreator } from "zustand";
import {
  appendPortToNode,
  materializeNodePorts,
  removePortFromNode,
  reorderPortOnNode,
  updatePortOnNode,
} from "../../layout/pinManager";
import { cloneJson, makeUniqueId, type MutateDocFn } from "../storeHelpers";
import type { BlueprintState } from "../useBlueprintStore";

export interface GraphEditSlice {
  clipboard: { nodes: BlueprintNode[]; edges: NormalizedBlueprintEdge[] } | null;

  upsertCustomEdgeKind: (key: string, style: EdgeStyle) => void;
  deleteCustomEdgeKind: (key: string) => void;
  upsertCustomNodeKind: (key: string, style: KindStyle) => void;
  deleteCustomNodeKind: (key: string) => void;

  addNode: (
    graphId: string,
    partial?: {
      name?: string;
      kind?: string;
      position?: { x: number; y: number };
      groupId?: string;
      withDefaultPorts?: boolean;
    }
  ) => string | null;
  updateNode: (graphId: string, nodeId: string, patch: Partial<BlueprintNode>) => void;
  deleteNode: (graphId: string, nodeId: string) => void;
  deleteNodesBulk: (graphId: string, nodeIds: string[]) => void;
  copyNodes: (graphId: string, nodeIds: string[]) => void;
  pasteNodes: (
    graphId: string,
    offset?: { x: number; y: number },
    anchorPos?: { x: number; y: number }
  ) => string[];
  duplicateNode: (graphId: string, nodeId: string) => string | null;

  addGroup: (
    graphId: string,
    title: string,
    color?: string,
    position?: { x: number; y: number }
  ) => string | null;
  assignNodeGroup: (
    graphId: string,
    nodeId: string,
    newGroupId: string | undefined,
    nextPosition: { x: number; y: number }
  ) => void;
  updateGroup: (graphId: string, groupId: string, patch: Partial<BlueprintGroup>) => void;
  deleteGroup: (graphId: string, groupId: string) => void;

  addPort: (
    graphId: string,
    nodeId: string,
    port: Omit<BlueprintPort, "id"> & { id?: string }
  ) => string | null;
  updatePort: (
    graphId: string,
    nodeId: string,
    portId: string,
    patch: Partial<BlueprintPort>
  ) => void;
  deletePort: (graphId: string, nodeId: string, portId: string) => void;
  reorderPort: (graphId: string, nodeId: string, portId: string, delta: -1 | 1) => void;
  materializeAutoPorts: (graphId: string, nodeId: string) => void;
  createAndBindSubgraph: (graphId: string, nodeId: string) => string | null;

  addView: (graphId: string, view?: Partial<BlueprintView>) => string | null;
  updateView: (graphId: string, viewId: string, patch: Partial<BlueprintView>) => void;
  deleteView: (graphId: string, viewId: string) => void;
  addWalkthrough: (graphId: string, wt?: Partial<Walkthrough>) => string | null;
  updateWalkthrough: (graphId: string, wtId: string, patch: Partial<Walkthrough>) => void;
  deleteWalkthrough: (graphId: string, wtId: string) => void;

  addEdge: (
    graphId: string,
    edge: {
      from: string;
      to: string;
      fromPort?: string;
      toPort?: string;
      kind?: string;
      label?: string;
      dashed?: boolean;
    }
  ) => string | null;
  updateEdge: (
    graphId: string,
    edgeId: string,
    patch: Partial<NormalizedBlueprintEdge>
  ) => void;
  deleteEdge: (graphId: string, edgeId: string) => void;
}

export function createGraphEditSlice(
  mutateDocument: MutateDocFn
): StateCreator<BlueprintState, [], [], GraphEditSlice> {
  return (set, get) => ({
    clipboard: null,

    upsertCustomEdgeKind: (key, style) => {
      const cleanKey = key.trim();
      if (!cleanKey) return;
      mutateDocument(
        (draft) => {
          draft.meta.customEdgeKinds = {
            ...(draft.meta.customEdgeKinds ?? {}),
            [cleanKey]: { ...style },
          };
        },
        { touchMeta: true, touchGraphs: false, touchFiles: false }
      );
    },

    deleteCustomEdgeKind: (key) => {
      mutateDocument(
        (draft) => {
          if (!draft.meta.customEdgeKinds || !(key in draft.meta.customEdgeKinds)) return;
          delete draft.meta.customEdgeKinds[key];
          if (Object.keys(draft.meta.customEdgeKinds).length === 0) {
            delete draft.meta.customEdgeKinds;
          }
          const preset = PRESETS[draft.meta.preset] ?? PRESETS.generic;
          if (!(key in preset.edgeKinds)) {
            for (const graph of Object.values(draft.graphs)) {
              for (const edge of graph.edges) {
                if (edge.kind === key) edge.kind = "call";
              }
              for (const node of graph.nodes) {
                if (!node.ports) continue;
                for (const port of node.ports) {
                  if (port.kind === key) port.kind = "call";
                }
              }
              if (graph.views) {
                for (const view of graph.views) {
                  if (!view.edgeKinds?.includes(key)) continue;
                  const filtered = view.edgeKinds.filter((k) => k !== key);
                  view.edgeKinds = filtered.length > 0 ? filtered : undefined;
                }
              }
            }
          }
        },
        { touchMeta: true, touchGraphs: true, touchFiles: false }
      );
    },

    upsertCustomNodeKind: (key, style) => {
      const cleanKey = key.trim();
      if (!cleanKey) return;
      mutateDocument(
        (draft) => {
          draft.meta.customNodeKinds = {
            ...(draft.meta.customNodeKinds ?? {}),
            [cleanKey]: { ...style },
          };
        },
        { touchMeta: true, touchGraphs: false, touchFiles: false }
      );
    },

    deleteCustomNodeKind: (key) => {
      mutateDocument(
        (draft) => {
          if (!draft.meta.customNodeKinds || !(key in draft.meta.customNodeKinds)) return;
          delete draft.meta.customNodeKinds[key];
          if (Object.keys(draft.meta.customNodeKinds).length === 0) {
            delete draft.meta.customNodeKinds;
          }
          const preset = PRESETS[draft.meta.preset] ?? PRESETS.generic;
          if (!(key in preset.nodeKinds)) {
            for (const graph of Object.values(draft.graphs)) {
              for (const node of graph.nodes) {
                if (node.kind === key) node.kind = "function";
              }
            }
          }
        },
        { touchMeta: true, touchGraphs: true, touchFiles: false }
      );
    },

    addNode: (graphId, partial) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;

      const existingIds = new Set(graph.nodes.map((n) => n.id));
      const newId = makeUniqueId(existingIds, "node");
      const name = partial?.name?.trim() || `custom_fn_${existingIds.size + 1}`;
      const pos = partial?.position ?? { x: 160, y: 120 };
      const withPorts = partial?.withDefaultPorts ?? true;

      const newNode: BlueprintNode = {
        id: newId,
        name,
        kind: partial?.kind ?? "function",
        groupId: partial?.groupId,
        short: "新建函数节点（可在右侧编辑名称、解读、引脚与源码）",
        position: { x: Math.round(pos.x), y: Math.round(pos.y) },
        ports: withPorts
          ? [
              { id: "in_exec", label: "in", direction: "in", side: "left", kind: "call" },
              { id: "out_exec", label: "out", direction: "out", side: "right", kind: "call" },
            ]
          : undefined,
        source: {
          snippet:
            doc.meta.preset === "godot"
              ? `func ${name}():\n  pass`
              : doc.meta.preset === "web"
                ? `export function ${name}() {\n  \n}`
                : `function ${name}()\n  -- TODO\nend`,
        },
      };

      mutateDocument(
        (draft) => {
          draft.graphs[graphId]?.nodes.push(newNode);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );

      get().saveNodePosition(graphId, newId, newNode.position!);
      set({
        selectedNodeId: newId,
        selectedEdgeId: null,
        focusedNodeId: newId,
        inspectorTab: "detail",
      });
      return newId;
    },

    updateNode: (graphId, nodeId, patch) => {
      mutateDocument(
        (draft) => {
          const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
          if (!node) return;
          Object.assign(node, patch);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    deleteNode: (graphId, nodeId) => {
      mutateDocument(
        (draft) => {
          const graph = draft.graphs[graphId];
          if (!graph) return;
          graph.nodes = graph.nodes.filter((n) => n.id !== nodeId);
          const removedEdgeIds = new Set(
            graph.edges.filter((e) => e.from === nodeId || e.to === nodeId).map((e) => e.id)
          );
          graph.edges = graph.edges.filter((e) => e.from !== nodeId && e.to !== nodeId);
          if (graph.views) {
            for (const view of graph.views) {
              if (view.nodeIds) {
                view.nodeIds = view.nodeIds.filter((id) => id !== nodeId);
              }
            }
          }
          if (graph.walkthroughs) {
            for (const wt of graph.walkthroughs) {
              wt.steps = wt.steps.filter((s) => s.nodeId !== nodeId);
              for (const s of wt.steps) {
                if (s.edgeId && removedEdgeIds.has(s.edgeId)) delete s.edgeId;
              }
            }
          }
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );

      const curr = get();
      if (curr.selectedNodeId === nodeId || curr.focusedNodeId === nodeId) {
        set({ selectedNodeId: null, focusedNodeId: null });
      }
    },

    deleteNodesBulk: (graphId, nodeIds) => {
      const idSet = new Set(nodeIds);
      if (idSet.size === 0) return;
      mutateDocument(
        (draft) => {
          const graph = draft.graphs[graphId];
          if (!graph) return;
          graph.nodes = graph.nodes.filter((n) => !idSet.has(n.id));
          const removedEdgeIds = new Set(
            graph.edges.filter((e) => idSet.has(e.from) || idSet.has(e.to)).map((e) => e.id)
          );
          graph.edges = graph.edges.filter((e) => !idSet.has(e.from) && !idSet.has(e.to));
          if (graph.views) {
            for (const view of graph.views) {
              if (view.nodeIds) {
                view.nodeIds = view.nodeIds.filter((id) => !idSet.has(id));
              }
            }
          }
          if (graph.walkthroughs) {
            for (const wt of graph.walkthroughs) {
              wt.steps = wt.steps.filter((s) => !idSet.has(s.nodeId));
              for (const s of wt.steps) {
                if (s.edgeId && removedEdgeIds.has(s.edgeId)) delete s.edgeId;
              }
            }
          }
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );

      const curr = get();
      if (
        (curr.selectedNodeId && idSet.has(curr.selectedNodeId)) ||
        (curr.focusedNodeId && idSet.has(curr.focusedNodeId))
      ) {
        set({ selectedNodeId: null, focusedNodeId: null });
      }
    },

    copyNodes: (graphId, nodeIds) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph || nodeIds.length === 0) return;
      const idSet = new Set(nodeIds);
      const saved = get().savedPositions[graphId] ?? {};
      const nodes = graph.nodes
        .filter((n) => idSet.has(n.id))
        .map((n) => {
          const copy = cloneJson(n);
          if (saved[n.id]) copy.position = { ...saved[n.id] };
          return copy;
        });
      const edges = graph.edges
        .filter((e) => idSet.has(e.from) && idSet.has(e.to))
        .map((e) => cloneJson(e));
      if (nodes.length > 0) {
        set({ clipboard: { nodes, edges } });
      }
    },

    pasteNodes: (graphId, offset = { x: 48, y: 48 }, anchorPos) => {
      const clip = get().clipboard;
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!clip || clip.nodes.length === 0 || !doc || !graph) return [];

      const existingNodeIds = new Set(graph.nodes.map((n) => n.id));
      const existingEdgeIds = new Set(graph.edges.map((e) => e.id));
      const idMap = new Map<string, string>();
      const posMap: Record<string, { x: number; y: number }> = {};

      let dx = offset.x;
      let dy = offset.y;
      if (anchorPos) {
        const firstPos = clip.nodes[0].position ?? { x: 0, y: 0 };
        dx = anchorPos.x - firstPos.x;
        dy = anchorPos.y - firstPos.y;
      }

      const newNodes: BlueprintNode[] = clip.nodes.map((src) => {
        let cand = `${src.id}_copy`;
        let i = 2;
        while (existingNodeIds.has(cand)) {
          cand = `${src.id}_copy_${i}`;
          i += 1;
        }
        existingNodeIds.add(cand);
        idMap.set(src.id, cand);

        const basePos = src.position ?? { x: 140, y: 120 };
        const nextPos = { x: Math.round(basePos.x + dx), y: Math.round(basePos.y + dy) };
        posMap[cand] = nextPos;

        return {
          ...cloneJson(src),
          id: cand,
          position: nextPos,
          groupId:
            src.groupId && graph.groups?.some((g) => g.id === src.groupId)
              ? src.groupId
              : undefined,
        };
      });

      const newEdges: NormalizedBlueprintEdge[] = [];
      for (const srcEdge of clip.edges) {
        const from = idMap.get(srcEdge.from);
        const to = idMap.get(srcEdge.to);
        if (!from || !to) continue;
        const kind = srcEdge.kind ?? "call";
        let eIdx = 0;
        let eid = makeDeterministicEdgeId(from, to, kind, eIdx);
        while (existingEdgeIds.has(eid)) {
          eIdx += 1;
          eid = makeDeterministicEdgeId(from, to, kind, eIdx);
        }
        existingEdgeIds.add(eid);
        newEdges.push({
          ...cloneJson(srcEdge),
          id: eid,
          from,
          to,
        });
      }

      mutateDocument(
        (draft) => {
          const g = draft.graphs[graphId];
          if (!g) return;
          g.nodes.push(...newNodes);
          g.edges.push(...newEdges);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );

      get().saveGraphPositionsBulk(graphId, posMap);
      const lastId = newNodes[newNodes.length - 1]?.id ?? null;
      if (lastId) {
        set({
          selectedNodeId: lastId,
          selectedEdgeId: null,
          focusedNodeId: lastId,
        });
      }
      return newNodes.map((n) => n.id);
    },

    duplicateNode: (graphId, nodeId) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      const node = graph?.nodes.find((n) => n.id === nodeId);
      if (!doc || !graph || !node) return null;

      const prevClip = get().clipboard;
      get().copyNodes(graphId, [nodeId]);
      const created = get().pasteNodes(graphId, { x: 44, y: 44 });
      set({ clipboard: prevClip });
      return created[0] ?? null;
    },

    addGroup: (graphId, title, color, position) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;
      const existing = new Set((graph.groups ?? []).map((g) => g.id));
      const newId = makeUniqueId(existing, "group");
      mutateDocument(
        (draft) => {
          const g = draft.graphs[graphId];
          if (!g) return;
          if (!g.groups) g.groups = [];
          g.groups.push({
            id: newId,
            title: title.trim() || `新分组 ${existing.size + 1}`,
            color: color ?? "#ff7b00",
            order: g.groups.length + 1,
          });
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
      if (position) {
        get().saveNodePosition(graphId, `__group__:${newId}`, position);
      }
      if (!get().showGroups) {
        set({ showGroups: true });
      }
      return newId;
    },

    assignNodeGroup: (graphId, nodeId, newGroupId, nextPosition) => {
      mutateDocument(
        (draft) => {
          const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
          if (!node) return;
          if (newGroupId) {
            node.groupId = newGroupId;
          } else {
            delete node.groupId;
          }
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
      get().saveNodePosition(graphId, nodeId, nextPosition);
    },

    updateGroup: (graphId, groupId, patch) => {
      mutateDocument(
        (draft) => {
          const group = draft.graphs[graphId]?.groups?.find((g) => g.id === groupId);
          if (!group) return;
          Object.assign(group, patch);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    deleteGroup: (graphId, groupId) => {
      mutateDocument(
        (draft) => {
          const graph = draft.graphs[graphId];
          if (!graph) return;
          graph.groups = (graph.groups ?? []).filter((g) => g.id !== groupId);
          for (const node of graph.nodes) {
            if (node.groupId === groupId) {
              delete node.groupId;
            }
          }
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    addPort: (graphId, nodeId, port) => {
      let createdId: string | null = null;
      mutateDocument(
        (draft) => {
          const g = draft.graphs[graphId];
          if (!g) return;
          createdId = appendPortToNode(g, draft, nodeId, port);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
      return createdId;
    },

    updatePort: (graphId, nodeId, portId, patch) => {
      mutateDocument(
        (draft) => {
          const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
          updatePortOnNode(node, portId, patch);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    deletePort: (graphId, nodeId, portId) => {
      mutateDocument(
        (draft) => {
          const graph = draft.graphs[graphId];
          if (!graph) return;
          removePortFromNode(graph, nodeId, portId);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    reorderPort: (graphId, nodeId, portId, delta) => {
      mutateDocument(
        (draft) => {
          const node = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
          reorderPortOnNode(node, portId, delta);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    materializeAutoPorts: (graphId, nodeId) => {
      mutateDocument(
        (draft) => {
          const g = draft.graphs[graphId];
          if (!g) return;
          const ports = materializeNodePorts(g, draft, nodeId);
          const target = g.nodes.find((n) => n.id === nodeId);
          if (target && ports.length === 0) {
            target.ports = [
              { id: "in_exec", label: "in", direction: "in", side: "left", kind: "call" },
              { id: "out_exec", label: "out", direction: "out", side: "right", kind: "call" },
            ];
          }
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    createAndBindSubgraph: (graphId, nodeId) => {
      const doc = get().document;
      const node = doc?.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
      if (!doc || !node) return null;
      if (node.subgraphId && doc.graphs[node.subgraphId]) {
        return node.subgraphId;
      }

      const existingGraphs = new Set(Object.keys(doc.graphs));
      const newSubId = makeUniqueId(existingGraphs, `sub_${node.id}`);
      const entryNode: BlueprintNode = {
        id: "entry",
        name: `${node.name}_entry`,
        kind: "entry",
        short: "子图入口节点",
        position: { x: 140, y: 120 },
        ports: [
          { id: "in_exec", label: "in", direction: "in", side: "left", kind: "call" },
          { id: "out_exec", label: "out", direction: "out", side: "right", kind: "call" },
        ],
      };

      const newGraph: NormalizedBlueprintGraph = {
        id: newSubId,
        title: `${node.name} 子图`,
        description: `由节点 ${node.name} 创建`,
        layoutDirection: "LR",
        nodes: [entryNode],
        edges: [],
      };

      mutateDocument(
        (draft) => {
          draft.graphs[newSubId] = newGraph;
          const target = draft.graphs[graphId]?.nodes.find((n) => n.id === nodeId);
          if (target) target.subgraphId = newSubId;
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
      return newSubId;
    },

    addView: (graphId, view) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;
      const existing = new Set((graph.views ?? []).map((v) => v.id));
      const id = view?.id && !existing.has(view.id) ? view.id : makeUniqueId(existing, "view");
      mutateDocument(
        (draft) => {
          const g = draft.graphs[graphId];
          if (!g) return;
          if (!g.views) g.views = [];
          g.views.push({
            id,
            name: view?.name?.trim() || `新视角 ${existing.size + 1}`,
            nodeIds: view?.nodeIds,
            edgeKinds: view?.edgeKinds,
          });
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
      return id;
    },

    updateView: (graphId, viewId, patch) => {
      mutateDocument(
        (draft) => {
          const view = draft.graphs[graphId]?.views?.find((v) => v.id === viewId);
          if (!view) return;
          Object.assign(view, patch);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    deleteView: (graphId, viewId) => {
      mutateDocument(
        (draft) => {
          const graph = draft.graphs[graphId];
          if (!graph?.views) return;
          graph.views = graph.views.filter((v) => v.id !== viewId);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
      if (get().activeViewId === viewId) {
        set({ activeViewId: null });
      }
    },

    addWalkthrough: (graphId, wt) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;
      const existing = new Set((graph.walkthroughs ?? []).map((w) => w.id));
      const id = wt?.id && !existing.has(wt.id) ? wt.id : makeUniqueId(existing, "wt");
      const firstNodeId = graph.nodes[0]?.id;
      mutateDocument(
        (draft) => {
          const g = draft.graphs[graphId];
          if (!g) return;
          if (!g.walkthroughs) g.walkthroughs = [];
          g.walkthroughs.push({
            id,
            title: wt?.title?.trim() || `新演示剧本 ${existing.size + 1}`,
            steps:
              wt?.steps ??
              (firstNodeId
                ? [{ nodeId: firstNodeId, text: "说明这一步执行了什么逻辑。" }]
                : []),
          });
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
      return id;
    },

    updateWalkthrough: (graphId, wtId, patch) => {
      mutateDocument(
        (draft) => {
          const wt = draft.graphs[graphId]?.walkthroughs?.find((w) => w.id === wtId);
          if (!wt) return;
          Object.assign(wt, patch);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    deleteWalkthrough: (graphId, wtId) => {
      mutateDocument(
        (draft) => {
          const graph = draft.graphs[graphId];
          if (!graph?.walkthroughs) return;
          graph.walkthroughs = graph.walkthroughs.filter((w) => w.id !== wtId);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
      if (get().activeWalkthroughId === wtId) {
        set({
          activeWalkthroughId: null,
          walkthroughStepIndex: 0,
          walkthroughPlaying: false,
        });
      }
    },

    addEdge: (graphId, edge) => {
      const doc = get().document;
      const graph = doc?.graphs[graphId];
      if (!doc || !graph) return null;

      const existingIds = new Set(graph.edges.map((e) => e.id));
      const kind = edge.kind ?? "call";
      let idx = 0;
      let newId = makeDeterministicEdgeId(edge.from, edge.to, kind, idx);
      while (existingIds.has(newId)) {
        idx += 1;
        newId = makeDeterministicEdgeId(edge.from, edge.to, kind, idx);
      }

      const newEdge: NormalizedBlueprintEdge = {
        id: newId,
        from: edge.from,
        to: edge.to,
        fromPort: edge.fromPort,
        toPort: edge.toPort,
        kind,
        label: edge.label,
        dashed: edge.dashed,
      };

      mutateDocument(
        (draft) => {
          draft.graphs[graphId]?.edges.push(newEdge);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );

      set({
        selectedEdgeId: newId,
        selectedNodeId: null,
        focusedNodeId: null,
      });
      return newId;
    },

    updateEdge: (graphId, edgeId, patch) => {
      mutateDocument(
        (draft) => {
          const edge = draft.graphs[graphId]?.edges.find((e) => e.id === edgeId);
          if (!edge) return;
          Object.assign(edge, patch);
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
    },

    deleteEdge: (graphId, edgeId) => {
      mutateDocument(
        (draft) => {
          const graph = draft.graphs[graphId];
          if (!graph) return;
          graph.edges = graph.edges.filter((e) => e.id !== edgeId);
          if (graph.walkthroughs) {
            for (const wt of graph.walkthroughs) {
              for (const step of wt.steps) {
                if (step.edgeId === edgeId) delete step.edgeId;
              }
            }
          }
        },
        { touchMeta: false, touchGraphs: true, touchFiles: false }
      );
      if (get().selectedEdgeId === edgeId) {
        set({ selectedEdgeId: null });
      }
    },
  });
}
