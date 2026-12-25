import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  isPathInsideRoot,
  readLocalSourceFile,
  rescanLocalSourceFile,
  writeLocalSourceFile,
} from "../src/server/fsBridgeCore.mjs";
import { computeLineDiff } from "../src/utils/lineDiff.ts";
import { parseRichTextSegments } from "../src/utils/richTextParse.ts";

test("isPathInsideRoot blocks parent traversal escapes", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bp-fs-root-"));
  try {
    assert.equal(isPathInsideRoot(tmp, path.join(tmp, "scripts", "a.lua")), true);
    assert.equal(isPathInsideRoot(tmp, path.resolve(tmp, "..", "outside.lua")), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("readLocalSourceFile and writeLocalSourceFile reject traversal", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bp-fs-trav-"));
  try {
    assert.throws(
      () => readLocalSourceFile(tmp, "../evil.lua"),
      (err) => err.statusCode === 403
    );
    assert.throws(
      () =>
        writeLocalSourceFile({
          rootDir: tmp,
          file: "../evil.lua",
          mode: "append-function",
          code: "function x() end",
        }),
      (err) => err.statusCode === 403
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("replace-range preserves CRLF and returns exact newLineRange and lineDelta", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bp-fs-rep-"));
  try {
    const filePath = path.join(tmp, "gun.lua");
    fs.writeFileSync(
      filePath,
      ["function a()", "  return 1", "end", "function b()", "  return 2", "end"].join("\r\n"),
      "utf8"
    );

    const res = writeLocalSourceFile({
      rootDir: tmp,
      file: "gun.lua",
      mode: "replace-range",
      lineRange: [1, 3],
      code: "function a()\n  local x = 1\n  x = x + 2\n  return x\nend",
    });

    assert.equal(res.ok, true);
    assert.deepEqual(res.newLineRange, [1, 5]);
    assert.equal(res.lineDelta, 2);
    assert.equal(res.newContent.includes("\r\n"), true);

    const disk = fs.readFileSync(filePath, "utf8");
    assert.equal(disk, res.newContent);
    assert.ok(disk.includes("function b()"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("append-function creates nested missing files and appends cleanly to existing files", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bp-fs-app-"));
  try {
    const first = writeLocalSourceFile({
      rootDir: tmp,
      file: "scripts/custom.lua",
      mode: "append-function",
      code: "function foo()\n  return true\nend",
      createIfMissing: true,
    });
    assert.equal(first.ok, true);
    assert.deepEqual(first.newLineRange, [1, 3]);
    assert.equal(first.lineDelta, 0);

    const second = writeLocalSourceFile({
      rootDir: tmp,
      file: "scripts/custom.lua",
      mode: "append-function",
      code: "function bar()\n  return foo()\nend",
    });
    assert.equal(second.ok, true);
    assert.deepEqual(second.newLineRange, [5, 7]);
    assert.equal(second.lineDelta, 0);

    const readBack = readLocalSourceFile(tmp, "scripts/custom.lua");
    assert.equal(readBack.exists, true);
    assert.ok(readBack.content.includes("function foo()"));
    assert.ok(readBack.content.includes("function bar()"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("rescanLocalSourceFile scans .lua and .gd functions/calls and blocks traversal", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bp-fs-rescan-"));
  try {
    assert.throws(
      () => rescanLocalSourceFile({ rootDir: tmp, file: "../outside.lua" }),
      (err) => err.statusCode === 403
    );

    const luaFile = path.join(tmp, "demo.lua");
    fs.writeFileSync(
      luaFile,
      [
        "function helper(x)",
        "  return x + 1",
        "end",
        "",
        "function _start_shot()",
        "  print('go')",
        "  return helper(10)",
        "end",
      ].join("\n"),
      "utf8"
    );

    const luaRes = rescanLocalSourceFile({ rootDir: tmp, file: "demo.lua" });
    assert.equal(luaRes.ok, true);
    assert.equal(luaRes.language, "lua");
    assert.equal(luaRes.functions.length, 2);
    assert.equal(luaRes.functions[0].name, "helper");
    assert.equal(luaRes.functions[0].startLine, 1);
    assert.equal(luaRes.functions[0].endLine, 3);
    assert.equal(luaRes.functions[1].name, "_start_shot");
    assert.equal(luaRes.functions[1].kind, "entry");
    assert.deepEqual(luaRes.functions[1].calls, ["helper"]);

    const gdFile = path.join(tmp, "player.gd");
    fs.writeFileSync(
      gdFile,
      [
        "extends Node",
        "",
        "func _ready():",
        "\tsetup()",
        "",
        "func setup():",
        "\tprint('ready')",
      ].join("\n"),
      "utf8"
    );

    const gdRes = rescanLocalSourceFile({ rootDir: tmp, file: "player.gd" });
    assert.equal(gdRes.ok, true);
    assert.equal(gdRes.language, "gdscript");
    assert.equal(gdRes.functions.length, 2);
    assert.equal(gdRes.functions[0].name, "_ready");
    assert.equal(gdRes.functions[0].kind, "entry");
    assert.deepEqual(gdRes.functions[0].calls, ["setup"]);
    assert.equal(gdRes.functions[1].name, "setup");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("computeLineDiff handles append, mid-file edit with collapsing, and CRLF", () => {
  const app = computeLineDiff("", "a\nb\nc", 10, 2);
  assert.equal(app.added, 3);
  assert.equal(app.removed, 0);
  assert.equal(app.lines[0].newLine, 10);

  const oldTxt = Array.from({ length: 12 }, (_, i) => `line_${i + 1}`).join("\r\n");
  const newLines = Array.from({ length: 12 }, (_, i) => `line_${i + 1}`);
  newLines[5] = "line_6_updated";
  const newTxt = newLines.join("\n");

  const diff = computeLineDiff(oldTxt, newTxt, 1, 2);
  assert.equal(diff.added, 1);
  assert.equal(diff.removed, 1);
  assert.ok(diff.lines.some((l) => l.type === "hunk"));
  assert.ok(diff.lines.some((l) => l.type === "del" && l.text === "line_6"));
  assert.ok(diff.lines.some((l) => l.type === "add" && l.text === "line_6_updated"));
});

test("parseRichTextSegments parses inline code, bold, italic, breaks without raw HTML", () => {
  const segs = parseRichTextSegments("调用 `_start_shot` 修改 **deck** 与 *mana*\n第二行 <script>");
  assert.deepEqual(segs, [
    { type: "text", value: "调用 " },
    { type: "code", value: "_start_shot" },
    { type: "text", value: " 修改 " },
    { type: "bold", value: "deck" },
    { type: "text", value: " 与 " },
    { type: "italic", value: "mana" },
    { type: "break" },
    { type: "text", value: "第二行 <script>" },
  ]);
});
