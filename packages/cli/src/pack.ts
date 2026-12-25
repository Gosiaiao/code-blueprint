import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NormalizedBlueprintDocument } from "@code-blueprint/schema";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface EmbeddedLayoutState {
  positions?: Record<string, Record<string, { x: number; y: number }>>;
}

/**
 * Safely serialize JSON for embedding inside a <script type="application/json"> tag.
 * Escapes `<`, `>`, U+2028, and U+2029 so embedded source code like `</script>`
 * can never break out of the script element.
 */
export function serializeForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function replaceScriptBlock(html: string, id: string, jsonPayload: string): string {
  const re = new RegExp(
    `<script\\s+id="${id}"\\s+type="application\\/json"[^>]*>[\\s\\S]*?<\\/script>`,
    "i"
  );
  const replacement = `<script id="${id}" type="application/json">${jsonPayload}</script>`;
  if (re.test(html)) {
    // Use function replacement so `$&`, `$$`, `$1` in source snippets are never interpreted
    return html.replace(re, () => replacement);
  }
  const bodyCloseIdx = html.toLowerCase().lastIndexOf("</body>");
  if (bodyCloseIdx !== -1) {
    return `${html.slice(0, bodyCloseIdx)}${replacement}\n${html.slice(bodyCloseIdx)}`;
  }
  return `${html}\n${replacement}`;
}

export function injectDocumentIntoHtml(
  templateHtml: string,
  doc: NormalizedBlueprintDocument,
  layout?: EmbeddedLayoutState
): string {
  let out = replaceScriptBlock(templateHtml, "blueprint-data", serializeForScriptTag(doc));
  if (layout) {
    out = replaceScriptBlock(out, "blueprint-layout", serializeForScriptTag(layout));
  } else {
    out = replaceScriptBlock(out, "blueprint-layout", "");
  }

  const title = `${doc.meta.title} // code-blueprint`;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtmlText(title)}</title>`);
  return out;
}

export function resolveDefaultTemplatePath(): string {
  const candidates = [
    path.resolve(__dirname, "../../viewer/dist-singlefile/index.html"),
    path.resolve(__dirname, "../../viewer/public/offline-shell.html"),
    path.resolve(process.cwd(), "packages/viewer/dist-singlefile/index.html"),
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  throw new Error(
    "未找到单文件 HTML 模板（packages/viewer/dist-singlefile/index.html）。请先运行 `npm run build:singlefile`。"
  );
}

export function packBlueprintToHtml(
  doc: NormalizedBlueprintDocument,
  options: { outputPath: string; templatePath?: string; layout?: EmbeddedLayoutState }
): { outputPath: string; bytes: number } {
  const templatePath = options.templatePath
    ? path.resolve(options.templatePath)
    : resolveDefaultTemplatePath();
  if (!fs.existsSync(templatePath)) {
    throw new Error(`模板文件不存在：${templatePath}`);
  }
  const templateHtml = fs.readFileSync(templatePath, "utf8");
  const packed = injectDocumentIntoHtml(templateHtml, doc, options.layout);

  const outPath = path.resolve(options.outputPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, packed, "utf8");
  return { outputPath: outPath, bytes: Buffer.byteLength(packed, "utf8") };
}
