import type {
  BlueprintDocument,
  NormalizedBlueprintDocument,
  NormalizedBlueprintEdge,
  NormalizedBlueprintGraph,
} from "./types.js";

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function makeDeterministicEdgeId(
  from: string,
  to: string,
  kind: string | undefined,
  index: number
): string {
  return `${from}->${to}#${kind ?? "call"}#${index}`;
}

export function normalizeDocument(doc: BlueprintDocument): NormalizedBlueprintDocument {
  const copy = cloneValue(doc);
  const graphs: Record<string, NormalizedBlueprintGraph> = {};

  for (const [graphKey, graph] of Object.entries(copy.graphs)) {
    const usedIds = new Set<string>();
    for (const edge of graph.edges) {
      if (typeof edge.id === "string" && edge.id.length > 0) {
        usedIds.add(edge.id);
      }
    }

    const pairCounters = new Map<string, number>();
    const normalizedEdges: NormalizedBlueprintEdge[] = graph.edges.map((edge) => {
      if (typeof edge.id === "string" && edge.id.length > 0) {
        return { ...edge, id: edge.id };
      }

      const kind = edge.kind ?? "call";
      const baseKey = `${edge.from}->${edge.to}#${kind}`;
      let idx = pairCounters.get(baseKey) ?? 0;
      let candidate = makeDeterministicEdgeId(edge.from, edge.to, kind, idx);
      while (usedIds.has(candidate)) {
        idx += 1;
        candidate = makeDeterministicEdgeId(edge.from, edge.to, kind, idx);
      }
      pairCounters.set(baseKey, idx + 1);
      usedIds.add(candidate);

      return { ...edge, id: candidate };
    });

    graphs[graphKey] = {
      ...graph,
      edges: normalizedEdges,
    };
  }

  return {
    ...copy,
    graphs,
  };
}
