import fs from "node:fs";
import path from "node:path";
import luaparse from "luaparse";

/**
 * Check whether `targetPath` resolves strictly inside `rootDir`.
 * Handles Windows drive/case normalization to prevent traversal escapes.
 */
export function isPathInsideRoot(rootDir, targetPath) {
  if (typeof rootDir !== "string" || typeof targetPath !== "string") return false;
  if (!rootDir.trim() || !targetPath.trim()) return false;

  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(targetPath);

  const normRoot = process.platform === "win32" ? absRoot.toLowerCase() : absRoot;
  const normTarget = process.platform === "win32" ? absTarget.toLowerCase() : absTarget;

  const rel = path.relative(normRoot, normTarget);
  if (!rel) return true;
  return !rel.startsWith("..") && !path.isAbsolute(rel);
}

function splitLinesPreserveInfo(content) {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.length === 0 ? [] : content.split(/\r\n|\r|\n/);
  return { eol, lines };
}

function resolveValidatedTarget(rootDir, relFile) {
  if (typeof rootDir !== "string" || !rootDir.trim()) {
    const err = new Error("请先填写源码根目录（sourceRoot）。");
    err.statusCode = 400;
    throw err;
  }
  if (typeof relFile !== "string" || !relFile.trim()) {
    const err = new Error("请先填写目标相对文件路径。");
    err.statusCode = 400;
    throw err;
  }

  const absRoot = path.resolve(rootDir.trim());
  if (!fs.existsSync(absRoot) || !fs.statSync(absRoot).isDirectory()) {
    const err = new Error(`源码根目录不存在或不是文件夹：${absRoot}`);
    err.statusCode = 404;
    throw err;
  }

  const absTarget = path.resolve(absRoot, relFile.trim());
  if (!isPathInsideRoot(absRoot, absTarget)) {
    const err = new Error(`安全拒绝：路径超出源码根目录范围（${relFile}）`);
    err.statusCode = 403;
    throw err;
  }

  return { absRoot, absTarget };
}

/**
 * Read a local source file inside `rootDir`.
 */
export function readLocalSourceFile(rootDir, relFile) {
  const { absTarget } = resolveValidatedTarget(rootDir, relFile);

  if (!fs.existsSync(absTarget)) {
    return {
      ok: true,
      exists: false,
      fullPath: absTarget,
      content: "",
      lineCount: 0,
      mtimeMs: 0,
    };
  }

  const stat = fs.statSync(absTarget);
  if (!stat.isFile()) {
    const err = new Error(`目标路径不是普通文件：${absTarget}`);
    err.statusCode = 400;
    throw err;
  }

  const content = fs.readFileSync(absTarget, "utf8");
  const { lines } = splitLinesPreserveInfo(content);
  return {
    ok: true,
    exists: true,
    fullPath: absTarget,
    content,
    lineCount: lines.length,
    mtimeMs: stat.mtimeMs,
  };
}

/**
 * Safely write source changes back to disk inside `rootDir`.
 * Modes: "replace-range" | "append-function" | "overwrite-file"
 */
