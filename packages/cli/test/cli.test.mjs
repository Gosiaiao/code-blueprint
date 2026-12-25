import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { validateDocument } from "@code-blueprint/schema";
import { godotAdapter } from "../dist/adapters/godot.js";
import { luaAdapter } from "../dist/adapters/lua.js";
import { mergeBlueprintOverlay } from "../dist/merge.js";
import { injectDocumentIntoHtml, serializeForScriptTag } from "../dist/pack.js";

const CLI_ENTRY = path.resolve(import.meta.dirname, "../dist/index.js");

function makeSampleDocWithScriptTag() {
  return {
    schemaVersion: "1.0",
    meta: {
      id: "xss-check",
      title: "Injection & $& Test",
      preset: "generic",
      rootGraphId: "root",
    },
    files: {
      "demo.lua": {
        language: "lua",
        content: 'local s = "</script><script>alert(1)</script> $& $$ $1"',
      },
    },
    graphs: {
      root: {
        id: "root",
        title: "Root",
        nodes: [
          {
            id: "n1",
            name: "n1",
            kind: "entry",
            short: "test </script>",
            source: { file: "demo.lua", lineRange: [1, 1] },
          },
        ],
        edges: [],
      },
    },
  };
}

test("serializeForScriptTag escapes closing script tags and line separators", () => {
  const out = serializeForScriptTag({ text: "</script>\u2028\u2029" });
  assert.equal(out.includes("</script>"), false);
  assert.equal(out.includes("\\u003c/script\\u003e"), true);
  assert.deepEqual(JSON.parse(out), { text: "</script>\u2028\u2029" });
});

test("injectDocumentIntoHtml handles </script> and $& safely and round-trips", () => {
  const tpl = `<!doctype html><html><head><title>old</title></head><body><div id="root"></div><script id="blueprint-data" type="application/json"></script><script id="blueprint-layout" type="application/json"></script></body></html>`;
  const doc = makeSampleDocWithScriptTag();
  const layout = { positions: { root: { n1: { x: 120, y: 80 } } } };
  const html = injectDocumentIntoHtml(tpl, doc, layout);

  const dataMatch = html.match(
    /<script id="blueprint-data" type="application\/json">([\s\S]*?)<\/script>/
  );
  assert.ok(dataMatch, "blueprint-data script tag should remain intact");
  const parsedDoc = JSON.parse(dataMatch[1]);
  assert.equal(parsedDoc.files["demo.lua"].content, doc.files["demo.lua"].content);

  const layoutMatch = html.match(
    /<script id="blueprint-layout" type="application\/json">([\s\S]*?)<\/script>/
  );
  assert.ok(layoutMatch, "blueprint-layout script tag should remain intact");
  assert.deepEqual(JSON.parse(layoutMatch[1]), layout);
});

