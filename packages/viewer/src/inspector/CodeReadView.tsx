import { useEffect, useRef, useState } from "react";
import type { BlueprintFile, BlueprintNodeSource } from "@code-blueprint/schema";
import langGdscript from "@shikijs/langs/gdscript";
import langJavascript from "@shikijs/langs/javascript";
import langJson from "@shikijs/langs/json";
import langLua from "@shikijs/langs/lua";
import langPython from "@shikijs/langs/python";
import langTypescript from "@shikijs/langs/typescript";
import themeDarkPlus from "@shikijs/themes/dark-plus";
import themeLightPlus from "@shikijs/themes/light-plus";
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { useBlueprintStore } from "../store/useBlueprintStore";
import { SUPPORTED_LANGS } from "./codeLang";

let highlighterPromise: Promise<HighlighterCore> | null = null;

function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      themes: [themeDarkPlus, themeLightPlus],
      langs: [langLua, langGdscript, langTypescript, langJavascript, langJson, langPython],
      engine: createJavaScriptRegexEngine(),
    });
  }
  return highlighterPromise;
}

interface HighlightedTokenLine {
  lineNumber: number;
  html: string;
  isHighlighted: boolean;
}

export interface CodeSliceInfo {
  codeText: string;
  startLine: number;
  highlightStart: number;
  highlightEnd: number;
  modeLabel: string;
}

export function computeCodeViewSlice(
  source: BlueprintNodeSource | undefined,
  fileEntry: BlueprintFile | undefined,
  showFullFile: boolean
): CodeSliceInfo {
  const hasFullContent = typeof fileEntry?.content === "string" && fileEntry.content.length > 0;
  const lineRange = source?.lineRange;

  if (hasFullContent && fileEntry?.content) {
    const allLines = fileEntry.content.split(/\r\n|\r|\n/);
    if (showFullFile || !lineRange) {
      return {
        codeText: allLines.join("\n"),
        startLine: 1,
        highlightStart: lineRange?.[0] ?? -1,
        highlightEnd: lineRange?.[1] ?? -1,
        modeLabel: `全文 · ${allLines.length} 行`,
      };
    }
    const pad = 2;
    const s = Math.max(1, lineRange[0] - pad);
    const e = Math.min(allLines.length, lineRange[1] + pad);
    return {
      codeText: allLines.slice(s - 1, e).join("\n"),
      startLine: s,
      highlightStart: lineRange[0],
      highlightEnd: lineRange[1],
      modeLabel: `片段 L${lineRange[0]}–${lineRange[1]}`,
    };
  }

  if (source?.snippet) {
    return {
      codeText: source.snippet,
      startLine: lineRange?.[0] ?? 1,
      highlightStart: lineRange?.[0] ?? -1,
      highlightEnd: lineRange?.[1] ?? -1,
      modeLabel: fileEntry?.truncated ? "大文件 snippet 片段" : "内嵌片段",
    };
  }

  return {
    codeText: "",
    startLine: 1,
    highlightStart: -1,
    highlightEnd: -1,
    modeLabel: "无源码",
  };
}

interface CodeReadViewProps {
  source?: BlueprintNodeSource;
  fileEntry?: BlueprintFile;
  slice: CodeSliceInfo;
  language: string;
  showFullFile: boolean;
}

export function CodeReadView({
  source,
  fileEntry,
  slice,
  language,
  showFullFile,
}: CodeReadViewProps) {
  const theme = useBlueprintStore((s) => s.theme);
  const [lines, setLines] = useState<HighlightedTokenLine[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { codeText, startLine, highlightStart, highlightEnd } = slice;

  useEffect(() => {
    if (!codeText) {
      setLines([]);
      return;
    }

    let cancelled = false;
    const rawLines = codeText.split(/\r\n|\r|\n/);

    getHighlighter()
      .then((hl) => {
        if (cancelled) return;
        const langArg = SUPPORTED_LANGS.has(language) ? language : "text";
        const { tokens } = hl.codeToTokens(codeText, {
          lang: langArg as Parameters<HighlighterCore["codeToTokens"]>[1]["lang"],
          theme: theme === "light" ? "light-plus" : "dark-plus",
        });

        const rendered: HighlightedTokenLine[] = tokens.map((lineTokens, idx) => {
          const ln = startLine + idx;
          const html = lineTokens
            .map((t) => {
              const escaped = t.content
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;");
              const colorStyle = t.color ? `color:${t.color};` : "";
              const fontStyle =
                t.fontStyle && (t.fontStyle & 1) ? "font-style:italic;" : "";
              const weight =
                t.fontStyle && (t.fontStyle & 2) ? "font-weight:700;" : "";
              const st = colorStyle + fontStyle + weight;
              return st ? `<span style="${st}">${escaped}</span>` : escaped;
            })
            .join("");

          return {
            lineNumber: ln,
            html: html || " ",
            isHighlighted: ln >= highlightStart && ln <= highlightEnd,
          };
        });
        setLines(rendered);
      })
      .catch(() => {
        if (cancelled) return;
        setLines(
          rawLines.map((content, idx) => {
            const ln = startLine + idx;
            const escaped = content
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;");
            return {
              lineNumber: ln,
              html: escaped || " ",
              isHighlighted: ln >= highlightStart && ln <= highlightEnd,
            };
          })
        );
      });

    return () => {
      cancelled = true;
    };
  }, [codeText, language, theme, startLine, highlightStart, highlightEnd]);

  useEffect(() => {
    if (!showFullFile || !scrollRef.current) return;
    const row = scrollRef.current.querySelector(".code-row.is-highlight");
    if (row instanceof HTMLElement) {
      row.scrollIntoView({ block: "center" });
    }
  }, [showFullFile, lines.length]);

  return (
    <>
      {fileEntry?.truncated && (
        <div className="code-notice">
          大文件保护：<code className="rt-chip is-file">{source?.file}</code> 超过 60KB 未整文件内嵌，当前仅展示节点关联的真实代码片段。
        </div>
      )}

      <div className="code-scroll" ref={scrollRef}>
        {codeText ? (
          <table className="code-table">
            <tbody>
              {lines.map((line) => (
                <tr
                  key={line.lineNumber}
                  className={`code-row${line.isHighlighted ? " is-highlight" : ""}`}
                >
                  <td className="code-ln">{line.lineNumber}</td>
                  <td
                    className="code-line"
                    dangerouslySetInnerHTML={{ __html: line.html }}
                  />
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div style={{ padding: 14, color: "var(--mute)" }}>暂无可展示的代码内容</div>
        )}
      </div>
    </>
  );
}
