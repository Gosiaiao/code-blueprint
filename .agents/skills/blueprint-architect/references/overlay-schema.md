# BlueprintOverlay Protocol Reference

An Overlay JSON patch enriches a static-scanned `skeleton.json` with semantic metadata while protecting exact source files, line ranges, and graph topology.

## TypeScript Shape

```ts
export interface BlueprintOverlay {
  schemaVersion: "1.0";
  meta?: {
    title?: string;
    subtitle?: string;
    customNodeKinds?: Record<string, { label: string; tag: string; accent: string; accentLight?: string }>;
    customEdgeKinds?: Record<string, { label: string; color: string; colorLight?: string; dashed?: boolean; animated?: boolean; handleRole: "main" | "event" | "loop" }>;
  };
  graphs: Record<string, {
    title?: string;
    description?: string;
    layoutDirection?: "LR" | "TB";
    groups?: Array<{ id: string; title: string; color?: string; order?: number }>;
    nodePatches?: Record<string, {
      groupId?: string;
      short?: string;
      plain?: string;
      tip?: string;
      reads?: string[];
      writes?: string[];
      pins?: { inLabel?: string; outLabel?: string };
    }>;
    edgePatches?: Record<string, {
      label?: string;
      kind?: string;
      dashed?: boolean;
    }>;
    views?: Array<{ id: string; name: string; nodeIds?: string[]; edgeKinds?: string[] }>;
    walkthroughs?: Array<{
      id: string;
      title: string;
      steps: Array<{
        nodeId: string;
        edgeId?: string;
        text: string;
        state?: Record<string, string>;
      }>;
    }>;
  }>;
}
```

## Read-Only Protection Checklist

`bp-cli merge` strictly rejects overlays that include any of the following:
- Top-level `files`
- Graph-level `nodes` or `edges`
- `nodePatches.<id>.source`
- `nodePatches.<id>.subgraphId`

Unknown graph, node, or edge IDs emit `[WARN]` and are skipped cleanly (do not invent IDs).

## Deterministic Edge ID Format

Auto-normalized edges use:

```text
<from>-><to>#<kind>#<index>
```

Example: `complete_task->can_complete_task#call#0`. Always read the exact `id` values from `skeleton.json` before referencing them in `edgePatches` or `walkthroughs[].steps[].edgeId`.

## Minimal Example

```json
{
  "schemaVersion": "1.0",
  "meta": {
    "title": "My Project // Architecture",
    "subtitle": "Static scan + AI semantic overlay"
  },
  "graphs": {
    "root": {
      "groups": [
        { "id": "g_core", "title": "Core Loop", "color": "#ff7b00", "order": 1 }
      ],
      "nodePatches": {
        "entry_fn": {
          "groupId": "g_core",
          "short": "主入口函数",
          "plain": "初始化状态并分发主循环事件。"
        }
      },
      "edgePatches": {
        "entry_fn->worker#call#0": {
          "label": "派发任务"
        }
      },
      "walkthroughs": [
        {
          "id": "wt_main",
          "title": "主流程演示",
          "steps": [
            { "nodeId": "entry_fn", "text": "启动初始化", "state": { "phase": "init" } },
            { "nodeId": "worker", "edgeId": "entry_fn->worker#call#0", "text": "执行核心逻辑", "state": { "phase": "run" } }
          ]
        }
      ]
    }
  }
}
```
