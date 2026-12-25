export type FsWriteMode = "replace-range" | "append-function" | "overwrite-file";

export interface FsStatusResponse {
  ok: boolean;
  available: boolean;
  cwd?: string;
}

export interface FsReadResponse {
  ok: boolean;
  exists: boolean;
  fullPath: string;
  content: string;
  lineCount: number;
  mtimeMs: number;
  error?: string;
}

export interface FsWriteRequest {
  rootDir: string;
  file: string;
  mode: FsWriteMode;
  lineRange?: [number, number];
  code: string;
  createIfMissing?: boolean;
}

export interface FsWriteResponse {
  ok: boolean;
  fullPath: string;
  newContent: string;
  lineCount: number;
  newLineRange: [number, number];
  lineDelta: number;
  mtimeMs: number;
  error?: string;
}

export interface RescannedFunction {
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
  calls: string[];
}

export interface FsRescanResponse {
  ok: boolean;
  fullPath: string;
  file: string;
  language: string;
  content: string;
  lineCount: number;
  functions: RescannedFunction[];
  warning?: string;
  error?: string;
}

export async function checkLocalFsStatus(): Promise<FsStatusResponse> {
  try {
    const res = await fetch("/api/fs/status", { cache: "no-store" });
    const ct = res.headers.get("content-type") ?? "";
    if (!res.ok || !ct.includes("application/json")) {
      return { ok: false, available: false };
    }
    const data = (await res.json()) as Partial<FsStatusResponse>;
    return {
      ok: Boolean(data.ok),
      available: Boolean(data.available),
      cwd: data.cwd,
    };
  } catch {
    return { ok: false, available: false };
  }
}

export async function readLocalFile(rootDir: string, file: string): Promise<FsReadResponse> {
  const res = await fetch("/api/fs/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rootDir, file }),
  });
  const data = (await res.json()) as FsReadResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? `读取本地文件失败（HTTP ${res.status}）`);
  }
  return data;
}

export async function writeLocalFile(req: FsWriteRequest): Promise<FsWriteResponse> {
  const res = await fetch("/api/fs/write", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  const data = (await res.json()) as FsWriteResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? `写入本地文件失败（HTTP ${res.status}）`);
  }
  return data;
}

export async function rescanLocalFile(
  rootDir: string,
  file: string,
  language?: string
): Promise<FsRescanResponse> {
  const res = await fetch("/api/fs/rescan-file", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rootDir, file, language }),
  });
  const data = (await res.json()) as FsRescanResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? `重扫本地文件失败（HTTP ${res.status}）`);
  }
  return data;
}
