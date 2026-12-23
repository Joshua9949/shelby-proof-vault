import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeFilename, uploadKey, isAllowedKey, isAllowedPrefix,
  clampExpiresIn, checkAdmin, maskAddress, DEMO_TOKEN,
} from "../lib/core.js";
import { createApp } from "../server.js";

test("filename sanitization kills traversal and junk", () => {
  assert.equal(sanitizeFilename("../../etc/passwd"), "passwd");
  assert.equal(sanitizeFilename("my proof (final).PNG"), "my-proof-final-.PNG");
  assert.equal(sanitizeFilename(".."), null);
  assert.equal(sanitizeFilename(""), null);
  assert.equal(sanitizeFilename(null), null);
});

test("key namespaces enforced", () => {
  assert.equal(uploadKey("proofs", "miden", "escrow.png"), "proofs/miden/escrow.png");
  assert.equal(uploadKey("proofs", "not-a-project", "x.png"), null);
  assert.equal(uploadKey("claim", null, "report.md"), "claim-rescue/reports/report.md");
  assert.equal(uploadKey("other", null, "x"), null);
  assert.ok(isAllowedKey("proofs/base-closest-second/shot.png"));
  assert.ok(isAllowedKey("claim-rescue/reports/2026-12-23-scan.md"));
  assert.ok(!isAllowedKey("proofs/miden/nested/file.png"));
  assert.ok(!isAllowedKey("../proofs/miden/x.png"));
  assert.ok(!isAllowedKey("/proofs/miden/x.png"));
  assert.ok(!isAllowedKey("secrets/key.pem"));
  assert.ok(!isAllowedKey("claim-rescue/other/x.md"));
  assert.ok(isAllowedPrefix("proofs/"));
  assert.ok(isAllowedPrefix("proofs/litvm/"));
  assert.ok(isAllowedPrefix("claim-rescue/reports/"));
  assert.ok(!isAllowedPrefix("proofs/unknown/"));
  assert.ok(!isAllowedPrefix(""));
  assert.ok(!isAllowedPrefix("../"));
});

test("expiry clamped to Shelby 1..604800", () => {
  assert.equal(clampExpiresIn(99999999), 604800);
  assert.equal(clampExpiresIn(0), 3600);
  assert.equal(clampExpiresIn("abc"), 3600);
  assert.equal(clampExpiresIn(86400), 86400);
  assert.equal(clampExpiresIn(0.5), 1);
});

test("admin auth rules", () => {
  assert.ok(checkAdmin({ mode: "demo", authorization: `Bearer ${DEMO_TOKEN}` }).ok);
  assert.ok(!checkAdmin({ mode: "demo", authorization: "Bearer wrong" }).ok);
  assert.ok(checkAdmin({ mode: "shelby", adminToken: "s3cret", authorization: "Bearer s3cret" }).ok);
  assert.ok(!checkAdmin({ mode: "shelby", adminToken: "s3cret", authorization: `Bearer ${DEMO_TOKEN}` }).ok);
  const refused = checkAdmin({ mode: "shelby", authorization: "Bearer anything" });
  assert.ok(!refused.ok && refused.status === 503);
});

test("address masking", () => {
  assert.equal(maskAddress("claim-rescue/reports/0x1234567890abcdef1234567890abcdef12345678.md"),
    "claim-rescue/reports/0x1234...5678.md");
});

// ---- demo end-to-end over HTTP (no network beyond loopback) ----
let server, base;
const auth = { authorization: `Bearer ${DEMO_TOKEN}` };
before(async () => {
  server = createApp({}); // no Shelby env -> demo mode
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test("health reports demo, no secrets", async () => {
  const r = await fetch(`${base}/health`);
  const d = await r.json();
  assert.equal(d.ok, true); assert.equal(d.mode, "demo");
  assert.equal(d.bucketConfigured, false);
  assert.ok(!JSON.stringify(d).match(/secret|SHLB/i));
});

test("unauthenticated API rejected", async () => {
  const r = await fetch(`${base}/api/list?prefix=proofs/`);
  assert.equal(r.status, 401);
});

test("demo upload -> list -> link -> download -> delete", async () => {
  const up = await fetch(`${base}/api/upload?wing=proofs&project=miden`, {
    method: "POST", headers: { ...auth, "x-filename": "escrow proof.txt",
      "content-type": "text/plain" }, body: "proof-bytes" });
  assert.equal(up.status, 201);
  const upData = await up.json();
  assert.equal(upData.file.key, "proofs/miden/escrow-proof.txt");

  const list = await (await fetch(`${base}/api/list?prefix=proofs/miden/`,
    { headers: auth })).json();
  assert.equal(list.files.length, 1);
  assert.equal(list.files[0].size, 11);

  const link = await (await fetch(
    `${base}/api/link?key=${encodeURIComponent(upData.file.key)}&expiresIn=99999999`,
    { headers: auth })).json();
  assert.equal(link.expiresIn, 604800);
  const dl = await fetch(link.url); // no auth header: bearer link
  assert.equal(dl.status, 200);
  assert.equal(await dl.text(), "proof-bytes");

  const tampered = await fetch(link.url.replace(/sig=[0-9a-f]+/, "sig=deadbeef"));
  assert.equal(tampered.status, 401);

  const del = await fetch(`${base}/api/file?key=${encodeURIComponent(upData.file.key)}`,
    { method: "DELETE", headers: auth });
  assert.equal(del.status, 200);
  const after2 = await (await fetch(`${base}/api/list?prefix=proofs/miden/`,
    { headers: auth })).json();
  assert.equal(after2.files.length, 0);
});

test("bad namespaces rejected over HTTP", async () => {
  for (const path of [
    "/api/list?prefix=secrets/",
    "/api/link?key=secrets/key.pem",
    "/api/share?folder=proofs/",
    "/api/share?folder=claim-rescue/other/",
  ]) {
    const r = await fetch(base + path, { headers: auth });
    assert.equal(r.status, 403, path);
  }
  const up = await fetch(`${base}/api/upload?wing=proofs&project=nope`, {
    method: "POST", headers: { ...auth, "x-filename": "x.txt" }, body: "x" });
  assert.equal(up.status, 403);
});

test("claim report create + masked listing + folder share", async () => {
  const addr = "0x1234567890abcdef1234567890abcdef12345678";
  const r = await fetch(`${base}/api/report`, { method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ title: "Weekly scan", address: addr,
      findings: "2 finds, claim via official links only." }) });
  assert.equal(r.status, 201);
  const d = await r.json();
  assert.match(d.file.key, /^claim-rescue\/reports\/\d{4}-\d{2}-\d{2}-weekly-scan\.md$/);
  assert.deepEqual(d.file.metadata, {}); // Shelby rejects user metadata

  const list = await (await fetch(`${base}/api/list?prefix=claim-rescue/reports/`,
    { headers: auth })).json();
  assert.ok(!JSON.stringify(list).includes(addr), "full address must not leak in listing");

  const share = await (await fetch(
    `${base}/api/share?folder=${encodeURIComponent("claim-rescue/reports/")}`,
    { headers: auth })).json();
  assert.equal(share.demo, true);
  const page = await fetch(share.url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /DEMO folder share/);
});
