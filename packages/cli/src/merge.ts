import {
  validateDocument,
  validateOverlay,
  type BlueprintOverlay,
  type NormalizedBlueprintDocument,
} from "@code-blueprint/schema";

export interface MergeResult {
  document: NormalizedBlueprintDocument;
  warnings: string[];
}

function cloneJson<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

/**
 * Safely merge an AI-generated `BlueprintOverlay` into a static-scanned skeleton document.
 * Strict read-only protections reject any overlay attempting to modify `files`, `source`,
 * `subgraphId`, or raw `nodes`/`edges` topology.
 * Missing target graph/node/edge IDs emit warnings and are skipped cleanly.
 */
export function mergeBlueprintOverlay(
  skeletonRaw: unknown,
  overlayRaw: unknown
): MergeResult {
  const skelCheck = validateDocument(skeletonRaw);
  if (!skelCheck.ok || !skelCheck.document) {
    const details = skelCheck.errors.map((e) => `${e.code} (${e.path}): ${e.message}`).join("; ");
    throw new Error(`骨架文档校验失败：${details}`);
  }

  const overlayCheck = validateOverlay(overlayRaw);
  if (!overlayCheck.ok) {
    const details = overlayCheck.errors.map((e) => `${e.code} (${e.path}): ${e.message}`).join("; ");
    throw new Error(`Overlay 补丁校验失败：${details}`);
  }

  const doc = cloneJson(skelCheck.document);
  const overlay = overlayRaw as BlueprintOverlay;
  const warnings: string[] = [];

  if (overlay.meta) {
    if (overlay.meta.title !== undefined) doc.meta.title = overlay.meta.title;
    if (overlay.meta.subtitle !== undefined) doc.meta.subtitle = overlay.meta.subtitle;
    if (overlay.meta.customNodeKinds) {
      doc.meta.customNodeKinds = {
        ...(doc.meta.customNodeKinds ?? {}),
        ...overlay.meta.customNodeKinds,
      };
    }
    if (overlay.meta.customEdgeKinds) {
      doc.meta.customEdgeKinds = {
        ...(doc.meta.customEdgeKinds ?? {}),
        ...overlay.meta.customEdgeKinds,
      };
    }
  }

  for (const [graphId, gOverlay] of Object.entries(overlay.graphs)) {
    const graph = doc.graphs[graphId];
    if (!graph) {
      warnings.push(`图 "${graphId}" 在骨架中不存在，已跳过`);
      continue;
    }

    if (gOverlay.title !== undefined) graph.title = gOverlay.title;
    if (gOverlay.description !== undefined) graph.description = gOverlay.description;
    if (gOverlay.layoutDirection !== undefined) {
      graph.layoutDirection = gOverlay.layoutDirection;
    }

    if (gOverlay.groups && gOverlay.groups.length > 0) {
      const existing = new Map((graph.groups ?? []).map((g) => [g.id, g]));
      for (const group of gOverlay.groups) {
        existing.set(group.id, { ...(existing.get(group.id) ?? {}), ...group });
      }
      graph.groups = Array.from(existing.values());
    }

    const groupIdSet = new Set((graph.groups ?? []).map((g) => g.id));
    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    const edgeMap = new Map(graph.edges.map((e) => [e.id, e]));

    if (gOverlay.nodePatches) {
      for (const [nodeId, patch] of Object.entries(gOverlay.nodePatches)) {
        const node = nodeMap.get(nodeId);
        if (!node) {
          warnings.push(`图 "${graphId}" 中不存在节点 "${nodeId}"，已跳过`);
          continue;
        }
        if (patch.groupId !== undefined) {
          if (!groupIdSet.has(patch.groupId)) {
            warnings.push(
              `图 "${graphId}" 节点 "${nodeId}" 引用的分组 "${patch.groupId}" 不存在，已忽略 groupId`
            );
          } else {
            node.groupId = patch.groupId;
          }
        }
        if (patch.short !== undefined) node.short = patch.short;
        if (patch.plain !== undefined) node.plain = patch.plain;
        if (patch.tip !== undefined) node.tip = patch.tip;
        if (patch.reads !== undefined) node.reads = patch.reads;
        if (patch.writes !== undefined) node.writes = patch.writes;
        if (patch.pins !== undefined) node.pins = patch.pins;
      }
    }

    if (gOverlay.edgePatches) {
      for (const [edgeId, patch] of Object.entries(gOverlay.edgePatches)) {
        const edge = edgeMap.get(edgeId);
        if (!edge) {
          warnings.push(`图 "${graphId}" 中不存在边 "${edgeId}"，已跳过`);
          continue;
        }
        if (patch.label !== undefined) edge.label = patch.label;
        if (patch.kind !== undefined) edge.kind = patch.kind;
        if (patch.dashed !== undefined) edge.dashed = patch.dashed;
      }
    }

    if (gOverlay.views) {
      const existingViews = new Map((graph.views ?? []).map((v) => [v.id, v]));
      for (const view of gOverlay.views) {
        const cleanedView = { ...view };
        if (view.nodeIds) {
          const validIds = view.nodeIds.filter((nid) => {
            if (!nodeMap.has(nid)) {
              warnings.push(
                `图 "${graphId}" 视角 "${view.id}" 引用了不存在的节点 "${nid}"，已跳过`
              );
              return false;
            }
            return true;
          });
          cleanedView.nodeIds = validIds;
        }
        existingViews.set(view.id, cleanedView);
      }
      graph.views = Array.from(existingViews.values());
    }

    if (gOverlay.walkthroughs) {
      const existingWts = new Map((graph.walkthroughs ?? []).map((w) => [w.id, w]));
      for (const wt of gOverlay.walkthroughs) {
        const validSteps = [];
        for (const step of wt.steps) {
          if (!nodeMap.has(step.nodeId)) {
            warnings.push(
              `图 "${graphId}" 演练 "${wt.id}" 引用了不存在的节点 "${step.nodeId}"，已跳过该步骤`
            );
            continue;
          }
          const copyStep = { ...step };
          if (copyStep.edgeId && !edgeMap.has(copyStep.edgeId)) {
            warnings.push(
              `图 "${graphId}" 演练 "${wt.id}" 引用了不存在的边 "${copyStep.edgeId}"，已忽略 edgeId`
            );
            delete copyStep.edgeId;
          }
          validSteps.push(copyStep);
        }
        if (validSteps.length > 0) {
          existingWts.set(wt.id, { ...wt, steps: validSteps });
        } else {
          warnings.push(`图 "${graphId}" 演练 "${wt.id}" 无有效步骤，已跳过`);
        }
      }
      graph.walkthroughs = Array.from(existingWts.values());
    }
  }

  const finalCheck = validateDocument(doc);
  if (!finalCheck.ok || !finalCheck.document) {
    const details = finalCheck.errors.map((e) => `${e.code} (${e.path}): ${e.message}`).join("; ");
    throw new Error(`合并后文档校验失败：${details}`);
  }

  return { document: finalCheck.document, warnings };
}
