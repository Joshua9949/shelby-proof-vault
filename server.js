// Joshua Proof Vault + Claim Rescue Evidence Locker — one app, two wings,
// one Shelby bucket. Built by Joshua.
//
// Plain node:http, no framework. Frontend talks only to this server
// (Shelby CORS is not configurable); share links are plain URLs opened
// by the browser. Uploads are server-side only (no presigned uploads).
// Secrets live in server env only and are never returned by any route.

import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  PROJECTS, CLAIM_PREFIX, uploadKey, isAllowedKey, isAllowedPrefix,
  clampExpiresIn, checkAdmin, maskAddress, slugify, sanitizeFilename,
} from "./lib/core.js";
import { makeStore, shelbyConfigured } from "./lib/store.js";

const HERE = dirname(fileURLToPath(import.meta.url));
// Vercel functions cap request bodies at 4.5 MB; elsewhere allow 25 MB
// (single PutObject; multipart not yet wired).
const MAX_UPLOAD = (process.env.VERCEL ? 4 : 25) * 1024 * 1024;

function loadDotEnv() {
  const path = join(HERE, ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

export function createApp(env = process.env, store = makeStore(env)) {
  const mode = store.mode;
  const indexHtml = readFileSync(join(HERE, "public", "index.html"), "utf8");

  const sendJson = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json",
      "cache-control": "no-store", "referrer-policy": "no-referrer" });
    res.end(JSON.stringify(body));
  };
  const fail = (res, status, error) => sendJson(res, status, { error });
  const authed = (req, res) => {
    const r = checkAdmin({ mode, adminToken: env.ADMIN_TOKEN,
                           authorization: req.headers.authorization });
    if (!r.ok) fail(res, r.status, r.error);
    return r.ok;
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on("data", (c) => { size += c.length;
      if (size > MAX_UPLOAD) { reject(Object.assign(new Error("too large"), { status: 413 })); req.destroy(); }
      else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
  const absolute = (req, url) =>
    url.startsWith("/") ? `http://${req.headers.host ?? "localhost"}${url}` : url;
  const present = (f) => ({ ...f, displayKey: maskAddress(f.key),
    metadata: Object.fromEntries(Object.entries(f.metadata ?? {})
      .map(([k, v]) => [k, maskAddress(v)])) });

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const q = url.searchParams;
    try {
      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store" });
        return res.end(indexHtml);
      }
      if (req.method === "GET" && url.pathname === "/health") {
        return sendJson(res, 200, { ok: true, mode,
          bucketConfigured: shelbyConfigured(env),
          ...(mode === "demo" ? { demo: true,
            note: "DEMO mode: in-memory store, nothing is stored on Shelby yet." } : {}) });
      }
      if (req.method === "GET" && url.pathname === "/api/projects") {
        return sendJson(res, 200, { mode, projects: PROJECTS });
      }

      // Demo-only file/folder serving (signed, expiring). Never in shelby mode.
      if (mode === "demo" && req.method === "GET" && url.pathname === "/demo/file") {
        const key = q.get("key") ?? "";
        if (!isAllowedKey(key) ||
            !store.verifyDemoFile(key, q.get("exp"), q.get("download") === "1", q.get("sig"))) {
          return fail(res, 401, "demo link expired or invalid");
        }
        const f = await store.get(key);
        if (!f) return fail(res, 404, "not found");
        res.writeHead(200, { "content-type": f.contentType || "application/octet-stream",
          "content-security-policy": "sandbox", "x-content-type-options": "nosniff",
          "cache-control": "private, no-store", "referrer-policy": "no-referrer",
          ...(q.get("download") === "1"
            ? { "content-disposition": `attachment; filename="${key.split("/").pop()}"` } : {}) });
        return res.end(f.body);
      }
      if (mode === "demo" && req.method === "GET" && url.pathname === "/demo/folder") {
        const folder = q.get("folder") ?? "";
        if (!isAllowedPrefix(folder) ||
            !store.verifyDemoLink("folder", folder, q.get("exp"), q.get("sig"))) {
          return fail(res, 401, "demo folder link expired or invalid");
        }
        const files = await store.list(folder);
        const items = files.map((f) =>
          `<li>${maskAddress(f.key)} — ${f.size} bytes</li>`).join("");
        res.writeHead(200, { "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-store", "referrer-policy": "no-referrer",
          "content-security-policy": "default-src 'none'", "x-content-type-options": "nosniff" });
        return res.end(`<!doctype html><title>Demo folder share</title>` +
          `<p><strong>DEMO folder share</strong> (in-memory; on Shelby this is a ` +
          `signed folder link). Folder: ${maskAddress(folder)}</p><ul>${items || "<li>empty</li>"}</ul>`);
      }

      if (url.pathname.startsWith("/api/")) {
        if (!authed(req, res)) return;

        if (req.method === "POST" && url.pathname === "/api/upload") {
          const key = uploadKey(q.get("wing"), q.get("project"),
                                req.headers["x-filename"]);
          if (!key) return fail(res, 403, "wing/project/filename not allowed");
          const body = await readBody(req);
          if (!body.length) return fail(res, 400, "empty upload");
          const saved = await store.put(key, body,
            req.headers["content-type"] || "application/octet-stream", {});
          return sendJson(res, 201, { ok: true, mode, file: present(saved) });
        }

        if (req.method === "POST" && url.pathname === "/api/report") {
          const body = await readBody(req);
          let data; try { data = JSON.parse(body.toString("utf8")); }
          catch { return fail(res, 400, "JSON body required"); }
          const title = String(data.title ?? "").trim().slice(0, 120);
          const findings = String(data.findings ?? "").trim().slice(0, 20000);
          const address = String(data.address ?? "").trim().slice(0, 80);
          if (!title || !findings) return fail(res, 400, "title and findings required");
          const now = new Date().toISOString();
        const suffix = `${now.slice(11, 19).replace(/:/g, "")}-${randomBytes(3).toString("hex")}`;
          const filename = sanitizeFilename(`${now.slice(0, 10)}-${slugify(title)}-${suffix}.md`);
          const key = `${CLAIM_PREFIX}${filename}`;
          const md = [
            `# Claim Rescue scan report — ${title}`, "",
            `Date: ${new Date().toISOString()}`,
            ...(address ? [`Address scanned: ${address}`] : []), "",
            "## Findings", "", findings, "",
            "---",
            "Read-only scan. No wallet was connected and nothing was signed.",
            "Claim only through verified official links.",
            "Privacy: anyone with this report's share link can read it until the link expires.",
            "", "Built by Joshua.", "",
          ].join("\n");
          // Shelby beta rejects S3 user metadata (HTTP 400, verified live
          // 2026-12-23), so reports carry no metadata; the masked address
          // lives in the report body and listings mask any address in keys.
          const saved = await store.put(key, Buffer.from(md, "utf8"),
            "text/markdown", {});
          return sendJson(res, 201, { ok: true, mode, file: present(saved) });
        }

        if (req.method === "GET" && url.pathname === "/api/list") {
          const prefix = q.get("prefix") ?? "proofs/";
          if (!isAllowedPrefix(prefix)) return fail(res, 403, "prefix not allowed");
          let files = await store.list(prefix);
          // Surface masked report metadata where the backend list omits it.
          if (prefix === CLAIM_PREFIX && mode === "shelby") {
            files = await Promise.all(files.slice(0, 100).map(async (f) =>
              (await store.head(f.key)) ?? f));
          }
          return sendJson(res, 200, { mode, prefix, files: files.map(present) });
        }

        if (req.method === "GET" && url.pathname === "/api/link") {
          const key = q.get("key") ?? "";
          if (!isAllowedKey(key)) return fail(res, 403, "key not allowed");
          const expiresIn = clampExpiresIn(q.get("expiresIn"));
          const link = await store.signGet(key, expiresIn, q.get("download") === "1");
          return sendJson(res, 200, { mode, url: absolute(req, link), expiresIn,
            note: "Bearer link: anyone with it can read this file until it expires." });
        }

        if (req.method === "GET" && url.pathname === "/api/share") {
          const folder = q.get("folder") ?? "";
          if (!isAllowedPrefix(folder) || folder === "proofs/") {
            return fail(res, 403, "folder not allowed");
          }
          const expiresIn = clampExpiresIn(q.get("expiresIn"));
          const link = await store.signFolder(folder, expiresIn);
          return sendJson(res, 200, { mode, url: absolute(req, link), expiresIn,
            ...(mode === "demo" ? { demo: true,
              note: "DEMO folder listing. On Shelby this is a signed folder-share link." }
              : { note: "Bearer folder link: anyone with it can list/read this folder until it expires." }) });
        }

        if (req.method === "DELETE" && url.pathname === "/api/file") {
          const key = q.get("key") ?? "";
          if (!isAllowedKey(key)) return fail(res, 403, "key not allowed");
          await store.delete(key);
          return sendJson(res, 200, { ok: true, mode, deleted: maskAddress(key) });
        }

        return fail(res, 404, "not found");
      }
      return fail(res, 404, "not found");
    } catch (e) {
      // Surface the upstream (Shelby S3) error name/status — never secrets.
      const upstream = e?.$metadata?.httpStatusCode;
      console.error("api error:", e?.name ?? "Error", upstream ?? "", e?.message ?? "");
      return fail(res, e.status ?? 500,
        e.status === 413 ? `file too large (${MAX_UPLOAD / 1024 / 1024} MB max per upload for now)`
                         : `server error: ${e?.name ?? "Error"}${upstream ? ` (Shelby HTTP ${upstream})` : ""} — ${String(e?.message ?? "").slice(0, 200)}`);
    }
  });
}

// Vercel's Node detection requires the entry module to default-export a
// function or http server; locally we listen on PORT instead.
loadDotEnv();
const app = createApp(process.env);
export default app;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8787);
  app.listen(port, () => {
    const mode = shelbyConfigured(process.env) ? "shelby" : "demo";
    console.log(`Shelby Proof Vault listening on http://localhost:${port} (mode: ${mode})`);
    if (mode === "demo") console.log("DEMO mode: in-memory only. Set Shelby env vars for the real bucket.");
  });
}
