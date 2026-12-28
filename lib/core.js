// Core rules: projects, key namespaces, sanitization, expiry, auth, masking.
// No network, no secrets here — unit-tested directly.

import { timingSafeEqual } from "node:crypto";

export const PROJECTS = [
  { slug: "arc-claim-rescue", name: "Arc Claim Rescue",
    proof: "Unclaimed-funds finder on Arc testnet; RescueReceipt contract deployed + verified, x402 Rescue Scan seller live.",
    links: [{ label: "Repo", url: "https://github.com/Joshua9949/claim-rescue-x402" },
            { label: "Live app", url: "https://arc-studio-fea1f8fd6f3b4fc89ce6b4f2.vercel.app" },
            { label: "x402 seller", url: "https://claim-rescue-x402.vercel.app" }] },
  { slug: "miden", name: "Miden Private Escrow + Multisig",
    proof: "Private escrow note and private 2-of-2 multisig + Guardian live on Miden testnet; upstream web-sdk PR merged.",
    links: [{ label: "Escrow repo", url: "https://github.com/Joshua9949/miden-private-escrow" },
            { label: "Multisig repo", url: "https://github.com/Joshua9949/miden-private-multisig" }] },
  { slug: "ethstorage", name: "EthStorage Proof Wall",
    proof: "On-chain portfolio served from a FlatDirectory on Sepolia via web3 gateway.",
    links: [{ label: "Repo", url: "https://github.com/Joshua9949/ethstorage-onchain-portfolio" },
            { label: "Live gateway", url: "https://0xde8caee00fc66700aa11511ed980d6d50bd8d695.3333.w3link.io/" }] },
  { slug: "axiom-openvm", name: "Axiom / OpenVM Winner Proof",
    proof: "Closest Second Wins winner-proof guest proven locally with OpenVM; same game played on Lighter EVM devnet.",
    links: [{ label: "OpenVM repo", url: "https://github.com/Joshua9949/openvm-closest-second-proof" },
            { label: "Lighter repo", url: "https://github.com/Joshua9949/lighter-closest-second" }] },
  { slug: "litvm", name: "LitVM Closest Second Wins",
    proof: "Game deployed, verified and played (2 rounds) on LiteForge testnet; Builders Program registration submitted.",
    links: [{ label: "Repo", url: "https://github.com/Joshua9949/litvm-closest-second" }] },
  { slug: "base-closest-second", name: "Base Closest Second Wins",
    proof: "Time-guess game live on Base Sepolia with Builder Code attribution.",
    links: [{ label: "Repo", url: "https://github.com/Joshua9949/base-closest-second" },
            { label: "Live app", url: "https://base-closest-second.vercel.app" }] },
  { slug: "base-claim-rescue", name: "Base Claim Rescue x402",
    proof: "Rescue Scan x402 seller live on Base Sepolia; paid test scan settled with Builder Code suffix verified.",
    links: [{ label: "Repo", url: "https://github.com/Joshua9949/base-claim-rescue-x402" },
            { label: "Live seller", url: "https://base-claim-rescue-x402.vercel.app" }] },
  { slug: "seismic", name: "Seismic Closest Second Wins",
    proof: "Encrypted-EVM game built and tested locally (16 tests passed); public testnet deploy awaiting faucet funds.",
    links: [] },
  { slug: "fhenix", name: "Fhenix Sealed Closest Second Wins",
    proof: "Encrypted guesses/target/distances on Arbitrum Sepolia; winner-only reveal, losing guess never public.",
    links: [{ label: "Repo", url: "https://github.com/Joshua9949/fhenix-sealed-closest-second" }] },
  { slug: "fairblock", name: "Fairblock Confidential Agent Payer",
    proof: "Confidential stablecoin payouts proven on Base Sepolia; amounts hidden, keys server-side only.",
    links: [{ label: "Repo", url: "https://github.com/Joshua9949/fairblock-agent-payer" }] },
  { slug: "streakfi", name: "StreakFi",
    proof: "Fitness streak app on Base with Builder Code attribution wired and verified live.",
    links: [{ label: "Live app", url: "https://streak-fi-umber.vercel.app" }] },
  { slug: "optimum", name: "Optimum Stream Measurement",
    proof: "Gateway measurement published: Optimum feed earlier than public feed across thousands of slots (hosted-feed caveat).",
    links: [{ label: "Repo", url: "https://github.com/Joshua9949/optimum-stream-measure" }] },
];

