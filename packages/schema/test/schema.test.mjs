import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeDocument,
  resolveEdgeStyle,
  resolveNodeStyle,
  validateDocument,
  validateOverlay,
} from "../dist/index.js";

function createMinimalDoc() {
  return {
    schemaVersion: "1.0",
    meta: {
      id: "test-proj",
      title: "Test Blueprint",
      preset: "lua",
      rootGraphId: "root",
    },
    files: {
      "main.lua": {
        language: "lua",
        content: "function a()\n  return 1\nend\nfunction b()\n  a()\nend",
      },
      "big.lua": {
        language: "lua",
        truncated: true,
      },
    },
    graphs: {
      root: {
        id: "root",
        title: "Root",
        groups: [{ id: "g1", title: "Core", order: 1 }],
        nodes: [
          {
            id: "a",
            name: "a",
            kind: "entry",
            groupId: "g1",
            short: "entry fn",
            source: { file: "main.lua", lineRange: [1, 3] },
          },
          {
            id: "b",
            name: "b",
            kind: "function",
            groupId: "g1",
            subgraphId: "sub",
            short: "worker fn",
            source: { file: "big.lua", snippet: "-- big snippet" },
          },
        ],
        edges: [
          { from: "a", to: "b", kind: "call", label: "step 1" },
          { from: "a", to: "b", kind: "call", label: "step 2" },
          { from: "a", to: "b", kind: "event", label: "notify" },
        ],
        views: [{ id: "v1", name: "Main", nodeIds: ["a", "b"] }],
        walkthroughs: [
          {
            id: "w1",
            title: "Demo",
            steps: [{ nodeId: "b", edgeId: "a->b#event#0", text: "fire event" }],
          },
        ],
      },
      sub: {
        id: "sub",
        title: "Subgraph",
        nodes: [{ id: "s1", name: "s1", kind: "function", short: "inner" }],
        edges: [],
      },
    },
  };
}

test("validates and normalizes deterministic parallel edge ids", () => {
  const doc = createMinimalDoc();
  const result = validateDocument(doc);
  assert.equal(result.ok, true);
  assert.equal(result.errors.length, 0);
  assert.equal(result.warnings.length, 0);
  assert.ok(result.document);

  const ids = result.document.graphs.root.edges.map((e) => e.id);
  assert.deepEqual(ids, ["a->b#call#0", "a->b#call#1", "a->b#event#0"]);

  // Ensure normalizeDocument is deterministic and idempotent
  const renorm = normalizeDocument(result.document);
  assert.deepEqual(
    renorm.graphs.root.edges.map((e) => e.id),
    ids
  );
});

test("detects broken refs, duplicate ids, and out-of-bounds line ranges", () => {
  const doc = createMinimalDoc();
  doc.graphs.root.nodes.push({
    id: "a",
    name: "dup",
    kind: "function",
    groupId: "missing_group",
    subgraphId: "missing_sub",
    short: "dup",
    source: { file: "main.lua", lineRange: [1, 999] },
  });
  doc.graphs.root.edges.push({ from: "a", to: "ghost", kind: "call" });
  doc.graphs.root.walkthroughs[0].steps.push({
    nodeId: "a",
    edgeId: "nonexistent#0",
    text: "bad edge",
  });

  const result = validateDocument(doc);
  assert.equal(result.ok, false);
  const codes = new Set(result.errors.map((e) => e.code));
  assert.ok(codes.has("DUPLICATE_NODE_ID"));
  assert.ok(codes.has("BROKEN_GROUP_REF"));
  assert.ok(codes.has("BROKEN_SUBGRAPH_REF"));
  assert.ok(codes.has("LINE_RANGE_OUT_OF_BOUNDS"));
  assert.ok(codes.has("BROKEN_EDGE_TO"));
  assert.ok(codes.has("BROKEN_WALKTHROUGH_EDGE_REF"));
});

test("warns when truncated file node omits snippet", () => {
  const doc = createMinimalDoc();
  delete doc.graphs.root.nodes[1].source.snippet;
  const result = validateDocument(doc);
  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.warnings[0].code, "TRUNCATED_FILE_NO_SNIPPET");
});

test("enforces read-only rules on BlueprintOverlay", () => {
  const validOverlay = {
    schemaVersion: "1.0",
    graphs: {
      root: {
        groups: [{ id: "g1", title: "Core" }],
        nodePatches: { a: { short: "updated", plain: "details" } },
      },
    },
  };
  assert.equal(validateOverlay(validOverlay).ok, true);

  const badOverlay = {
    schemaVersion: "1.0",
    files: {},
    graphs: {
      root: {
        nodePatches: {
          a: { source: { file: "hack.lua", lineRange: [1, 2] } },
        },
      },
    },
  };
  const badRes = validateOverlay(badOverlay);
  assert.equal(badRes.ok, false);
  const codes = new Set(badRes.errors.map((e) => e.code));
  assert.ok(codes.has("OVERLAY_FORBIDDEN_FILES"));
  assert.ok(codes.has("OVERLAY_FORBIDDEN_SOURCE"));
});

test("resolves preset and custom node/edge styles", () => {
  const doc = createMinimalDoc();
  doc.meta.customNodeKinds = {
    custom_x: { label: "Custom", tag: "CUST", accent: "#123456" },
  };
  assert.equal(resolveNodeStyle(doc, "entry").tag, "ENTRY");
  assert.equal(resolveNodeStyle(doc, "custom_x").accent, "#123456");
  assert.equal(resolveEdgeStyle(doc, "loop").handleRole, "loop");
  assert.equal(resolveEdgeStyle(doc, "event").handleRole, "event");
  assert.equal(resolveEdgeStyle(doc, "call").handleRole, "main");
});

test("validates custom ports, sourceRoot, and warns on unknown edge port refs", () => {
  const doc = createMinimalDoc();
  doc.meta.sourceRoot = "D:\\demo-project";
  doc.graphs.root.nodes[0].ports = [
    { id: "in_exec", label: "exec", direction: "in", side: "left", kind: "call" },
    { id: "out_val", label: "value", direction: "out", side: "right", kind: "data" },
  ];
  doc.graphs.root.nodes[1].ports = [
    { id: "in_val", label: "in", direction: "in", side: "left", kind: "data" },
  ];
  doc.graphs.root.edges[0].fromPort = "out_val";
  doc.graphs.root.edges[0].toPort = "in_val";

  const okRes = validateDocument(doc);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.errors.length, 0);
  assert.equal(okRes.warnings.length, 0);

  // Unknown port warns without hard-failing
  doc.graphs.root.edges[0].fromPort = "missing_out";
  const warnRes = validateDocument(doc);
  assert.equal(warnRes.ok, true);
  assert.ok(warnRes.warnings.some((w) => w.code === "UNKNOWN_FROM_PORT"));

  // Duplicate port id on same node fails
  doc.graphs.root.nodes[0].ports.push({
    id: "out_val",
    label: "dup",
    direction: "out",
  });
  const errRes = validateDocument(doc);
  assert.equal(errRes.ok, false);
  assert.ok(errRes.errors.some((e) => e.code === "DUPLICATE_PORT_ID"));
});
