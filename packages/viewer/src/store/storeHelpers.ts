import type { NormalizedBlueprintDocument } from "@code-blueprint/schema";

export type ThemeMode = "dark" | "light";
export type InspectorTab = "detail" | "source";
export type ZLevel = 1 | 2 | 3;
export type EdgeLabelMode = "focus" | "all" | "off";
export type TraceDepth = "direct" | "chain";
export type LayoutPositionsMap = Record<string, Record<string, { x: number; y: number }>>;

export const THEME_STORAGE_KEY = "bp_theme";
export const LAYOUT_KEY_PREFIX = "bp_layout:";
export const INSPECTOR_WIDTH_KEY = "bp_inspector_width";
export const DEFAULT_INSPECTOR_WIDTH = 480;
export const MAX_HISTORY = 50;

export interface MutateDocOptions {
  touchMeta?: boolean;
  touchGraphs?: boolean;
  touchFiles?: boolean;
}

export type MutateDocFn = (
  updater: (draft: NormalizedBlueprintDocument) => void,
  opts?: MutateDocOptions
) => boolean;

export function cloneJson<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

/**
 * Structurally clone only the document branches that will be mutated.
 * By default `files` is kept strictly by reference so undo/redo snapshots
 * do not duplicate large embedded source strings on every graph edit.
 */
export function cloneDocStructural(
  doc: NormalizedBlueprintDocument,
  opts: MutateDocOptions = {}
): NormalizedBlueprintDocument {
  const { touchMeta = true, touchGraphs = true, touchFiles = false } = opts;
  return {
    ...doc,
    meta: touchMeta ? cloneJson(doc.meta) : doc.meta,
    graphs: touchGraphs ? cloneJson(doc.graphs) : doc.graphs,
    files: touchFiles ? (doc.files ? { ...doc.files } : {}) : doc.files,
  };
}

export function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore storage errors
  }
  return "dark";
}

export function readInitialInspectorWidth(): number {
  try {
    const saved = Number(localStorage.getItem(INSPECTOR_WIDTH_KEY));
    if (Number.isFinite(saved) && saved >= 340) return Math.round(saved);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_INSPECTOR_WIDTH;
}

export function applyThemeToDom(mode: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = mode;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", mode === "dark" ? "#0b0b0c" : "#e7e5e1");
  }
}

export function loadSavedPositions(projectId: string): LayoutPositionsMap {
  try {
    const raw = localStorage.getItem(`${LAYOUT_KEY_PREFIX}${projectId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as LayoutPositionsMap;
    }
  } catch {
    // ignore
  }
  return {};
}

export function persistPositions(projectId: string, map: LayoutPositionsMap): void {
  try {
    localStorage.setItem(`${LAYOUT_KEY_PREFIX}${projectId}`, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function makeUniqueId(existing: Set<string>, prefix: string): string {
  let idx = 1;
  while (existing.has(`${prefix}_${idx}`)) {
    idx += 1;
  }
  return `${prefix}_${idx}`;
}