export const PROJECT_SLUGS = new Set(PROJECTS.map((p) => p.slug));
export const CLAIM_PREFIX = "claim-rescue/reports/";
export const MAX_EXPIRES_IN = 604_800; // Shelby presigned links: max 7 days.
export const DEMO_TOKEN = "demo-admin"; // demo mode only, documented + labelled.

export function sanitizeFilename(raw) {
  if (typeof raw !== "string") return null;
  let name = raw.split(/[\\/]/).pop() ?? ""; // basename only, kills traversal
  name = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-")
             .replace(/^\.+/, "").replace(/\.+$/, "").slice(0, 120);
  if (!name || name === "." || name === "..") return null;
  return name;
}

export function slugify(raw) {
  const s = String(raw ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 60);
  return s || "report";
}

/** Build a key for an upload, or return null if wing/project/filename invalid. */
export function uploadKey(wing, project, filename) {
  const safe = sanitizeFilename(filename);
  if (!safe) return null;
  if (wing === "proofs") {
    if (!PROJECT_SLUGS.has(project)) return null;
    return `proofs/${project}/${safe}`;
  }
  if (wing === "claim") return `${CLAIM_PREFIX}${safe}`;
  return null;
}

/** True only for keys inside the two enforced namespaces (single filename). */
export function isAllowedKey(key) {
  if (typeof key !== "string" || !key || key.startsWith("/") ||
      key.includes("..") || key.includes("\\") || key.includes("//")) return false;
  const parts = key.split("/");
  if (parts[0] === "proofs") {
    return parts.length === 3 && PROJECT_SLUGS.has(parts[1]) &&
           sanitizeFilename(parts[2]) === parts[2];
  }
  if (parts[0] === "claim-rescue") {
    return parts.length === 3 && parts[1] === "reports" &&
           sanitizeFilename(parts[2]) === parts[2];
  }
  return false;
}

/** True only for listable/shareable folder prefixes inside the namespaces. */
export function isAllowedPrefix(prefix) {
  if (prefix === "proofs/" || prefix === CLAIM_PREFIX) return true;
  const m = /^proofs\/([a-z0-9-]+)\/$/.exec(prefix ?? "");
  return !!m && PROJECT_SLUGS.has(m[1]);
}

export function clampExpiresIn(raw, fallback = 3600) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(MAX_EXPIRES_IN, Math.max(1, Math.floor(n)));
}

export function maskAddress(value) {
  return String(value ?? "").replace(/0x[0-9a-fA-F]{40}/g,
    (a) => `${a.slice(0, 6)}...${a.slice(-4)}`);
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Decide admin access. Returns {ok} or {ok:false, status, error}.
 * - ADMIN_TOKEN set: bearer must match (timing-safe), any mode.
 * - Unset + demo: documented demo token accepted.
 * - Unset + shelby: refuse — never run a real bucket unauthenticated.
 */
export function checkAdmin({ mode, adminToken, authorization }) {
  const presented = /^Bearer\s+(.+)$/.exec(authorization ?? "")?.[1] ?? "";
  if (adminToken) {
    return safeEqual(presented, adminToken)
      ? { ok: true }
      : { ok: false, status: 401, error: "admin token required" };
  }
  if (mode === "demo") {
    return safeEqual(presented, DEMO_TOKEN)
      ? { ok: true, demo: true }
      : { ok: false, status: 401, error: "demo token required (demo-admin)" };
  }
  return { ok: false, status: 503, error: "ADMIN_TOKEN not configured on server" };
}

export function attachmentDisposition(filename) {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
