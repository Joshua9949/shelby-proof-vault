# DRAFT — Shelby beta / free-trial workload description

For Joshua's approval. Do NOT submit until he approves the exact text.

---

**Project:** Joshua Proof Vault + Claim Rescue Evidence Locker
**Builder:** Joshua (GitHub: Joshua9949), Lagos, Nigeria
**Stage:** Working app built locally against the share-files recipe;
ready to run on the beta endpoint as soon as credentials are issued.

**What we're building**
One file store with two wings, running on Shelby's S3-compatible beta API:

1. **Proof Vault** — ongoing storage and sharing of build proofs
   (screenshots, deployment receipts, exports) for a growing portfolio of
   shipped developer projects across Arc, Miden, EthStorage, Axiom/OpenVM,
   LitVM, Base and Seismic. Every new project adds a folder; share links
   (file + folder, expiring, read-only) are how proofs get sent to
   reviewers, grant programs and collaborators.
2. **Claim Rescue Evidence Locker** — storage and expiring-link sharing of
   read-only unclaimed-funds scan reports from our Claim Rescue tool.
   Reports are evidence artifacts: created in-app or uploaded, shared with
   the person who requested the scan, never tied to wallet signing.

**Why Shelby**
We need hot, S3-compatible object storage with shareable read-only links
and folder shares, without running our own storage or handing out
credentials. The beta S3 endpoint lets us use the standard AWS SDK v3
while Shelby handles availability and verifiability underneath. We
specifically want to exercise: presigned GET links with short expiries,
folder shares, listing behaviour after writes, and steady small-file
read/write traffic from a real, kept-live app — the same bucket and
credentials, growing over time, not a one-off test upload.

**Expected usage**
Small files (KBs to a few MB), tens to hundreds of objects to start,
growing with each shipped project and scan report. Reads mostly via
expiring share links opened in browsers (including mobile). One bucket,
one access key, server-side uploads only.

**What we'll report back**
Real bugs and friction found while building/running (filed in
shelby/feedback), and — once we've hit a genuine gap ourselves — a
contribution to shelby-skills/quickstart from that experience.

Built by Joshua.
