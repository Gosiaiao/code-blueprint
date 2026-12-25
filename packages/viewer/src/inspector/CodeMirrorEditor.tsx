import { useEffect, useRef } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import {
  HighlightStyle,
  StreamLanguage,
  bracketMatching,
  syntaxHighlighting,
  type StreamParser,
} from "@codemirror/language";
import { search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";

interface CodeMirrorEditorProps {
  value: string;
  language: string;
  startLineNumber?: number;
  onChange: (next: string) => void;
  onSave?: () => void;
}

const LUA_CONTROL_KEYWORDS = new Set([
  "if",
  "then",
  "else",
  "elseif",
  "for",
  "in",
  "while",
  "do",
  "repeat",
  "until",
  "return",
  "break",
  "end",
  "goto",
]);

const LUA_DECL_KEYWORDS = new Set([
  "function",
  "local",
  "and",
  "or",
  "not",
  "true",
  "false",
  "nil",
]);

interface LuaStreamState {
  blockType: "comment" | "string" | null;
  blockLevel: number;
  expectFnName: boolean;
}

function readLuaBracketLevel(stream: { eat: (ch: string) => unknown }): number | null {
  let level = 0;
  while (stream.eat("=")) level += 1;
  return stream.eat("[") ? level : null;
}

function consumeLuaBracketBlock(
  stream: { next: () => string | void },
  state: LuaStreamState
): "comment" | "string" {
  const kind = state.blockType ?? "string";
  const level = state.blockLevel;
  let closingLevel: number | null = null;
  let ch: string | void;
  while ((ch = stream.next()) != null) {
    if (closingLevel === null) {
      if (ch === "]") closingLevel = 0;
    } else if (ch === "=") {
      closingLevel += 1;
    } else if (ch === "]" && closingLevel === level) {
      state.blockType = null;
      state.blockLevel = 0;
      break;
    } else {
      closingLevel = ch === "]" ? 0 : null;
    }
  }
  return kind;
}

const luaParser: StreamParser<LuaStreamState> = {
  startState: () => ({ blockType: null, blockLevel: 0, expectFnName: false }),
  token(stream, state) {
    if (state.blockType) {
      return consumeLuaBracketBlock(stream, state);
    }
    if (stream.eatSpace()) return null;

    if (stream.match("--")) {
      if (stream.eat("[")) {
        const level = readLuaBracketLevel(stream);
        if (level !== null) {
          state.blockType = "comment";
          state.blockLevel = level;
          return consumeLuaBracketBlock(stream, state);
        }
      }
      stream.skipToEnd();
      return "comment";
    }

    const ch = stream.peek();
    if (ch === '"' || ch === "'") {
      const quote = stream.next()!;
      let escaped = false;
      while (!stream.eol()) {
        const c = stream.next()!;
        if (c === quote && !escaped) break;
        escaped = !escaped && c === "\\";
      }
      state.expectFnName = false;
      return "string";
    }

    if (ch === "[") {
      stream.next();
      const level = readLuaBracketLevel(stream);
      if (level !== null) {
        state.blockType = "string";
        state.blockLevel = level;
        state.expectFnName = false;
        return consumeLuaBracketBlock(stream, state);
      }
      return "punctuation";
    }

    if (
      stream.match(/^0[xX][0-9a-fA-F]+(?:\.[0-9a-fA-F]+)?(?:[pP][+-]?\d+)?/) ||
      stream.match(/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/)
    ) {
      state.expectFnName = false;
      return "number";
    }

    if (stream.match(/^[A-Za-z_]\w*/)) {
      const word = stream.current();
      if (LUA_CONTROL_KEYWORDS.has(word)) {
        state.expectFnName = false;
        return "controlKeyword";
      }
      if (LUA_DECL_KEYWORDS.has(word)) {
        state.expectFnName = word === "function";
        return "keyword";
      }
      if (state.expectFnName) {
        const peek = stream.peek();
        if (peek !== "." && peek !== ":") {
          state.expectFnName = false;
        }
        return "fnName";
      }
      if (stream.match(/^\s*(?=\()/)) {
        return "fnName";
      }
      return "varName";
    }

    if (stream.match(/^\.\.\.?|^[+\-*/%^#=~<>:.,()[\]{}]/)) {
      if (state.expectFnName && stream.current() !== "." && stream.current() !== ":") {
        state.expectFnName = false;
      }
      return "punctuation";
    }

    stream.next();
    return null;
  },
  tokenTable: {
    controlKeyword: tags.controlKeyword,
    keyword: tags.keyword,
    comment: tags.comment,
    string: tags.string,
    number: tags.number,
    fnName: tags.function(tags.variableName),
    varName: tags.variableName,
    punctuation: tags.punctuation,
  },
};

const GD_CONTROL_KEYWORDS = new Set([
  "if",
  "elif",
  "else",
  "for",
  "in",
  "while",
  "match",
  "break",
  "continue",
  "pass",
  "return",
  "await",
  "yield",
]);

const GD_DECL_KEYWORDS = new Set([
  "func",
  "var",
  "const",
  "class",
  "class_name",
  "extends",
  "signal",
  "enum",
  "static",
  "export",
  "onready",
  "and",
  "or",
  "not",
  "is",
  "as",
  "self",
  "super",
  "true",
  "false",
  "null",
  "PI",
  "TAU",
  "INF",
  "NAN",
]);

const gdscriptParser: StreamParser<null> = {
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match("#")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match(/^@[\w]+/)) {
      return "meta";
    }
    if (stream.match(/^"""[\s\S]*?"""/) || stream.match(/^'''[\s\S]*?'''/)) {
      return "string";
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"/) || stream.match(/^'(?:[^'\\]|\\.)*'/)) {
      return "string";
    }
    if (stream.match(/^\$[A-Za-z0-9_/]+/)) {
      return "typeName";
    }
    if (stream.match(/^0[xX][0-9a-fA-F_]+/) || stream.match(/^\d+(?:\.\d+)?/)) {
      return "number";
    }
    if (stream.match(/^[A-Za-z_]\w*/)) {
      const word = stream.current();
      if (GD_CONTROL_KEYWORDS.has(word)) return "controlKeyword";
      if (GD_DECL_KEYWORDS.has(word)) return "keyword";
      if (stream.match(/^\s*(?=\()/)) return "fnName";
      if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) return "typeName";
      return "varName";
    }
    if (stream.match(/^[+\-*/%=<>!&|^~:.,()[\]{}]/)) {
      return "punctuation";
    }
    stream.next();
    return null;
  },
  tokenTable: {
    controlKeyword: tags.controlKeyword,
    keyword: tags.keyword,
    meta: tags.meta,
    comment: tags.comment,
    string: tags.string,
    number: tags.number,
    fnName: tags.function(tags.variableName),
    typeName: tags.typeName,
    varName: tags.variableName,
    punctuation: tags.punctuation,
  },
};

const gdscriptLanguage = StreamLanguage.define(gdscriptParser);
const luaLanguage = StreamLanguage.define(luaParser);

function getLanguageExtension(lang: string): Extension {
  const lower = (lang || "lua").toLowerCase();
  if (lower === "lua") return luaLanguage;
  if (lower === "gd" || lower === "gdscript") return gdscriptLanguage;
  if (lower === "typescript" || lower === "ts" || lower === "tsx") {
    return javascript({ typescript: true, jsx: true });
  }
  if (lower === "javascript" || lower === "js" || lower === "jsx") {
    return javascript({ jsx: true });
  }
  if (lower === "python" || lower === "py") return python();
  if (lower === "json") return json();
  return [];
}

const vscodeHighlightStyle = HighlightStyle.define([
  { tag: [tags.controlKeyword, tags.moduleKeyword, tags.meta], color: "var(--vscode-control)" },
  {
    tag: [
      tags.keyword,
      tags.definitionKeyword,
      tags.operatorKeyword,
      tags.modifier,
      tags.bool,
      tags.null,
      tags.atom,
      tags.self,
    ],
    color: "var(--vscode-keyword)",
  },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.function(tags.definition(tags.variableName)),
      tags.definition(tags.function(tags.variableName)),
    ],
    color: "var(--vscode-function)",
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: "var(--vscode-string)" },
  { tag: [tags.number, tags.integer, tags.float], color: "var(--vscode-number)" },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
    color: "var(--vscode-comment)",
    fontStyle: "italic",
  },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--vscode-type)" },
  {
    tag: [tags.variableName, tags.propertyName, tags.attributeName],
    color: "var(--vscode-variable)",
  },
  {
    tag: [tags.punctuation, tags.bracket, tags.operator, tags.separator],
    color: "var(--vscode-punctuation)",
  },
]);

