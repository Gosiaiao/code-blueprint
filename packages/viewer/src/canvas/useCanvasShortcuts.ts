import { useEffect } from "react";

interface UseCanvasShortcutsOptions {
  isEditMode: boolean;
  currentGraphId?: string;
  selectedEdgeId: string | null;
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  setSelectedNodeIds: (ids: string[]) => void;
  setXrayKeyHeld: (held: boolean) => void;
  undo: () => void;
  redo: () => void;
  copyNodes: (graphId: string, nodeIds: string[]) => void;
  pasteNodes: (graphId: string) => string[];
  deleteNode: (graphId: string, nodeId: string) => void;
  deleteNodesBulk: (graphId: string, nodeIds: string[]) => void;
  deleteEdge: (graphId: string, edgeId: string) => void;
}

/**
 * Keyboard shortcuts for the blueprint canvas:
 * - Hold `X` for momentary X-RAY ghosting
 * - `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` for undo/redo
 * - `Ctrl+C` / `Ctrl+V` for copy/paste in Edit mode
 * - `Delete` / `Backspace` for deleting selected nodes/edges in Edit mode
 */
export function useCanvasShortcuts({
  isEditMode,
  currentGraphId,
  selectedEdgeId,
  selectedNodeId,
  selectedNodeIds,
  setSelectedNodeIds,
  setXrayKeyHeld,
  undo,
  redo,
  copyNodes,
  pasteNodes,
  deleteNode,
  deleteNodesBulk,
  deleteEdge,
}: UseCanvasShortcutsOptions): void {
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === "z") {
          e.preventDefault();
          if (e.shiftKey) redo();
          else undo();
          return;
        }
        if (lower === "y") {
          e.preventDefault();
          redo();
          return;
        }
        if (isEditMode && currentGraphId && lower === "c") {
          const ids =
            selectedNodeIds.length > 0
              ? selectedNodeIds
              : selectedNodeId
                ? [selectedNodeId]
                : [];
          if (ids.length > 0) {
            e.preventDefault();
            copyNodes(currentGraphId, ids);
          }
          return;
        }
        if (isEditMode && currentGraphId && lower === "v") {
          e.preventDefault();
          pasteNodes(currentGraphId);
          return;
        }
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "x" || e.key === "X") {
        setXrayKeyHeld(true);
        return;
      }

      if (isEditMode && (e.key === "Delete" || e.key === "Backspace") && currentGraphId) {
        if (selectedNodeIds.length > 1) {
          e.preventDefault();
          deleteNodesBulk(currentGraphId, selectedNodeIds);
          setSelectedNodeIds([]);
        } else if (selectedEdgeId) {
          e.preventDefault();
          deleteEdge(currentGraphId, selectedEdgeId);
        } else if (selectedNodeId) {
          e.preventDefault();
          deleteNode(currentGraphId, selectedNodeId);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "x" || e.key === "X") setXrayKeyHeld(false);
    };
    const onBlur = () => setXrayKeyHeld(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    isEditMode,
    currentGraphId,
    selectedEdgeId,
    selectedNodeId,
    selectedNodeIds,
    setSelectedNodeIds,
    setXrayKeyHeld,
    undo,
    redo,
    copyNodes,
    pasteNodes,
    deleteNode,
    deleteNodesBulk,
    deleteEdge,
  ]);
}
