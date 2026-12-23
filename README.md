# Joshua Proof Vault + Claim Rescue Evidence Locker

One app, two wings, one Shelby bucket:

1. **Proof Vault** — a live file store for Joshua's shipped-project proofs
   (Arc Claim Rescue, Miden, EthStorage, Axiom/OpenVM, LitVM, Base ×2,
   Seismic). Upload screenshots/receipts/exports per project, download them
   anywhere, share expiring folder links. The same bucket grows with every
   new build.
2. **Claim Rescue Evidence Locker** — scan-report storage: upload report
   files or create a Markdown report in-app, then share it with an expiring
   read-only link. Read-only evidence only — no wallet connect, no signing,
   ever. Addresses are masked in listings.

Built on Shelby's private-beta S3-compatible API
(`https://s3.beta.shelby.xyz`), following the `share-files` recipe in
[shelby-quickstart](https://github.com/shelby/shelby-quickstart) (MIT) —
client configuration and the folder-share signing helper are adapted from it.
The old Shelby testnet/SDK/CLI are dead/deprecated and are not used.

Built by Joshua.

## Run it

```bash
npm install
npm start          # http://localhost:8787
npm test           # node:test, loopback only
```

With no Shelby env vars set, the app runs in **DEMO mode**: in-memory store,
clearly banner-labelled in the UI and in `GET /health`, demo admin token
`demo-admin`. The full upload → list → share → download → delete flow works
so it can be tested before signup. Nothing is stored on Shelby in demo mode.

## Go live on Shelby (Joshua's steps)

1. Sign up for the free trial at https://docs.shelby.xyz and open
   https://console.shelby.xyz — the console creates a default project with
   a bucket; create an access key for that bucket (ID starts with `SHLB`).
2. Set these **server-side only** (host env settings, or a local `.env`
   copied from `.env.example` — `.env` is gitignored). Joshua enters them
   himself; never send the secret in chat, never put it in frontend code:
   - `SHELBY_BUCKET`
   - `SHELBY_ACCESS_KEY_ID`
   - `SHELBY_SECRET_ACCESS_KEY`
   - `ADMIN_TOKEN` (long random value; required in Shelby mode — the API
     refuses to run unauthenticated against a real bucket)
   - `PORT` (optional, default 8787)
3. Restart. `GET /health` should return `{"ok":true,"mode":"shelby",
   "bucketConfigured":true}`.
4. Upload real proof files, open a share link on your phone, confirm the
   file downloads from Shelby. Keep the same bucket and credentials.

Trial limits/pricing are not published — read what the console actually
gives at signup; don't guess.

## Architecture

- `server.js` — plain `node:http`, no framework, no build step. Serves the
  single-page frontend and the JSON API. The browser talks only to this
  server (Shelby CORS is not configurable); share links are plain URLs.
- `lib/core.js` — projects, key-namespace enforcement, filename
  sanitization, expiry clamp, admin auth (timing-safe), address masking.
- `lib/store.js` — one storage interface, two backends: `DemoStore`
  (in-memory, HMAC-signed expiring demo links) and `ShelbyStore` (AWS SDK
  v3, lazily imported so demo/tests need no dependencies).
- `public/index.html` — two-wing UI: project cards, upload, file lists,
  Share (copy link) / Download / Delete, 1h/24h/7d expiry selector.

### API (all `/api/*` except `/api/projects` need `Authorization: Bearer <ADMIN_TOKEN>`)

| Route | Purpose |
|---|---|
| `GET /health` | `{ok, mode, bucketConfigured}` — never secret values |
| `POST /api/upload?wing=proofs&project=<slug>` | raw body, `x-filename` + `content-type` headers |
| `POST /api/upload?wing=claim` | report file upload |
| `POST /api/report` | JSON `{title, address?, findings}` → stored `.md` report |
| `GET /api/list?prefix=proofs/<slug>/` or `claim-rescue/reports/` | file list |
| `GET /api/link?key=…&expiresIn=&download=1` | presigned read-only GET link |
| `GET /api/share?folder=proofs/<slug>/` | folder-share link |
| `DELETE /api/file?key=…` | delete one key |

Keys are enforced server-side: only `proofs/<known-project>/<filename>` and
`claim-rescue/reports/<filename>`. Traversal, absolute keys and other
prefixes get 403.

## Shelby differences honoured

- Endpoint `https://s3.beta.shelby.xyz`, region `default`, path-style
  addressing, `requestChecksumCalculation`/`responseChecksumValidation`
  `WHEN_REQUIRED` (otherwise presigned links fail with 501).
- Presigned URLs are read-only (GET), 1 second to 7 days — clamped
  server-side; default 1 hour.
- No presigned uploads — uploads go through this server.
- Folder shares are a Shelby extension (presigned `GET /_auth/folder`);
  opening one sets a cookie that can list/read that folder until expiry.
- Listings lag writes by seconds — uploads are confirmed with `HeadObject`.
- Deletes are one key at a time. No server-side copy is used.
- Share links are bearer access and responses are `no-store` — anyone with
  a link can read until it expires; keep links out of logs/analytics.
  Deleting the access key revokes all its links.

## Security notes

- Shelby secret + admin token live in server env only; no route returns
  them; `/health` exposes only mode + whether a bucket is configured.
- Admin auth is timing-safe; in Shelby mode without `ADMIN_TOKEN` the API
  returns 503 rather than running open.
- Uploads capped at 4 MB on Vercel (function request-body limit is
  4.5 MB) and 25 MB elsewhere (single `PutObject`; multipart for larger
  files is a later step — Shelby parts are ≥10 MiB). Share-link downloads
  come straight from Shelby and are not capped by the host.
- Report listings mask wallet addresses; the report file itself contains
  the address only if Joshua chose to include it.

## Next steps

1. Joshua: free-trial signup + console bucket/key (above).
2. Deployed on Vercel Hobby (Render demanded a card even for its free
   tier, so we switched — Joshua's call, 2026-12-23). Env vars set
   server-side by Joshua; then upload real proofs, phone download test.
3. Keep using the same bucket; add each new project as it ships.
4. Only after real usage hits a real gap: pick a shelby-skills issue
   (e.g. #9 benchmarking) or file real bugs in shelby/feedback.