const rhineEditorTheme = EditorView.theme({
  "&": {
    color: "var(--shiki-foreground)",
    backgroundColor: "var(--shiki-background)",
    height: "100%",
    fontSize: "12.5px",
    fontFamily: "var(--mono)",
  },
  ".cm-scroller": {
    overflow: "auto",
    lineHeight: "1.58",
    fontFamily: "var(--mono)",
  },
  ".cm-content": {
    caretColor: "var(--orange)",
    padding: "8px 0",
  },
  ".cm-line": {
    padding: "0 12px 0 8px",
  },
  ".cm-gutters": {
    backgroundColor: "var(--shiki-background)",
    color: "var(--mute)",
    borderRight: "1px solid var(--line)",
    minWidth: "44px",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 8px 0 6px",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--orange-tint)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "color-mix(in srgb, var(--orange) 12%, var(--shiki-background))",
    color: "var(--orange)",
    fontWeight: "700",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--orange)",
    borderLeftWidth: "2px",
  },
  ".cm-selectionBackground, ::selection": {
    backgroundColor: "color-mix(in srgb, var(--orange) 28%, transparent) !important",
  },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "color-mix(in srgb, var(--lime) 24%, transparent)",
    outline: "1px solid var(--lime)",
  },
  ".cm-panels": {
    backgroundColor: "var(--card)",
    color: "var(--ink)",
    borderTop: "1px solid var(--faint)",
    borderBottom: "1px solid var(--faint)",
  },
  ".cm-search": {
    padding: "6px 8px",
    fontSize: "11.5px",
    fontFamily: "var(--mono)",
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
    alignItems: "center",
  },
  ".cm-textfield": {
    backgroundColor: "var(--input-bg)",
    color: "var(--ink)",
    border: "1px solid var(--faint)",
    borderRadius: "0",
    padding: "2px 6px",
  },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--recess)",
    color: "var(--ink)",
    border: "1px solid var(--faint)",
    borderRadius: "0",
    padding: "2px 8px",
    cursor: "pointer",
  },
});

