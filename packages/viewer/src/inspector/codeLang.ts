export const SUPPORTED_LANGS = new Set([
  "lua",
  "gdscript",
  "typescript",
  "javascript",
  "json",
  "python",
]);

export function normalizeLang(lang?: string): string {
  if (!lang) return "lua";
  const lower = lang.toLowerCase();
  if (lower === "ts" || lower === "tsx") return "typescript";
  if (lower === "js" || lower === "jsx") return "javascript";
  if (lower === "gd") return "gdscript";
  if (lower === "py") return "python";
  return SUPPORTED_LANGS.has(lower) ? lower : "text";
}

export function inferLangFromFile(fileName: string, fallback: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".lua")) return "lua";
  if (lower.endsWith(".gd")) return "gdscript";
  if (lower.endsWith(".ts") || lower.endsWith(".tsx")) return "typescript";
  if (lower.endsWith(".js") || lower.endsWith(".jsx")) return "javascript";
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".json")) return "json";
  return fallback;
}
