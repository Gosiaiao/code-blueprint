import type { BlueprintDocument, EdgeStyle, KindStyle, PresetName } from "./types.js";

const BASE_NODE_KINDS: Record<string, KindStyle> = {
  entry: {
    label: "入口",
    tag: "ENTRY",
    accent: "#ff7b00",
    accentLight: "#d95700",
  },
  function: {
    label: "函数",
    tag: "FUNC",
    accent: "#8b95a5",
    accentLight: "#475569",
  },
  module: {
    label: "模块",
    tag: "MOD",
    accent: "#b9e432",
    accentLight: "#476100",
  },
  data: {
    label: "数据",
    tag: "DATA",
    accent: "#38bdf8",
    accentLight: "#0369a1",
  },
  external: {
    label: "外部回调",
    tag: "EXT",
    accent: "#eab308",
    accentLight: "#a16207",
  },
};

const BASE_EDGE_KINDS: Record<string, EdgeStyle> = {
  call: {
    label: "调用",
    color: "#9aa0a8",
    colorLight: "#3f434a",
    dashed: false,
    animated: false,
    handleRole: "main",
  },
  event: {
    label: "信号/事件",
    color: "#ff7b00",
    colorLight: "#d95700",
    dashed: false,
    animated: true,
    handleRole: "event",
  },
  data: {
    label: "数据流",
    color: "#b9e432",
    colorLight: "#476100",
    dashed: true,
    animated: false,
    handleRole: "main",
  },
  loop: {
    label: "回绕/循环",
    color: "#ff7b00",
    colorLight: "#d95700",
    dashed: true,
    animated: true,
    handleRole: "loop",
  },
  async: {
    label: "异步/延迟",
    color: "#38bdf8",
    colorLight: "#0369a1",
    dashed: true,
    animated: true,
    handleRole: "main",
  },
};

export interface PresetDefinition {
  id: PresetName;
  label: string;
  nodeKinds: Record<string, KindStyle>;
  edgeKinds: Record<string, EdgeStyle>;
}

export const PRESETS: Record<PresetName, PresetDefinition> = {
  generic: {
    id: "generic",
    label: "通用架构",
    nodeKinds: { ...BASE_NODE_KINDS },
    edgeKinds: { ...BASE_EDGE_KINDS },
  },
  lua: {
    id: "lua",
    label: "Lua 脚本",
    nodeKinds: {
      ...BASE_NODE_KINDS,
      entry: {
        label: "C++ 入口",
        tag: "ENTRY",
        accent: "#ff7b00",
        accentLight: "#d95700",
      },
      module: {
        label: "Lua 文件",
        tag: "FILE",
        accent: "#b9e432",
        accentLight: "#476100",
      },
      data: {
        label: "全局表",
        tag: "TABLE",
        accent: "#38bdf8",
        accentLight: "#0369a1",
      },
      external: {
        label: "引擎/回调",
        tag: "HOST",
        accent: "#eab308",
        accentLight: "#a16207",
      },
    },
    edgeKinds: { ...BASE_EDGE_KINDS },
  },
  godot: {
    id: "godot",
    label: "Godot 工程",
    nodeKinds: {
      ...BASE_NODE_KINDS,
      scene: {
        label: "场景",
        tag: "SCENE",
        accent: "#38bdf8",
        accentLight: "#0369a1",
      },
      autoload: {
        label: "单例",
        tag: "AUTO",
        accent: "#ff7b00",
        accentLight: "#d95700",
      },
      signal_bus: {
        label: "信号总线",
        tag: "SIGBUS",
        accent: "#eab308",
        accentLight: "#a16207",
      },
      script: {
        label: "脚本",
        tag: "GD",
        accent: "#b9e432",
        accentLight: "#476100",
      },
    },
    edgeKinds: { ...BASE_EDGE_KINDS },
  },
  web: {
    id: "web",
    label: "Web 应用",
    nodeKinds: {
      ...BASE_NODE_KINDS,
      route: {
        label: "路由",
        tag: "ROUTE",
        accent: "#ff7b00",
        accentLight: "#d95700",
      },
      component: {
        label: "组件",
        tag: "UI",
        accent: "#b9e432",
        accentLight: "#476100",
      },
      store: {
        label: "状态",
        tag: "STORE",
        accent: "#38bdf8",
        accentLight: "#0369a1",
      },
      service: {
        label: "服务",
        tag: "SVC",
        accent: "#8b95a5",
        accentLight: "#475569",
      },
      api: {
        label: "接口",
        tag: "API",
        accent: "#eab308",
        accentLight: "#a16207",
      },
    },
    edgeKinds: { ...BASE_EDGE_KINDS },
  },
};

export function resolveNodeStyle(
  doc: Pick<BlueprintDocument, "meta">,
  kind: string
): KindStyle {
  const custom = doc.meta.customNodeKinds?.[kind];
  if (custom) return custom;
  const preset = PRESETS[doc.meta.preset] ?? PRESETS.generic;
  return (
    preset.nodeKinds[kind] ??
    BASE_NODE_KINDS[kind] ?? {
      label: kind,
      tag: kind.toUpperCase().slice(0, 6) || "NODE",
      accent: "#8b95a5",
      accentLight: "#475569",
    }
  );
}

export function resolveEdgeStyle(
  doc: Pick<BlueprintDocument, "meta">,
  kind?: string
): EdgeStyle {
  const key = kind || "call";
  const custom = doc.meta.customEdgeKinds?.[key];
  if (custom) return custom;
  const preset = PRESETS[doc.meta.preset] ?? PRESETS.generic;
  return preset.edgeKinds[key] ?? BASE_EDGE_KINDS.call;
}
