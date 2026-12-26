import type { BlueprintNode, BlueprintPort, NormalizedBlueprintGraph } from "@code-blueprint/schema";
import type { Node } from "@xyflow/react";
import { GROUP_PREFIX, NODE_WIDTH } from "../layout/elkLayout";
import type { ContextMenuItem } from "./ContextMenu";

export interface CanvasContextMenuState {
  kind: "pane" | "node" | "edge" | "group";
  x: number;
  y: number;
  targetId?: string;
}

export interface BuildContextMenuParams {
  contextMenu: CanvasContextMenuState | null;
  currentGraphId?: string;
  currentGraph: NormalizedBlueprintGraph | null;
  nodes: Node[];
  clipboard: { nodes: BlueprintNode[] } | null;
  screenToFlowPosition: (pos: { x: number; y: number }) => { x: number; y: number };
  snapshotCurrentPositions: () => void;
  addNode: (
    graphId: string,
    partial?: {
      position?: { x: number; y: number };
      groupId?: string;
      withDefaultPorts?: boolean;
    }
  ) => string | null;
  handleAddGroup: (anchorFlowPos?: { x: number; y: number }) => void;
  deleteGroup: (graphId: string, groupId: string) => void;
  pasteNodes: (
    graphId: string,
    offset?: { x: number; y: number },
    anchorPos?: { x: number; y: number }
  ) => string[];
  fitView: () => void;
  copyNodes: (graphId: string, nodeIds: string[]) => void;
  duplicateNode: (graphId: string, nodeId: string) => string | null;
  createAndBindSubgraph: (graphId: string, nodeId: string) => string | null;
  drillInto: (subgraphId: string) => void;
  addPort: (graphId: string, nodeId: string, port: Omit<BlueprintPort, "id">) => string | null;
  deleteNode: (graphId: string, nodeId: string) => void;
  selectEdge: (edgeId: string | null) => void;
  updateEdge: (
    graphId: string,
    edgeId: string,
    patch: { from?: string; to?: string; fromPort?: string; toPort?: string }
  ) => void;
  deleteEdge: (graphId: string, edgeId: string) => void;
}

export function buildCanvasContextMenuItems({
  contextMenu,
  currentGraphId,
  currentGraph,
  nodes,
  clipboard,
  screenToFlowPosition,
  snapshotCurrentPositions,
  addNode,
  handleAddGroup,
  deleteGroup,
  pasteNodes,
  fitView,
  copyNodes,
  duplicateNode,
  createAndBindSubgraph,
  drillInto,
  addPort,
  deleteNode,
  selectEdge,
  updateEdge,
  deleteEdge,
}: BuildContextMenuParams): ContextMenuItem[] {
  if (!contextMenu || !currentGraphId || !currentGraph) return [];
  const flowPos = screenToFlowPosition({ x: contextMenu.x, y: contextMenu.y });

  if (contextMenu.kind === "pane") {
    return [
      {
        label: "+ 在此处新建函数",
        onClick: () => {
          snapshotCurrentPositions();
          addNode(currentGraphId, {
            position: { x: flowPos.x - NODE_WIDTH / 2, y: flowPos.y - 50 },
            withDefaultPorts: true,
          });
        },
      },
      {
        label: "+ 新建分组框",
        onClick: () => handleAddGroup(flowPos),
      },
      {
        label: "粘贴节点",
        shortcut: "Ctrl+V",
        disabled: !clipboard || clipboard.nodes.length === 0,
        onClick: () => {
          snapshotCurrentPositions();
          pasteNodes(currentGraphId, undefined, { x: flowPos.x, y: flowPos.y });
        },
      },
      { label: "", separator: true },
      {
        label: "适应画布",
        onClick: fitView,
      },
    ];
  }

  if (contextMenu.kind === "group" && contextMenu.targetId) {
    const rawGroupId = contextMenu.targetId.startsWith(GROUP_PREFIX)
      ? contextMenu.targetId.slice(GROUP_PREFIX.length)
      : contextMenu.targetId;
    const groupNode = nodes.find((n) => n.id === contextMenu.targetId);
    const relPos = groupNode
      ? {
          x: Math.round(flowPos.x - groupNode.position.x - NODE_WIDTH / 2),
          y: Math.round(flowPos.y - groupNode.position.y - 50),
        }
      : { x: 40, y: 64 };
    return [
      {
        label: "+ 在此分组新建函数",
        onClick: () => {
          snapshotCurrentPositions();
          addNode(currentGraphId, {
            groupId: rawGroupId,
            position: { x: Math.max(20, relPos.x), y: Math.max(52, relPos.y) },
            withDefaultPorts: true,
          });
        },
      },
      {
        label: "粘贴节点",
        shortcut: "Ctrl+V",
        disabled: !clipboard || clipboard.nodes.length === 0,
        onClick: () => {
          snapshotCurrentPositions();
          pasteNodes(currentGraphId, undefined, { x: flowPos.x, y: flowPos.y });
        },
      },
      { label: "", separator: true },
      {
        label: "删除分组框",
        danger: true,
        onClick: () => deleteGroup(currentGraphId, rawGroupId),
      },
    ];
  }

  if (contextMenu.kind === "node" && contextMenu.targetId) {
    const targetNode = currentGraph.nodes.find((n) => n.id === contextMenu.targetId);
    if (!targetNode) return [];
    return [
      {
        label: "复制节点",
        shortcut: "Ctrl+C",
        onClick: () => copyNodes(currentGraphId, [targetNode.id]),
      },
      {
        label: "克隆副本",
        onClick: () => {
          snapshotCurrentPositions();
          duplicateNode(currentGraphId, targetNode.id);
        },
      },
      {
        label: targetNode.subgraphId ? "进入子图" : "+ 新建并绑定子图",
        onClick: () => {
          if (targetNode.subgraphId) {
            drillInto(targetNode.subgraphId);
          } else {
            const sid = createAndBindSubgraph(currentGraphId, targetNode.id);
            if (sid) drillInto(sid);
          }
        },
      },
      { label: "", separator: true },
      {
        label: "+ 添加 IN 引脚",
        onClick: () =>
          addPort(currentGraphId, targetNode.id, {
            label: "in",
            direction: "in",
            side: "left",
            kind: "call",
          }),
      },
      {
        label: "+ 添加 OUT 引脚",
        onClick: () =>
          addPort(currentGraphId, targetNode.id, {
            label: "out",
            direction: "out",
            side: "right",
            kind: "call",
          }),
      },
      { label: "", separator: true },
      {
        label: "删除节点",
        shortcut: "Del",
        danger: true,
        onClick: () => deleteNode(currentGraphId, targetNode.id),
      },
    ];
  }

  if (contextMenu.kind === "edge" && contextMenu.targetId) {
    const targetEdge = currentGraph.edges.find((e) => e.id === contextMenu.targetId);
    if (!targetEdge) return [];
    return [
      {
        label: "编辑连线属性",
        onClick: () => selectEdge(targetEdge.id),
      },
      {
        label: "反转方向",
        onClick: () =>
          updateEdge(currentGraphId, targetEdge.id, {
            from: targetEdge.to,
            to: targetEdge.from,
            fromPort: targetEdge.toPort,
            toPort: targetEdge.fromPort,
          }),
      },
      { label: "", separator: true },
      {
        label: "删除连线",
        shortcut: "Del",
        danger: true,
        onClick: () => deleteEdge(currentGraphId, targetEdge.id),
      },
    ];
  }

  return [];
}
