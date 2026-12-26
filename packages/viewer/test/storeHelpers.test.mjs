import assert from "node:assert/strict";
import test from "node:test";
import { cloneDocStructural } from "../src/store/storeHelpers.ts";

function makeDoc() {
  return {
    schemaVersion: "1.0",
    meta: {
      id: "demo",
      title: "Demo",
      preset: "lua",
      rootGraphId: "root",
    },
    files: {
      "a.lua": { language: "lua", content: "function a() end" },
      "b.lua": { language: "lua", content: "function b() end" },
    },
    graphs: {
      root: {
        id: "root",
        title: "Root",
        nodes: [{ id: "n1", name: "a", kind: "function", short: "fn a" }],
        edges: [],
      },
    },
  };
}

test("cloneDocStructural shares untouched files & meta references on graph edits", () => {
  const doc = makeDoc();
  const next = cloneDocStructural(doc, {
    touchMeta: false,
    touchGraphs: true,
    touchFiles: false,
  });

  assert.equal(next.meta, doc.meta);
  assert.equal(next.files, doc.files);
  assert.notEqual(next.graphs, doc.graphs);

  next.graphs.root.nodes[0].short = "updated";
  assert.equal(doc.graphs.root.nodes[0].short, "fn a");
});

test("cloneDocStructural shallow-copies files map and isolates replaced entries", () => {
  const doc = makeDoc();
  const next = cloneDocStructural(doc, {
    touchMeta: false,
    touchGraphs: false,
    touchFiles: true,
  });

  assert.equal(next.meta, doc.meta);
  assert.equal(next.graphs, doc.graphs);
  assert.notEqual(next.files, doc.files);

  next.files["a.lua"] = { language: "lua", content: "function a() return 1 end" };
  assert.equal(doc.files["a.lua"].content, "function a() end");
  assert.equal(next.files["b.lua"], doc.files["b.lua"]);
});
