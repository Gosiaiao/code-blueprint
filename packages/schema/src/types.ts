export type PresetName = "generic" | "godot" | "lua" | "web";

export interface KindStyle {
  label: string;
  tag: string;
  accent: string;
  accentLight?: string;
}

export interface EdgeStyle {
  label: string;
  color: string;
  colorLight?: string;
  dashed?: boolean;
  animated?: boolean;
  handleRole: "main" | "event" | "loop";
}

export interface BlueprintFile {
  language: string;
  content?: string;
  truncated?: boolean;
}

export interface BlueprintMeta {
  id: string;
  title: string;
  subtitle?: string;
  preset: PresetName;
  rootGraphId: string;
  sourceRoot?: string;
  customNodeKinds?: Record<string, KindStyle>;
  customEdgeKinds?: Record<string, EdgeStyle>;
}

export interface BlueprintGroup {
  id: string;
  title: string;
  color?: string;
  order?: number;
  size?: { width: number; height: number };
}

export type PortDirection = "in" | "out";
export type PortSide = "left" | "right" | "top" | "bottom";

export interface BlueprintPort {
  id: string;
  label: string;
  direction: PortDirection;
  side?: PortSide;
  kind?: BlueprintEdge["kind"];
  ratio?: number;
}

export interface BlueprintNodePins {
  inLabel?: string;
  outLabel?: string;
}

export interface BlueprintNodeSource {
  file?: string;
  lineRange?: [number, number];
  snippet?: string;
}

export interface BlueprintNode {
  id: string;
  name: string;
  kind: string;
  groupId?: string;
  subgraphId?: string;
  position?: { x: number; y: number };

  short: string;
  plain?: string;
  tip?: string;
  reads?: string[];
  writes?: string[];
  pins?: BlueprintNodePins;
  ports?: BlueprintPort[];
  source?: BlueprintNodeSource;
}

export interface BlueprintEdge {
  id?: string;
  from: string;
  to: string;
  fromPort?: string;
  toPort?: string;
  kind?: "call" | "event" | "data" | "loop" | "async" | string;
  label?: string;
  dashed?: boolean;
}

export interface BlueprintView {
  id: string;
  name: string;
  nodeIds?: string[];
  edgeKinds?: string[];
}

export interface WalkthroughStep {
  nodeId: string;
  edgeId?: string;
  text: string;
  state?: Record<string, string>;
}

export interface Walkthrough {
  id: string;
  title: string;
  steps: WalkthroughStep[];
}

export interface BlueprintGraph {
  id: string;
  title: string;
  description?: string;
  layoutDirection?: "LR" | "TB";

  groups?: BlueprintGroup[];
  nodes: BlueprintNode[];
  edges: BlueprintEdge[];
  views?: BlueprintView[];
  walkthroughs?: Walkthrough[];
}

export interface BlueprintDocument {
  schemaVersion: "1.0";
  meta: BlueprintMeta;
  files?: Record<string, BlueprintFile>;
  graphs: Record<string, BlueprintGraph>;
}

export interface NormalizedBlueprintEdge extends BlueprintEdge {
  id: string;
}

export interface NormalizedBlueprintGraph extends Omit<BlueprintGraph, "edges"> {
  edges: NormalizedBlueprintEdge[];
}

export interface NormalizedBlueprintDocument extends Omit<BlueprintDocument, "graphs"> {
  graphs: Record<string, NormalizedBlueprintGraph>;
}

export interface BlueprintNodePatch {
  groupId?: string;
  short?: string;
  plain?: string;
  tip?: string;
  reads?: string[];
  writes?: string[];
  pins?: BlueprintNodePins;
}

export interface BlueprintEdgePatch {
  label?: string;
  kind?: BlueprintEdge["kind"];
  dashed?: boolean;
}

export interface BlueprintGraphOverlay {
  title?: string;
  description?: string;
  layoutDirection?: "LR" | "TB";
  groups?: BlueprintGroup[];
  nodePatches?: Record<string, BlueprintNodePatch>;
  edgePatches?: Record<string, BlueprintEdgePatch>;
  views?: BlueprintView[];
  walkthroughs?: Walkthrough[];
}

export interface BlueprintOverlay {
  schemaVersion: "1.0";
  meta?: Partial<Pick<BlueprintMeta, "title" | "subtitle" | "customNodeKinds" | "customEdgeKinds">>;
  graphs: Record<string, BlueprintGraphOverlay>;
}

export interface ValidationIssue {
  severity: "error" | "warning";
  code: string;
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  document?: NormalizedBlueprintDocument;
}
