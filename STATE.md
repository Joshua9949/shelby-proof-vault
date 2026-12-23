# STATE — Shelby Proof Vault + Claim Rescue Evidence Locker

Updated 2026-12-23. $0 spent. Joshua signed up for the Shelby free trial
(10 GiB storage, 10 GiB transfer/30 days, no card), bucket
my-first-shelby-bucket created, access key created by him (secret never
shared). Repo published 2026-12-23: https://github.com/Joshua9949/shelby-proof-vault
(public, 13 files). Render demanded a card even for the free tier —
stopped, nothing charged; Joshua switched the deploy to Vercel (no card)
2026-12-23. Server adapted: listens when VERCEL env present
(zero-config Node server detection), upload cap 4 MB on Vercel.
No credentials anywhere in this folder.

## Built (~/workspace/shelby-proof-vault/)
- `server.js` — node:http app, two wings, admin-token auth, namespace
  enforcement, demo file/folder serving, `/health` (mode only, no secrets).
- `lib/core.js` — 8 real projects w/ links from MEMORY.md, sanitization,
  key/prefix rules, expiry clamp (1..604800), timing-safe auth, masking.
- `lib/store.js` — DemoStore (in-memory, HMAC expiring links) +
  ShelbyStore (lazy AWS SDK v3; endpoint s3.beta.shelby.xyz, region
  default, path-style, checksum WHEN_REQUIRED; HeadObject confirm after
  upload; one-key deletes; folder-share helper adapted from
  shelby-quickstart share-files, MIT).
- `public/index.html` — polished two-tab UI, demo banner, project cards,
  upload/share/download/delete, 1h/24h/7d expiry, report form,
  "Built by Joshua."
- `test/app.test.js` — 10 tests. `README.md`, `APPLICATION.md` (draft,
  unsubmitted), `.env.example` (blanks), `.gitignore` (.env covered).

## Verified 2026-12-23
- `npm install` OK (28 packages, workspace-local node_modules).
- `npm test`: 10/10 pass (sanitization, namespaces, expiry clamp, auth,
  masking, health, unauth 401, demo upload→list→link→download→delete,
  tampered link 401, bad-namespace 403s, report create + masked listing
  + demo folder share).
- Live boot on :8787 + curl: /health demo, upload 201, list, signed link,
  download via link with no auth returned exact bytes, homepage served.
  Server stopped after.
- Shelby signing path validated OFFLINE with throwaway dummy values
  (no network, nothing saved): presigned GET URL targets
  https://s3.beta.shelby.xyz/<bucket>/<key> with region-default credential
  scope; folder-share URL targets /_auth/folder with bucket+prefix.
  Real-bucket behaviour (upload/list/head/share cookie) is NOT yet proven
  — needs Joshua's credentials.

## Gaps / honest limits
- 25 MB single-PutObject cap; multipart (≥10 MiB parts) not wired yet.
- Claim-wing listing in shelby mode does a HeadObject per report (≤100)
  to surface masked metadata — fine at current scale.
- Demo folder share is a labelled listing page, not Shelby's cookie flow.

## Remaining — in order
1. Deploy on Vercel Hobby from the GitHub repo (approved 2026-12-23).
2. Joshua pastes SHELBY_BUCKET / SHELBY_ACCESS_KEY_ID /
   SHELBY_SECRET_ACCESS_KEY / ADMIN_TOKEN into Vercel env himself —
   secret never in chat/frontend/memory/repo.
3. Upload real proofs, phone download + share-link test, confirm files
   served from Shelby.
4. Keep same bucket/credentials; add new projects; only then consider a
   shelby-skills issue from a real gap hit.
