declare module "luaparse" {
  export interface LuaPosition {
    line: number;
    column: number;
  }

  export interface LuaLocation {
    start: LuaPosition;
    end: LuaPosition;
  }

  export interface LuaNode {
    type: string;
    loc?: LuaLocation;
    range?: [number, number];
    [key: string]: unknown;
  }

  export interface LuaChunk extends LuaNode {
    type: "Chunk";
    body: LuaNode[];
    comments?: LuaNode[];
  }

  export interface ParseOptions {
    locations?: boolean;
    ranges?: boolean;
    comments?: boolean;
    luaVersion?: "5.1" | "5.2" | "5.3" | "LuaJIT";
    scope?: boolean;
  }

  export function parse(code: string, options?: ParseOptions): LuaChunk;
}
