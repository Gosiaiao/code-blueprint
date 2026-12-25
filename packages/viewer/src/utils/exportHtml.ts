import type { NormalizedBlueprintDocument } from "@code-blueprint/schema";
import type { LayoutPositionsMap } from "../store/useBlueprintStore";

export interface EmbeddedLayoutState {
  positions?: LayoutPositionsMap;
}

/**
 * Safely serialize JSON for embedding inside `<script type="application/json">`.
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
    return html.replace(re, () => replacement);
  }
  const bodyCloseIdx = html.toLowerCase().lastIndexOf("</body>");
  if (bodyCloseIdx !== -1) {
    return `${html.slice(0, bodyCloseIdx)}${replacement}\n${html.slice(bodyCloseIdx)}`;
  }
  return `${html}\n${replacement}`;
}

export function readEmbeddedJson<T>(scriptId: string): T | null {
  const el = document.getElementById(scriptId);
  if (!el) return null;
  const text = el.textContent?.trim();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFileSlug(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "blueprint";
}

export function exportBlueprintJson(
  doc: NormalizedBlueprintDocument,
  savedPositions: LayoutPositionsMap
): void {
  const copy = JSON.parse(JSON.stringify(doc)) as NormalizedBlueprintDocument;
  // Embed current custom positions back into nodes for portable layout sharing
  for (const [graphId, graph] of Object.entries(copy.graphs)) {
    const graphPos = savedPositions[graphId];
    if (!graphPos) continue;
    for (const node of graph.nodes) {
      if (graphPos[node.id]) {
        node.position = { ...graphPos[node.id] };
      }
    }
  }
  const filename = `${sanitizeFileSlug(doc.meta.id)}.blueprint.json`;
  triggerDownload(filename, JSON.stringify(copy, null, 2), "application/json;charset=utf-8");
}

function isStandaloneShell(html: string): boolean {
  const hasDevMain = /<script[^>]+src="\/src\/main\.tsx"/i.test(html);
  const hasViteClient = /<script[^>]+src="\/@vite\/client"/i.test(html);
  return !hasDevMain && !hasViteClient && /<script[^>]*>[\s\S]*<\/script>/i.test(html);
}

export async function exportStandaloneHtml(
  doc: NormalizedBlueprintDocument,
  layout: EmbeddedLayoutState
): Promise<void> {
  let shellHtml = window.__BP_CLEAN_HTML__ ?? "";
  if (!shellHtml || !isStandaloneShell(shellHtml)) {
    const res = await fetch("/offline-shell.html", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(
        "未找到离线单文件模板 /offline-shell.html，请先执行 `npm run build:singlefile`。"
      );
    }
    shellHtml = await res.text();
  }

  let out = replaceScriptBlock(shellHtml, "blueprint-data", serializeForScriptTag(doc));
  out = replaceScriptBlock(out, "blueprint-layout", serializeForScriptTag(layout));
  const title = `${doc.meta.title} // code-blueprint`;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtmlText(title)}</title>`);

  const filename = `${sanitizeFileSlug(doc.meta.id)}.html`;
  triggerDownload(filename, out, "text/html;charset=utf-8");
}
