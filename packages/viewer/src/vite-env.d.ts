/// <reference types="vite/client" />

declare module "elkjs/lib/elk.bundled.js" {
  export interface ElkPort {
    id: string;
    width?: number;
    height?: number;
  }
  export interface ElkNode {
    id: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    children?: ElkNode[];
    edges?: ElkExtendedEdge[];
    ports?: ElkPort[];
    layoutOptions?: Record<string, string>;
  }
  export interface ElkPoint {
    x: number;
    y: number;
  }
  export interface ElkEdgeSection {
    id?: string;
    startPoint: ElkPoint;
    endPoint: ElkPoint;
    bendPoints?: ElkPoint[];
  }
  export interface ElkExtendedEdge {
    id: string;
    sources: string[];
    targets: string[];
    sections?: ElkEdgeSection[];
    layoutOptions?: Record<string, string>;
  }
  export default class ELK {
    constructor(options?: Record<string, unknown>);
    layout(graph: ElkNode): Promise<ElkNode>;
  }
}