export function writeLocalSourceFile({
  rootDir,
  file,
  mode,
  lineRange,
  code,
  createIfMissing = true,
}) {
  const { absRoot, absTarget } = resolveValidatedTarget(rootDir, file);
  if (typeof code !== "string") {
    const err = new Error("code 必须为字符串。");
    err.statusCode = 400;
    throw err;
  }

  const codeNormalizedLines = code.replace(/\r\n|\r/g, "\n").split("\n");
  const exists = fs.existsSync(absTarget);

  let newContent = "";
  let newLineRange = [1, Math.max(1, codeNormalizedLines.length)];
  let lineDelta = 0;

  if (mode === "replace-range") {
    if (!exists) {
      const err = new Error(`目标文件不存在，无法执行行区间替换：${absTarget}`);
      err.statusCode = 404;
      throw err;
    }
    if (
      !Array.isArray(lineRange) ||
      lineRange.length !== 2 ||
      !Number.isInteger(lineRange[0]) ||
      !Number.isInteger(lineRange[1]) ||
      lineRange[0] < 1 ||
      lineRange[1] < lineRange[0]
    ) {
      const err = new Error("replace-range 模式需要合法的 lineRange [start, end]。");
      err.statusCode = 400;
      throw err;
    }

    const oldContent = fs.readFileSync(absTarget, "utf8");
    const { eol, lines } = splitLinesPreserveInfo(oldContent);
    const [start, end] = lineRange;
    if (end > lines.length) {
      const err = new Error(
        `行区间 [${start}, ${end}] 超出文件实际行数（${lines.length}），请刷新后再试。`
      );
      err.statusCode = 400;
      throw err;
    }

    const before = lines.slice(0, start - 1);
    const after = lines.slice(end);
    const merged = [...before, ...codeNormalizedLines, ...after];
    newContent = merged.join(eol);
    newLineRange = [start, start + codeNormalizedLines.length - 1];
    lineDelta = codeNormalizedLines.length - (end - start + 1);
  } else if (mode === "append-function") {
    if (!exists) {
      if (!createIfMissing) {
        const err = new Error(`目标文件不存在：${absTarget}`);
        err.statusCode = 404;
        throw err;
      }
      newContent = codeNormalizedLines.join("\n") + "\n";
      newLineRange = [1, codeNormalizedLines.length];
      lineDelta = 0;
    } else {
      const oldContent = fs.readFileSync(absTarget, "utf8");
      const { eol, lines } = splitLinesPreserveInfo(oldContent);
      // Trim a single trailing empty entry from EOF newline before appending cleanly
      const baseLines =
        lines.length > 0 && lines[lines.length - 1] === "" ? lines.slice(0, -1) : lines;
      const needsBlank = baseLines.length > 0 && baseLines[baseLines.length - 1] !== "";
      const prefix = needsBlank ? [...baseLines, ""] : baseLines;
      const startLine = prefix.length + 1;
      const merged = [...prefix, ...codeNormalizedLines, ""];
      newContent = merged.join(eol);
      newLineRange = [startLine, startLine + codeNormalizedLines.length - 1];
      lineDelta = 0;
    }
  } else if (mode === "overwrite-file") {
    if (!exists && !createIfMissing) {
      const err = new Error(`目标文件不存在：${absTarget}`);
      err.statusCode = 404;
      throw err;
    }
    const eol = exists && fs.readFileSync(absTarget, "utf8").includes("\r\n") ? "\r\n" : "\n";
    newContent = codeNormalizedLines.join(eol);
    newLineRange = [1, Math.max(1, codeNormalizedLines.length)];
    lineDelta = 0;
  } else {
    const err = new Error(`不支持的写入模式：${String(mode)}`);
    err.statusCode = 400;
    throw err;
  }

  const parentDir = path.dirname(absTarget);
  if (!isPathInsideRoot(absRoot, parentDir)) {
    const err = new Error(`安全拒绝：目标父目录超出源码根目录范围`);
    err.statusCode = 403;
    throw err;
  }
  fs.mkdirSync(parentDir, { recursive: true });

  // Atomic write via sibling temp file
  const tmpPath = `${absTarget}.bp-tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, newContent, "utf8");
  fs.renameSync(tmpPath, absTarget);

  const stat = fs.statSync(absTarget);
  const { lines: finalLines } = splitLinesPreserveInfo(newContent);
  return {
    ok: true,
    fullPath: absTarget,
    newContent,
    lineCount: finalLines.length,
    newLineRange,
    lineDelta,
    mtimeMs: stat.mtimeMs,
  };
}

const LUA_STDLIB = new Set([
  "table",
  "string",
  "math",
  "io",
  "os",
  "debug",
  "coroutine",
  "package",
  "utf8",
  "bit",
  "pairs",
  "ipairs",
  "next",
  "tonumber",
  "tostring",
  "print",
  "type",
  "unpack",
  "select",
  "pcall",
  "xpcall",
  "assert",
  "error",
  "rawget",
  "rawset",
  "rawequal",
  "setmetatable",
  "getmetatable",
  "require",
  "dofile",
  "dofile_once",
  "load",
  "loadstring",
  "_G",
  "self",
]);

const GD_BUILTINS = new Set([
  "if",
  "elif",
  "else",
  "for",
  "while",
  "match",
  "return",
  "pass",
  "await",
  "print",
  "push_error",
  "push_warning",
  "str",
  "int",
  "float",
  "bool",
  "len",
  "range",
  "preload",
  "load",
  "super",
  "typeof",
  "is_instance_valid",
  "Vector2",
  "Vector3",
  "Color",
]);

const GD_LIFECYCLE = new Set([
  "_ready",
  "_process",
  "_physics_process",
  "_input",
  "_unhandled_input",
  "_enter_tree",
  "_exit_tree",
  "_init",
]);

function extractLuaExprName(node) {
  if (!node) return null;
  if (node.type === "Identifier" && typeof node.name === "string") {
    return node.name;
  }
  if (node.type === "MemberExpression") {
    const base = extractLuaExprName(node.base);
    const id = extractLuaExprName(node.identifier);
    const indexer = typeof node.indexer === "string" ? node.indexer : ".";
    if (base && id) return `${base}${indexer}${id}`;
    return base ?? id;
  }
  return null;
}

function parseLuaWithFallback(code) {
  const versions = ["5.1", "LuaJIT", "5.3"];
  let lastErr;
  for (const luaVersion of versions) {
    try {
      return luaparse.parse(code, {
        locations: true,
        ranges: true,
        comments: false,
        luaVersion,
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

function collectLuaCallsInNode(node, calls, isRootFn) {
  if (!node || typeof node !== "object" || typeof node.type !== "string") return;
  if (!isRootFn && node.type === "FunctionDeclaration") {
    // Skip nested anonymous/inner function bodies
    return;
  }
  if (node.type === "CallExpression" && node.base) {
    const callee = extractLuaExprName(node.base);
    if (callee) {
      const rootPart = callee.split(/[.:]/)[0];
      if (!LUA_STDLIB.has(callee) && !LUA_STDLIB.has(rootPart)) {
        calls.add(callee);
      }
    }
  }
  for (const [key, val] of Object.entries(node)) {
    if (key === "loc" || key === "range" || key === "type") continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === "object" && typeof item.type === "string") {
          collectLuaCallsInNode(item, calls, false);
        }
      }
    } else if (val && typeof val === "object" && typeof val.type === "string") {
      collectLuaCallsInNode(val, calls, false);
    }
  }
}

function scanLuaFunctions(content) {
  const ast = parseLuaWithFallback(content);
  const functions = [];

  const registerFn = (fnNode, name) => {
    if (!name || !fnNode.loc) return;
    const calls = new Set();
    collectLuaCallsInNode(fnNode, calls, true);
    functions.push({
      name,
      kind: name.startsWith("_") ? "entry" : "function",
      startLine: fnNode.loc.start.line,
      endLine: fnNode.loc.end.line,
      calls: Array.from(calls),
    });
  };

  for (const stmt of ast.body ?? []) {
    if (stmt.type === "FunctionDeclaration") {
      const name = extractLuaExprName(stmt.identifier);
      registerFn(stmt, name);
    } else if (stmt.type === "AssignmentStatement") {
      const vars = stmt.variables ?? [];
      const inits = stmt.init ?? [];
      for (let i = 0; i < Math.min(vars.length, inits.length); i += 1) {
        if (inits[i]?.type === "FunctionDeclaration") {
          const name = extractLuaExprName(vars[i]);
          registerFn(inits[i], name);
        }
      }
    } else if (stmt.type === "LocalStatement") {
      const vars = stmt.variables ?? [];
      const inits = stmt.init ?? [];
      for (let i = 0; i < Math.min(vars.length, inits.length); i += 1) {
        if (inits[i]?.type === "FunctionDeclaration") {
          const name = extractLuaExprName(vars[i]);
          registerFn(inits[i], name);
        }
      }
    }
  }

  return functions;
}

function getIndentWidth(line) {
  let width = 0;
  for (const ch of line) {
    if (ch === " ") width += 1;
    else if (ch === "\t") width += 4;
    else break;
  }
  return width;
}

function scanGdScriptFunctions(content) {
  const { lines } = splitLinesPreserveInfo(content);
  const funcHeaderRe = /^(\s*)(?:static\s+)?func\s+([A-Za-z_]\w*)\s*\(/;
  const callRe = /\b([A-Za-z_]\w*)\s*\(/g;

  const rawHeaders = [];
  for (let i = 0; i < lines.length; i += 1) {
    const match = funcHeaderRe.exec(lines[i]);
    if (match) {
      rawHeaders.push({
        name: match[2],
        startIdx: i,
        indent: getIndentWidth(match[1]),
      });
    }
  }

  const functions = [];
  for (let h = 0; h < rawHeaders.length; h += 1) {
    const hdr = rawHeaders[h];
    let endIdx = hdr.startIdx;
    const limitIdx = h + 1 < rawHeaders.length ? rawHeaders[h + 1].startIdx : lines.length;

    for (let j = hdr.startIdx + 1; j < limitIdx; j += 1) {
      const line = lines[j];
      if (!line.trim() || line.trim().startsWith("#")) {
        continue;
      }
      if (getIndentWidth(line) <= hdr.indent) {
        break;
      }
      endIdx = j;
    }

    const calls = new Set();
    for (let j = hdr.startIdx + 1; j <= endIdx; j += 1) {
      const codeOnly = lines[j].split("#")[0];
      callRe.lastIndex = 0;
      let cm;
      while ((cm = callRe.exec(codeOnly)) !== null) {
        const callee = cm[1];
        if (!callee || GD_BUILTINS.has(callee)) continue;
        // Skip member calls like obj.foo() for bare name? Keep callee if non-builtin.
        const prevChar = cm.index > 0 ? codeOnly[cm.index - 1] : "";
        if (prevChar === ".") continue;
        calls.add(callee);
      }
    }

    functions.push({
      name: hdr.name,
      kind: GD_LIFECYCLE.has(hdr.name) ? "entry" : "function",
      startLine: hdr.startIdx + 1,
      endLine: endIdx + 1,
      calls: Array.from(calls),
    });
  }

  return functions;
}

function detectRescanLanguage(file, explicitLang) {
  const lower = (explicitLang ?? "").toLowerCase();
  if (lower === "lua") return "lua";
  if (lower === "gd" || lower === "gdscript") return "gdscript";
  const ext = path.extname(file).toLowerCase();
  if (ext === ".lua") return "lua";
  if (ext === ".gd") return "gdscript";
  return lower || ext.replace(".", "") || "text";
}

/**
 * Rescan a single local `.lua` or `.gd` file inside `rootDir` to extract
 * up-to-date function ranges and intra-file call lists.
 */
export function rescanLocalSourceFile({ rootDir, file, language }) {
  const { absTarget } = resolveValidatedTarget(rootDir, file);
  if (!fs.existsSync(absTarget)) {
    const err = new Error(`目标文件不存在，无法重扫：${absTarget}`);
    err.statusCode = 404;
    throw err;
  }
  const stat = fs.statSync(absTarget);
  if (!stat.isFile()) {
    const err = new Error(`目标路径不是普通文件：${absTarget}`);
    err.statusCode = 400;
    throw err;
  }

  const content = fs.readFileSync(absTarget, "utf8");
  const { lines } = splitLinesPreserveInfo(content);
  const detectedLang = detectRescanLanguage(file, language);

  let functions = [];
  let warning;
  if (detectedLang === "lua") {
    try {
      functions = scanLuaFunctions(content);
    } catch (err) {
      warning = `Lua 语法解析失败：${err instanceof Error ? err.message : String(err)}`;
    }
  } else if (detectedLang === "gdscript") {
    functions = scanGdScriptFunctions(content);
  } else {
    warning = `暂仅支持 .lua / .gd 单文件调用边重扫（当前语言：${detectedLang}）`;
  }

  return {
    ok: true,
    fullPath: absTarget,
    file,
    language: detectedLang,
    content,
    lineCount: lines.length,
    functions,
    ...(warning ? { warning } : {}),
  };
}