function makeLineNumbersExtension(startLineNumber: number): Extension {
  const offset = Math.max(1, startLineNumber) - 1;
  return lineNumbers({
    formatNumber: (n) => String(n + offset),
  });
}

export function CodeMirrorEditor({
  value,
  language,
  startLineNumber = 1,
  onChange,
  onSave,
}: CodeMirrorEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const langCompRef = useRef(new Compartment());
  const lineCompRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineCompRef.current.of(makeLineNumbersExtension(startLineNumber)),
        langCompRef.current.of(getLanguageExtension(language)),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        search({ top: true }),
        syntaxHighlighting(vscodeHighlightStyle),
        rhineEditorTheme,
        keymap.of([
          {
            key: "Mod-s",
            preventDefault: true,
            run: () => {
              onSaveRef.current?.();
              return true;
            },
          },
          indentWithTab,
          ...searchKeymap,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorState.tabSize.of(2),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Intentionally initialize once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value changes (node switch / reload from disk) without clobbering user typing
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const curr = view.state.doc.toString();
    if (value !== curr) {
      view.dispatch({
        changes: { from: 0, to: curr.length, insert: value },
      });
    }
  }, [value]);

  // Reconfigure language & line number offset dynamically
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: langCompRef.current.reconfigure(getLanguageExtension(language)),
    });
  }, [language]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: lineCompRef.current.reconfigure(makeLineNumbersExtension(startLineNumber)),
    });
  }, [startLineNumber]);

  return (
    <div
      ref={hostRef}
      className="cm-editor-host"
      onKeyDown={(e) => {
        // Keep editor shortcuts isolated from canvas hotkeys (X-RAY / Delete / Undo)
        e.stopPropagation();
      }}
    />
  );
}
