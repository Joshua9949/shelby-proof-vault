// Storage backends with one interface:
//   put(key, body, contentType, metadata) / list(prefix) / head(key)
//   delete(key) / signGet(key, expiresIn, download) / signFolder(folder, expiresIn)
// DemoStore: in-memory, clearly labelled, HMAC-signed demo links with expiry.
// ShelbyStore: real Shelby S3 beta. AWS SDK is imported lazily so demo mode
// and tests run with zero dependencies installed.
//
// Client config + folder-share signing follow shelby-quickstart
// recipes/share-files (MIT, github.com/shelby/shelby-quickstart):
// endpoint https://s3.beta.shelby.xyz, region "default", path-style,
// requestChecksumCalculation/responseChecksumValidation WHEN_REQUIRED,
// presigned GET read-only max 7 days, folder share = presigned
// GET /_auth/folder (Shelby extension, signed via S3RequestPresigner).

import { createHmac, timingSafeEqual } from "node:crypto";
import { attachmentDisposition, DEMO_TOKEN } from "./core.js";

export class DemoStore {
  mode = "demo";
  #files = new Map(); // key -> {body, contentType, metadata, lastModified}
  #secret;
  constructor(secret = DEMO_TOKEN) { this.#secret = secret; }

  async put(key, body, contentType, metadata = {}) {
    this.#files.set(key, { body, contentType, metadata, lastModified: new Date() });
    return this.head(key);
  }
  async head(key) {
    const f = this.#files.get(key);
    if (!f) return null;
    return { key, size: f.body.length, contentType: f.contentType,
             lastModified: f.lastModified.toISOString(), metadata: f.metadata };
  }
  async list(prefix) {
    const out = [];
    for (const key of [...this.#files.keys()].sort()) {
      if (key.startsWith(prefix)) out.push(await this.head(key));
    }
    return out;
  }
  async delete(key) { return this.#files.delete(key); }
  async get(key) { return this.#files.get(key) ?? null; }

  #sign(payload) {
    return createHmac("sha256", this.#secret).update(payload).digest("hex").slice(0, 32);
  }
  async signGet(key, expiresIn, download) {
    const exp = Math.floor(Date.now() / 1000) + expiresIn;
    const sig = this.#sign(`${key}|${exp}|${download ? 1 : 0}`);
    const q = new URLSearchParams({ key, exp: String(exp), sig,
      ...(download ? { download: "1" } : {}) });
    return `/demo/file?${q}`; // relative; server resolves against request host
  }
  async signFolder(folder, expiresIn) {
    const exp = Math.floor(Date.now() / 1000) + expiresIn;
    const sig = this.#sign(`folder|${folder}|${exp}`);
    const q = new URLSearchParams({ folder, exp: String(exp), sig });
    return `/demo/folder?${q}`;
  }
  verifyDemoLink(kind, target, exp, sig) {
    if (!Number.isFinite(Number(exp)) || Number(exp) < Date.now() / 1000) return false;
    const payload = kind === "folder" ? `folder|${target}|${exp}` : null;
    if (!payload) return false;
    const expected = Buffer.from(this.#sign(payload));
    const given = Buffer.from(String(sig ?? ""));
    return expected.length === given.length && timingSafeEqual(expected, given);
  }
  verifyDemoFile(key, exp, download, sig) {
    if (!Number.isFinite(Number(exp)) || Number(exp) < Date.now() / 1000) return false;
    const expected = Buffer.from(this.#sign(`${key}|${exp}|${download ? 1 : 0}`));
    const given = Buffer.from(String(sig ?? ""));
    return expected.length === given.length && timingSafeEqual(expected, given);
  }
}

export class ShelbyStore {
  mode = "shelby";
  #bucket; #env; #s3 = null; #sdk = null;
  constructor(env) {
    // Trim pasted env values — a stray space/newline breaks S3 signing.
    this.#env = Object.fromEntries(Object.entries(env).map(
      ([k, v]) => [k, typeof v === "string" ? v.trim() : v]));
    this.#bucket = this.#env.SHELBY_BUCKET;
  }

  async #client() {
    if (this.#s3) return this.#s3;
    const [clientS3, presigner, formatUrl] = await Promise.all([
      import("@aws-sdk/client-s3"),
      import("@aws-sdk/s3-request-presigner"),
      import("@aws-sdk/util-format-url"),
    ]);
    this.#sdk = { ...clientS3, ...presigner, ...formatUrl };
    this.#s3 = new clientS3.S3Client({
      endpoint: this.#env.SHELBY_S3_ENDPOINT ?? "https://s3.beta.shelby.xyz",
      region: "default",
      credentials: {
        accessKeyId: this.#env.SHELBY_ACCESS_KEY_ID,
        secretAccessKey: this.#env.SHELBY_SECRET_ACCESS_KEY,
      },
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    return this.#s3;
  }

  async put(key, body, contentType, metadata = {}) {
    const s3 = await this.#client();
    await s3.send(new this.#sdk.PutObjectCommand({
      Bucket: this.#bucket, Key: key, Body: body,
      ContentType: contentType, Metadata: metadata,
    }));
    // Shelby listings lag writes by seconds — confirm with HeadObject.
    return this.head(key);
  }
  async head(key) {
    const s3 = await this.#client();
    try {
      const r = await s3.send(new this.#sdk.HeadObjectCommand(
        { Bucket: this.#bucket, Key: key }));
      return { key, size: r.ContentLength ?? 0, contentType: r.ContentType,
               lastModified: r.LastModified?.toISOString(), metadata: r.Metadata ?? {} };
    } catch (e) {
      if (e?.$metadata?.httpStatusCode === 404 || e?.name === "NotFound") return null;
      throw e;
    }
  }
  async list(prefix) {
    const s3 = await this.#client();
    const out = [];
    let token;
    do {
      const r = await s3.send(new this.#sdk.ListObjectsV2Command({
        Bucket: this.#bucket, Prefix: prefix, ContinuationToken: token,
      }));
      for (const o of r.Contents ?? []) {
        out.push({ key: o.Key, size: o.Size ?? 0,
                   lastModified: o.LastModified?.toISOString(), metadata: {} });
      }
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return out;
  }
  async delete(key) {
    const s3 = await this.#client();
    // Shelby JS SDK deletes one key at a time — exactly what we do.
    await s3.send(new this.#sdk.DeleteObjectCommand(
      { Bucket: this.#bucket, Key: key }));
    return true;
  }
  async signGet(key, expiresIn, download) {
    const s3 = await this.#client();
    const filename = key.slice(key.lastIndexOf("/") + 1);
    const command = new this.#sdk.GetObjectCommand({
      Bucket: this.#bucket, Key: key,
      ResponseContentDisposition: download ? attachmentDisposition(filename) : undefined,
    });
    return this.#sdk.getSignedUrl(s3, command, { expiresIn });
  }
  async signFolder(folder, expiresIn) {
    const s3 = await this.#client();
    return getSignedFolderUrl(this.#sdk, s3,
      { Bucket: this.#bucket, Prefix: folder }, { expiresIn });
  }
}

/**
 * Sign a Shelby folder-share link (presigned GET /_auth/folder, a Shelby
 * extension — not an S3 operation). Adapted from shelby-quickstart
 * recipes/share-files/server.ts (MIT). Opening it sets a cookie that can
 * list/read everything under the prefix until expiry.
 */
export async function getSignedFolderUrl(sdk, s3, { Bucket, Prefix }, { expiresIn = 600 } = {}) {
  if (Prefix === "") throw new Error("Prefix must not be empty");
  if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > 604_800) {
    throw new Error("expiresIn must be a whole number of seconds from 1 to 604800");
  }
  const endpoint = await s3.config.endpoint?.();
  if (endpoint?.protocol !== "https:") throw new Error("Folder shares need an HTTPS endpoint");
  const presigner = new sdk.S3RequestPresigner({ ...s3.config });
  const signed = await presigner.presign(
    { method: "GET", protocol: endpoint.protocol, hostname: endpoint.hostname,
      port: endpoint.port,
      path: `${endpoint.path.replace(/\/+$/, "")}/_auth/folder`,
      query: { bucket: Bucket, prefix: Prefix }, headers: {} },
    { expiresIn },
  );
  return sdk.formatUrl(signed);
}

export function shelbyConfigured(env) {
  return Boolean(env.SHELBY_BUCKET && env.SHELBY_ACCESS_KEY_ID &&
                 env.SHELBY_SECRET_ACCESS_KEY);
}

export function makeStore(env) {
  return shelbyConfigured(env)
    ? new ShelbyStore(env)
    : new DemoStore(env.ADMIN_TOKEN || DEMO_TOKEN);
}
