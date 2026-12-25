import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import {
  readLocalSourceFile,
  rescanLocalSourceFile,
  writeLocalSourceFile,
} from "./src/server/fsBridgeCore.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function copyOfflineShellPlugin(): Plugin {
  return {
    name: "copy-offline-shell",
    closeBundle() {
      const src = path.resolve(__dirname, "dist-singlefile/index.html");
      const destDir = path.resolve(__dirname, "public");
      const dest = path.resolve(destDir, "offline-shell.html");
      if (fs.existsSync(src)) {
        fs.mkdirSync(destDir, { recursive: true });
        fs.copyFileSync(src, dest);
      }
    },
  };
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function readJsonBody(req: IncomingMessage, maxBytes = 4 * 1024 * 1024): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = Object.assign(new Error("请求体超过 4MB 限制"), { statusCode: 413 });
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        const parsed = raw ? (JSON.parse(raw) as unknown) : {};
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(Object.assign(new Error("JSON 请求体必须是对象"), { statusCode: 400 }));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(Object.assign(new Error("JSON 解析失败"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function localFsBridgePlugin(): Plugin {
  return {
    name: "local-fs-bridge",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/fs", async (req, res, next) => {
        const urlPath = (req.url ?? "/").split("?")[0];

        if (req.method === "GET" && urlPath === "/status") {
          sendJson(res, 200, { ok: true, available: true, cwd: process.cwd() });
          return;
        }

        if (req.method === "POST" && urlPath === "/read") {
          try {
            const body = await readJsonBody(req);
            const result = readLocalSourceFile(
              String(body.rootDir ?? ""),
              String(body.file ?? "")
            );
            sendJson(res, 200, result);
          } catch (err) {
            const e = err as Error & { statusCode?: number };
            sendJson(res, e.statusCode ?? 500, { ok: false, error: e.message });
          }
          return;
        }

        if (req.method === "POST" && urlPath === "/write") {
          try {
            const body = await readJsonBody(req);
            const result = writeLocalSourceFile({
              rootDir: String(body.rootDir ?? ""),
              file: String(body.file ?? ""),
              mode: String(body.mode ?? "replace-range"),
              lineRange: body.lineRange as [number, number] | undefined,
              code: typeof body.code === "string" ? body.code : "",
              createIfMissing: body.createIfMissing !== false,
            });
            sendJson(res, 200, result);
          } catch (err) {
            const e = err as Error & { statusCode?: number };
            sendJson(res, e.statusCode ?? 500, { ok: false, error: e.message });
          }
          return;
        }

        if (req.method === "POST" && urlPath === "/rescan-file") {
          try {
            const body = await readJsonBody(req);
            const result = rescanLocalSourceFile({
              rootDir: String(body.rootDir ?? ""),
              file: String(body.file ?? ""),
              language: typeof body.language === "string" ? body.language : undefined,
            });
            sendJson(res, 200, result);
          } catch (err) {
            const e = err as Error & { statusCode?: number };
            sendJson(res, e.statusCode ?? 500, { ok: false, error: e.message });
          }
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isSingleFile = mode === "singlefile";

  return {
    plugins: isSingleFile
      ? [react(), viteSingleFile(), copyOfflineShellPlugin()]
      : [react(), localFsBridgePlugin()],
    server: {
      port: 5173,
      fs: {
        allow: ["../.."],
      },
    },
    build: isSingleFile
      ? {
          target: "es2022",
          outDir: "dist-singlefile",
          emptyOutDir: true,
          cssCodeSplit: false,
          assetsInlineLimit: 100_000_000,
        }
      : {
          target: "es2022",
          outDir: "dist",
          emptyOutDir: true,
        },
  };
});
