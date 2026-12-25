import { normalizeDocument } from "./normalize.js";
import type {
  BlueprintDocument,
  PresetName,
  ValidationIssue,
  ValidationResult,
} from "./types.js";

const VALID_PRESETS = new Set<PresetName>(["generic", "godot", "lua", "web"]);
const VALID_PORT_DIRECTIONS = new Set(["in", "out"]);
const VALID_PORT_SIDES = new Set(["left", "right", "top", "bottom"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function pushIssue(
  list: ValidationIssue[],
  severity: "error" | "warning",
  code: string,
  path: string,
  message: string
): void {
  list.push({ severity, code, path, message });
}

function countLines(content: string): number {
  if (content.length === 0) return 0;
  return content.split(/\r\n|\r|\n/).length;
}

export function validateDocument(raw: unknown): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!isRecord(raw)) {
    pushIssue(errors, "error", "INVALID_ROOT", "$", "文档根节点必须是 JSON 对象");
    return { ok: false, errors, warnings };
  }

  if (raw.schemaVersion !== "1.0") {
    pushIssue(
      errors,
      "error",
      "INVALID_SCHEMA_VERSION",
      "$.schemaVersion",
      `schemaVersion 必须为 "1.0"，当前为 ${JSON.stringify(raw.schemaVersion)}`
    );
  }

  if (!isRecord(raw.meta)) {
    pushIssue(errors, "error", "MISSING_META", "$.meta", "缺少 meta 对象");
  } else {
    if (!isNonEmptyString(raw.meta.id)) {
      pushIssue(errors, "error", "MISSING_META_ID", "$.meta.id", "meta.id 必须为非空字符串");
    }
    if (!isNonEmptyString(raw.meta.title)) {
      pushIssue(errors, "error", "MISSING_META_TITLE", "$.meta.title", "meta.title 必须为非空字符串");
    }
    if (!isNonEmptyString(raw.meta.preset) || !VALID_PRESETS.has(raw.meta.preset as PresetName)) {
      pushIssue(
        errors,
        "error",
        "INVALID_PRESET",
        "$.meta.preset",
        `meta.preset 必须为 generic | godot | lua | web 之一，当前为 ${JSON.stringify(raw.meta.preset)}`
      );
    }
    if (!isNonEmptyString(raw.meta.rootGraphId)) {
      pushIssue(
        errors,
        "error",
        "MISSING_ROOT_GRAPH_ID",
        "$.meta.rootGraphId",
        "meta.rootGraphId 必须为非空字符串"
      );
    }
  }

  const files = isRecord(raw.files) ? raw.files : undefined;
  if (raw.files !== undefined && !files) {
    pushIssue(errors, "error", "INVALID_FILES", "$.files", "files 必须为对象映射");
  }

  if (!isRecord(raw.graphs)) {
    pushIssue(errors, "error", "MISSING_GRAPHS", "$.graphs", "缺少 graphs 对象");
    return { ok: false, errors, warnings };
  }

  const graphKeys = Object.keys(raw.graphs);
  if (graphKeys.length === 0) {
    pushIssue(errors, "error", "EMPTY_GRAPHS", "$.graphs", "graphs 至少需要包含一张图");
  }

  if (isRecord(raw.meta) && isNonEmptyString(raw.meta.rootGraphId)) {
    if (!(raw.meta.rootGraphId in raw.graphs)) {
      pushIssue(
        errors,
        "error",
        "ROOT_GRAPH_NOT_FOUND",
        "$.meta.rootGraphId",
        `入口图 "${raw.meta.rootGraphId}" 在 graphs 中不存在`
      );
    }
  }

  const graphIds = new Set(graphKeys);

  for (const [graphKey, graphRaw] of Object.entries(raw.graphs)) {
    const gPath = `$.graphs.${graphKey}`;
    if (!isRecord(graphRaw)) {
      pushIssue(errors, "error", "INVALID_GRAPH", gPath, "图定义必须是对象");
      continue;
    }

    if (!isNonEmptyString(graphRaw.id)) {
      pushIssue(errors, "error", "MISSING_GRAPH_ID", `${gPath}.id`, "graph.id 必须为非空字符串");
    } else if (graphRaw.id !== graphKey) {
      pushIssue(
        warnings,
        "warning",
        "GRAPH_KEY_MISMATCH",
        `${gPath}.id`,
        `图 key "${graphKey}" 与 graph.id "${graphRaw.id}" 不一致`
      );
    }

    if (!isNonEmptyString(graphRaw.title)) {
      pushIssue(errors, "error", "MISSING_GRAPH_TITLE", `${gPath}.title`, "graph.title 必须为非空字符串");
    }

    const groupIds = new Set<string>();
    if (graphRaw.groups !== undefined) {
      if (!Array.isArray(graphRaw.groups)) {
        pushIssue(errors, "error", "INVALID_GROUPS", `${gPath}.groups`, "groups 必须为数组");
      } else {
        graphRaw.groups.forEach((group, idx) => {
          const p = `${gPath}.groups[${idx}]`;
          if (!isRecord(group) || !isNonEmptyString(group.id) || !isNonEmptyString(group.title)) {
            pushIssue(errors, "error", "INVALID_GROUP", p, "group 必须包含非空 id 与 title");
            return;
          }
          if (groupIds.has(group.id)) {
            pushIssue(errors, "error", "DUPLICATE_GROUP_ID", `${p}.id`, `重复的 group.id: "${group.id}"`);
          }
          groupIds.add(group.id);
        });
      }
    }

    const nodeIds = new Set<string>();
    const nodePortMap = new Map<string, Set<string>>();
    if (!Array.isArray(graphRaw.nodes)) {
      pushIssue(errors, "error", "INVALID_NODES", `${gPath}.nodes`, "nodes 必须为数组");
    } else {
      graphRaw.nodes.forEach((node, idx) => {
        const p = `${gPath}.nodes[${idx}]`;
        if (!isRecord(node)) {
          pushIssue(errors, "error", "INVALID_NODE", p, "node 必须是对象");
          return;
        }
        if (!isNonEmptyString(node.id)) {
          pushIssue(errors, "error", "MISSING_NODE_ID", `${p}.id`, "node.id 必须为非空字符串");
          return;
        }
        if (nodeIds.has(node.id)) {
          pushIssue(errors, "error", "DUPLICATE_NODE_ID", `${p}.id`, `重复的 node.id: "${node.id}"`);
        }
        nodeIds.add(node.id);

        if (!isNonEmptyString(node.name)) {
          pushIssue(errors, "error", "MISSING_NODE_NAME", `${p}.name`, `节点 "${node.id}" 缺少 name`);
        }
        if (!isNonEmptyString(node.kind)) {
          pushIssue(errors, "error", "MISSING_NODE_KIND", `${p}.kind`, `节点 "${node.id}" 缺少 kind`);
        }
        if (typeof node.short !== "string") {
          pushIssue(errors, "error", "MISSING_NODE_SHORT", `${p}.short`, `节点 "${node.id}" 缺少 short 字符串`);
        }

        if (node.groupId !== undefined) {
          if (!isNonEmptyString(node.groupId) || !groupIds.has(node.groupId)) {
            pushIssue(
              errors,
              "error",
              "BROKEN_GROUP_REF",
              `${p}.groupId`,
              `节点 "${node.id}" 引用了不存在的 groupId: "${String(node.groupId)}"`
            );
          }
        }

        if (node.subgraphId !== undefined) {
          if (!isNonEmptyString(node.subgraphId) || !graphIds.has(node.subgraphId)) {
            pushIssue(
              errors,
              "error",
              "BROKEN_SUBGRAPH_REF",
              `${p}.subgraphId`,
              `节点 "${node.id}" 引用了不存在的 subgraphId: "${String(node.subgraphId)}"`
            );
          }
        }

        if (node.ports !== undefined) {
          if (!Array.isArray(node.ports)) {
            pushIssue(
              errors,
              "error",
              "INVALID_NODE_PORTS",
              `${p}.ports`,
              `节点 "${node.id}" 的 ports 必须为数组`
            );
          } else {
            const portIds = new Set<string>();
            node.ports.forEach((port, portIdx) => {
              const pp = `${p}.ports[${portIdx}]`;
              if (!isRecord(port)) {
                pushIssue(errors, "error", "INVALID_PORT", pp, `节点 "${node.id}" 的引脚必须是对象`);
                return;
              }
              if (!isNonEmptyString(port.id)) {
                pushIssue(
                  errors,
                  "error",
                  "INVALID_PORT_ID",
                  `${pp}.id`,
                  `节点 "${node.id}" 的引脚 id 必须为非空字符串`
                );
                return;
              }
              if (portIds.has(port.id)) {
                pushIssue(
                  errors,
                  "error",
                  "DUPLICATE_PORT_ID",
                  `${pp}.id`,
                  `节点 "${node.id}" 存在重复的引脚 id: "${port.id}"`
                );
              }
              portIds.add(port.id);

              if (typeof port.label !== "string") {
                pushIssue(
                  errors,
                  "error",
                  "INVALID_PORT_LABEL",
                  `${pp}.label`,
                  `节点 "${node.id}" 的引脚 "${port.id}" 缺少 label 字符串`
                );
              }
              if (!isNonEmptyString(port.direction) || !VALID_PORT_DIRECTIONS.has(port.direction)) {
                pushIssue(
                  errors,
                  "error",
                  "INVALID_PORT_DIRECTION",
                  `${pp}.direction`,
                  `节点 "${node.id}" 的引脚 "${port.id}" direction 必须为 "in" 或 "out"`
                );
              }
              if (
                port.side !== undefined &&
                (!isNonEmptyString(port.side) || !VALID_PORT_SIDES.has(port.side))
              ) {
                pushIssue(
                  errors,
                  "error",
                  "INVALID_PORT_SIDE",
                  `${pp}.side`,
                  `节点 "${node.id}" 的引脚 "${port.id}" side 必须为 left | right | top | bottom`
                );
              }
              if (
                port.ratio !== undefined &&
                (typeof port.ratio !== "number" ||
                  !Number.isFinite(port.ratio) ||
                  port.ratio <= 0 ||
                  port.ratio >= 1)
              ) {
                pushIssue(
                  errors,
                  "error",
                  "INVALID_PORT_RATIO",
                  `${pp}.ratio`,
                  `节点 "${node.id}" 的引脚 "${port.id}" ratio 必须为 (0, 1) 之间的数字`
                );
              }
            });
            nodePortMap.set(node.id, portIds);
          }
        }

        if (node.source !== undefined) {
          if (!isRecord(node.source)) {
            pushIssue(errors, "error", "INVALID_SOURCE", `${p}.source`, `节点 "${node.id}" 的 source 必须是对象`);
          } else {
            const fileKey = isNonEmptyString(node.source.file) ? node.source.file : undefined;
            const fileEntry = fileKey && files ? files[fileKey] : undefined;

            if (fileKey && files && !(fileKey in files)) {
              pushIssue(
                errors,
                "error",
                "BROKEN_FILE_REF",
                `${p}.source.file`,
                `节点 "${node.id}" 引用了未在 files 中定义的文件: "${fileKey}"`
              );
            }

            if (isRecord(fileEntry) && fileEntry.truncated === true && !isNonEmptyString(node.source.snippet)) {
              pushIssue(
                warnings,
                "warning",
                "TRUNCATED_FILE_NO_SNIPPET",
                `${p}.source.snippet`,
                `节点 "${node.id}" 引用了已截断文件 "${fileKey}"，但未提供备用 snippet`
              );
            }

            if (node.source.lineRange !== undefined) {
              const range = node.source.lineRange;
              if (
                !Array.isArray(range) ||
                range.length !== 2 ||
                !Number.isInteger(range[0]) ||
                !Number.isInteger(range[1]) ||
                range[0] < 1 ||
                range[1] < range[0]
              ) {
                pushIssue(
                  errors,
                  "error",
                  "INVALID_LINE_RANGE",
                  `${p}.source.lineRange`,
                  `节点 "${node.id}" 的 lineRange 必须为满足 1 <= start <= end 的整数二元组`
                );
              } else if (isRecord(fileEntry) && typeof fileEntry.content === "string") {
                const total = countLines(fileEntry.content);
                if (range[1] > total) {
                  pushIssue(
                    errors,
                    "error",
                    "LINE_RANGE_OUT_OF_BOUNDS",
                    `${p}.source.lineRange`,
                    `节点 "${node.id}" 行号 [${range[0]}, ${range[1]}] 超出文件 "${fileKey}" 总行数 (${total})`
                  );
                }
              }
            }
          }
        }
      });
    }

    const explicitEdgeIds = new Set<string>();
    if (!Array.isArray(graphRaw.edges)) {
      pushIssue(errors, "error", "INVALID_EDGES", `${gPath}.edges`, "edges 必须为数组");
    } else {
      graphRaw.edges.forEach((edge, idx) => {
        const p = `${gPath}.edges[${idx}]`;
        if (!isRecord(edge)) {
          pushIssue(errors, "error", "INVALID_EDGE", p, "edge 必须是对象");
          return;
        }
        if (edge.id !== undefined) {
          if (!isNonEmptyString(edge.id)) {
            pushIssue(errors, "error", "INVALID_EDGE_ID", `${p}.id`, "edge.id 若提供则必须为非空字符串");
          } else if (explicitEdgeIds.has(edge.id)) {
            pushIssue(errors, "error", "DUPLICATE_EDGE_ID", `${p}.id`, `重复的 edge.id: "${edge.id}"`);
          } else {
            explicitEdgeIds.add(edge.id);
          }
        }
        if (!isNonEmptyString(edge.from) || !nodeIds.has(edge.from)) {
          pushIssue(
            errors,
            "error",
            "BROKEN_EDGE_FROM",
            `${p}.from`,
            `边起点节点不存在: "${String(edge.from)}"`
          );
        }
        if (!isNonEmptyString(edge.to) || !nodeIds.has(edge.to)) {
          pushIssue(
            errors,
            "error",
            "BROKEN_EDGE_TO",
            `${p}.to`,
            `边终点节点不存在: "${String(edge.to)}"`
          );
        }
        if (edge.fromPort !== undefined && isNonEmptyString(edge.from)) {
          const fromPorts = nodePortMap.get(edge.from);
          if (fromPorts && (!isNonEmptyString(edge.fromPort) || !fromPorts.has(edge.fromPort))) {
            pushIssue(
              warnings,
              "warning",
              "UNKNOWN_FROM_PORT",
              `${p}.fromPort`,
              `边起点 "${edge.from}" 未定义引脚 "${String(edge.fromPort)}"`
            );
          }
        }
        if (edge.toPort !== undefined && isNonEmptyString(edge.to)) {
          const toPorts = nodePortMap.get(edge.to);
          if (toPorts && (!isNonEmptyString(edge.toPort) || !toPorts.has(edge.toPort))) {
            pushIssue(
              warnings,
              "warning",
              "UNKNOWN_TO_PORT",
              `${p}.toPort`,
              `边终点 "${edge.to}" 未定义引脚 "${String(edge.toPort)}"`
            );
          }
        }
      });
    }

    const viewIds = new Set<string>();
    if (graphRaw.views !== undefined) {
      if (!Array.isArray(graphRaw.views)) {
        pushIssue(errors, "error", "INVALID_VIEWS", `${gPath}.views`, "views 必须为数组");
      } else {
        graphRaw.views.forEach((view, idx) => {
          const p = `${gPath}.views[${idx}]`;
          if (!isRecord(view) || !isNonEmptyString(view.id) || !isNonEmptyString(view.name)) {
            pushIssue(errors, "error", "INVALID_VIEW", p, "view 必须包含非空 id 与 name");
            return;
          }
          if (viewIds.has(view.id)) {
            pushIssue(errors, "error", "DUPLICATE_VIEW_ID", `${p}.id`, `重复的 view.id: "${view.id}"`);
          }
          viewIds.add(view.id);

          if (view.nodeIds !== undefined) {
            if (!Array.isArray(view.nodeIds)) {
              pushIssue(errors, "error", "INVALID_VIEW_NODES", `${p}.nodeIds`, "view.nodeIds 必须为数组");
            } else {
              view.nodeIds.forEach((nid, nIdx) => {
                if (!isNonEmptyString(nid) || !nodeIds.has(nid)) {
                  pushIssue(
                    errors,
                    "error",
                    "BROKEN_VIEW_NODE_REF",
                    `${p}.nodeIds[${nIdx}]`,
                    `视角 "${view.id}" 引用了不存在的节点: "${String(nid)}"`
                  );
                }
              });
            }
          }
        });
      }
    }

    const wtIds = new Set<string>();
    if (graphRaw.walkthroughs !== undefined) {
      if (!Array.isArray(graphRaw.walkthroughs)) {
        pushIssue(errors, "error", "INVALID_WALKTHROUGHS", `${gPath}.walkthroughs`, "walkthroughs 必须为数组");
      } else {
        // Compute normalized edge ids only when edges array is present for accurate edgeId validation
        const knownEdgeIds = new Set<string>();
        if (Array.isArray(graphRaw.edges)) {
          const used = new Set<string>();
          for (const e of graphRaw.edges) {
            if (isRecord(e) && isNonEmptyString(e.id)) used.add(e.id);
          }
          const counters = new Map<string, number>();
          for (const e of graphRaw.edges) {
            if (!isRecord(e)) continue;
            if (isNonEmptyString(e.id)) {
              knownEdgeIds.add(e.id);
              continue;
            }
            if (isNonEmptyString(e.from) && isNonEmptyString(e.to)) {
              const kind = isNonEmptyString(e.kind) ? e.kind : "call";
              const key = `${e.from}->${e.to}#${kind}`;
              let c = counters.get(key) ?? 0;
              let cand = `${key}#${c}`;
              while (used.has(cand)) {
                c += 1;
                cand = `${key}#${c}`;
              }
              counters.set(key, c + 1);
              used.add(cand);
              knownEdgeIds.add(cand);
            }
          }
        }

        graphRaw.walkthroughs.forEach((wt, idx) => {
          const p = `${gPath}.walkthroughs[${idx}]`;
          if (!isRecord(wt) || !isNonEmptyString(wt.id) || !isNonEmptyString(wt.title) || !Array.isArray(wt.steps)) {
            pushIssue(errors, "error", "INVALID_WALKTHROUGH", p, "walkthrough 必须包含非空 id、title 和 steps 数组");
            return;
          }
          if (wtIds.has(wt.id)) {
            pushIssue(errors, "error", "DUPLICATE_WALKTHROUGH_ID", `${p}.id`, `重复的 walkthrough.id: "${wt.id}"`);
          }
          wtIds.add(wt.id);

          wt.steps.forEach((step, sIdx) => {
            const sp = `${p}.steps[${sIdx}]`;
            if (!isRecord(step) || !isNonEmptyString(step.nodeId) || typeof step.text !== "string") {
              pushIssue(errors, "error", "INVALID_WALKTHROUGH_STEP", sp, "step 必须包含 nodeId 与 text");
              return;
            }
            if (!nodeIds.has(step.nodeId)) {
              pushIssue(
                errors,
                "error",
                "BROKEN_WALKTHROUGH_NODE_REF",
                `${sp}.nodeId`,
                `演练步骤引用了不存在的节点: "${step.nodeId}"`
              );
            }
            if (step.edgeId !== undefined) {
              if (!isNonEmptyString(step.edgeId) || !knownEdgeIds.has(step.edgeId)) {
                pushIssue(
                  errors,
                  "error",
                  "BROKEN_WALKTHROUGH_EDGE_REF",
                  `${sp}.edgeId`,
                  `演练步骤引用了不存在的边 ID: "${String(step.edgeId)}"`
                );
              }
            }
          });
        });
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings };
  }

  return {
    ok: true,
    errors,
    warnings,
    document: normalizeDocument(raw as unknown as BlueprintDocument),
  };
}

export function validateOverlay(raw: unknown): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!isRecord(raw)) {
    pushIssue(errors, "error", "INVALID_OVERLAY_ROOT", "$", "Overlay 根节点必须是 JSON 对象");
    return { ok: false, errors, warnings };
  }

  if (raw.schemaVersion !== "1.0") {
    pushIssue(
      errors,
      "error",
      "INVALID_SCHEMA_VERSION",
      "$.schemaVersion",
      `Overlay schemaVersion 必须为 "1.0"，当前为 ${JSON.stringify(raw.schemaVersion)}`
    );
  }

  if ("files" in raw) {
    pushIssue(
      errors,
      "error",
      "OVERLAY_FORBIDDEN_FILES",
      "$.files",
      "Overlay 不允许包含或修改 files（只读保护）"
    );
  }

  if (!isRecord(raw.graphs)) {
    pushIssue(errors, "error", "MISSING_GRAPHS", "$.graphs", "Overlay 缺少 graphs 对象");
    return { ok: false, errors, warnings };
  }

  for (const [graphKey, graphOverlay] of Object.entries(raw.graphs)) {
    const gPath = `$.graphs.${graphKey}`;
    if (!isRecord(graphOverlay)) {
      pushIssue(errors, "error", "INVALID_GRAPH_OVERLAY", gPath, "图补丁必须是对象");
      continue;
    }

    if ("nodes" in graphOverlay || "edges" in graphOverlay) {
      pushIssue(
        errors,
        "error",
        "OVERLAY_FORBIDDEN_TOPOLOGY",
        gPath,
        "Overlay 不允许直接覆写 nodes/edges 拓扑，请使用 nodePatches/edgePatches"
      );
    }

    if (graphOverlay.nodePatches !== undefined) {
      if (!isRecord(graphOverlay.nodePatches)) {
        pushIssue(errors, "error", "INVALID_NODE_PATCHES", `${gPath}.nodePatches`, "nodePatches 必须为对象");
      } else {
        for (const [nodeId, patch] of Object.entries(graphOverlay.nodePatches)) {
          const np = `${gPath}.nodePatches.${nodeId}`;
          if (!isRecord(patch)) {
            pushIssue(errors, "error", "INVALID_NODE_PATCH", np, "节点补丁必须为对象");
            continue;
          }
          if ("source" in patch) {
            pushIssue(
              errors,
              "error",
              "OVERLAY_FORBIDDEN_SOURCE",
              `${np}.source`,
              `节点 "${nodeId}" 的补丁不允许修改 source（行号与源码受只读保护）`
            );
          }
          if ("subgraphId" in patch) {
            pushIssue(
              errors,
              "error",
              "OVERLAY_FORBIDDEN_SUBGRAPH",
              `${np}.subgraphId`,
              `节点 "${nodeId}" 的补丁不允许修改 subgraphId`
            );
          }
        }
      }
    }

    if (graphOverlay.edgePatches !== undefined && !isRecord(graphOverlay.edgePatches)) {
      pushIssue(errors, "error", "INVALID_EDGE_PATCHES", `${gPath}.edgePatches`, "edgePatches 必须为对象");
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
  };
}