test("bp-cli validate and pack commands work end-to-end", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bp-cli-test-"));
  try {
    const docPath = path.join(tmpDir, "doc.json");
    const tplPath = path.join(tmpDir, "tpl.html");
    const outPath = path.join(tmpDir, "out.html");

    fs.writeFileSync(docPath, JSON.stringify(makeSampleDocWithScriptTag()), "utf8");
    fs.writeFileSync(
      tplPath,
      `<!doctype html><html><head><title>tpl</title></head><body><script id="blueprint-data" type="application/json"></script><script id="blueprint-layout" type="application/json"></script></body></html>`,
      "utf8"
    );

    const validateOut = execFileSync(process.execPath, [CLI_ENTRY, "validate", docPath], {
      encoding: "utf8",
    });
    assert.match(validateOut, /校验通过/);

    const packOut = execFileSync(
      process.execPath,
      [CLI_ENTRY, "pack", docPath, "-o", outPath, "--template", tplPath],
      { encoding: "utf8" }
    );
    assert.match(packOut, /打包成功/);
    const packedHtml = fs.readFileSync(outPath, "utf8");
    assert.equal(packedHtml.includes("xss-check"), true);
    assert.equal(packedHtml.includes("</script><script>alert(1)"), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("mergeBlueprintOverlay warns and skips unknown refs while blocking forbidden fields", () => {
  const skeleton = {
    schemaVersion: "1.0",
    meta: {
      id: "merge-demo",
      title: "Skeleton",
      preset: "lua",
      rootGraphId: "root",
    },
    files: {
      "main.lua": { language: "lua", content: "function a()\n  return 1\nend" },
    },
    graphs: {
      root: {
        id: "root",
        title: "Root",
        nodes: [
          {
            id: "a",
            name: "a",
            kind: "function",
            short: "orig",
            source: { file: "main.lua", lineRange: [1, 3] },
          },
        ],
        edges: [],
      },
    },
  };

  const overlay = {
    schemaVersion: "1.0",
    meta: { title: "Merged Title" },
    graphs: {
      root: {
        groups: [{ id: "g1", title: "Core", order: 1 }],
        nodePatches: {
          a: { groupId: "g1", short: "enhanced" },
          ghost_node: { short: "skip me" },
        },
        edgePatches: {
          "a->b#call#0": { label: "missing edge" },
        },
      },
      ghost_graph: { title: "Skip Graph" },
    },
  };

  const merged = mergeBlueprintOverlay(skeleton, overlay);
  assert.equal(merged.document.meta.title, "Merged Title");
  assert.equal(merged.document.graphs.root.nodes[0].short, "enhanced");
  assert.equal(merged.document.graphs.root.nodes[0].groupId, "g1");
  assert.deepEqual(merged.document.graphs.root.nodes[0].source.lineRange, [1, 3]);
  assert.ok(merged.warnings.length >= 3);

  assert.throws(() =>
    mergeBlueprintOverlay(skeleton, {
      schemaVersion: "1.0",
      files: {},
      graphs: { root: {} },
    })
  );
  assert.throws(() =>
    mergeBlueprintOverlay(skeleton, {
      schemaVersion: "1.0",
      graphs: { root: { nodePatches: { a: { source: { file: "x.lua" } } } } },
    })
  );
});

test("luaAdapter parses AST, handles comments/member funcs, and truncates large files", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bp-lua-scan-"));
  try {
    const mainLua = [
      'dofile_once("helper.lua")',
      "--[[ function fake_in_comment() end ]]",
      "function _entry()",
      "  global_state = 1",
      "  local x = helper_fn()",
      "  return x",
      "end",
    ].join("\n");
    const helperLua = [
      "M = {}",
      "M.util = function()",
      "  return 2",
      "end",
      "function helper_fn()",
      "  return M.util()",
      "end",
    ].join("\n");
    const hugeLua = "-- padding\n".repeat(7000) + "function tail_fn()\n  return 99\nend\n";

    fs.writeFileSync(path.join(tmpDir, "main.lua"), mainLua, "utf8");
    fs.writeFileSync(path.join(tmpDir, "helper.lua"), helperLua, "utf8");
    fs.writeFileSync(path.join(tmpDir, "huge.lua"), hugeLua, "utf8");

    assert.equal(luaAdapter.detect(tmpDir), 85);
    const doc = luaAdapter.scan(tmpDir, { maxFileBytes: 60 * 1024 });
    const check = validateDocument(doc);
    assert.equal(check.ok, true);
    assert.equal(check.warnings.length, 0);
    assert.equal(doc.files["huge.lua"].truncated, true);
    assert.equal(doc.files["main.lua"].truncated, undefined);

    const mainGraph = Object.values(doc.graphs).find((g) => g.title.includes("main.lua"));
    assert.ok(mainGraph);
    assert.equal(mainGraph.nodes.some((n) => n.name === "fake_in_comment"), false);
    assert.equal(mainGraph.nodes.some((n) => n.name === "_entry" && n.kind === "entry"), true);
    assert.ok(doc.graphs.root.edges.some((e) => e.label === "dofile"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("godotAdapter parses project.godot, uid:// refs, .tscn scenes, and .gd signals", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bp-godot-scan-"));
  try {
    fs.writeFileSync(
      path.join(tmpDir, "project.godot"),
      [
        "[application]",
        'config/name="MiniGodot"',
        'run/main_scene="uid://main_uid"',
        "[autoload]",
        'EventBus="*res://EventBus.gd"',
      ].join("\n"),
      "utf8"
    );
    fs.writeFileSync(
      path.join(tmpDir, "EventBus.gd"),
      ["extends Node", "signal scored(points: int)"].join("\n"),
      "utf8"
    );
    fs.writeFileSync(
      path.join(tmpDir, "Main.gd"),
      [
        "extends Control",
        "func _ready() -> void:",
        "\tEventBus.scored.connect(_on_scored)",
        "\ttrigger()",
        "func trigger() -> void:",
        "\tEventBus.scored.emit(10)",
        "func _on_scored(p: int) -> void:",
        "\tpass",
      ].join("\n"),
      "utf8"
    );
    fs.writeFileSync(path.join(tmpDir, "Main.gd.uid"), "uid://main_gd_uid\n", "utf8");
    fs.writeFileSync(
      path.join(tmpDir, "Main.tscn"),
      [
        '[gd_scene format=3 uid="uid://main_uid"]',
        '[ext_resource type="Script" uid="uid://main_gd_uid" path="res://Main.gd" id="1"]',
        '[node name="Main" type="Control"]',
        'script = ExtResource("1")',
      ].join("\n"),
      "utf8"
    );

    assert.equal(godotAdapter.detect(tmpDir), 95);
    const doc = godotAdapter.scan(tmpDir);
    const check = validateDocument(doc);
    assert.equal(check.ok, true);
    assert.equal(check.errors.length, 0);
    assert.equal(doc.meta.title, "MiniGodot");
    assert.ok(doc.graphs.root.nodes.some((n) => n.name === "EventBus" && n.kind === "signal_bus"));
    assert.ok(doc.graphs.root.nodes.some((n) => n.name === "Main.tscn" && n.kind === "scene"));
    assert.ok(doc.graphs.root.edges.some((e) => e.kind === "event" && e.label === "emit:scored"));
    assert.ok(doc.graphs.root.edges.some((e) => e.kind === "event" && e.label === "on:scored"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
