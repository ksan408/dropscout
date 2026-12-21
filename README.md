# DropScout

**DropScout** is a local-first, zero-API-key, mobile-first Progressive Web App (PWA) that aggregates, classifies, deduplicates, and filters freebies, Buy X Get Y (BOGO) promos, stackable coupon codes, and free trials from RSS/Atom feeds—with automatic **"The Catch"** trap detection, one-tap promo code copy, cross-feed hype scoring, and a local free-trial `.ics` cancellation tracker.

- **Zero accounts, zero required API keys, zero recurring fees.**
- **Local-first storage:** SQLite (`WAL` mode) behind an async [`DealRepository`](file:///home/antigravity/dropscout/server/db/repositoryTypes.ts) interface + IndexedDB offline cache on the client + JSON backup export/import (webhook URLs omitted on export by default).
- **Two-stage engine:** Pure deterministic Pass 1 rules engine (always on, unit tested) + optional Pass 2 batched AI enricher (`OFF` by default; supports Ollama or Gemini via `.env.local`).
- **Safe by design:** Pure-Node HTML/XSS/entity stripping on ingest, client `DOMPurify` display defense-in-depth, `http:`/`https:`-only outbound links (`rel="noopener noreferrer"`), and private/loopback/link-local IP blocking on user-submitted RSS feed URLs.

---

## 1. Local Windows PowerShell Startup

DropScout requires **Node.js 20.19+ or 22 LTS** (recommended for prebuilt `better-sqlite3` binaries). All scripts are cross-platform and use semicolon `;` separation on PowerShell (never bash-only `&&` / `||`).

```powershell
# 1. Install dependencies
npm install

# 2. Seed SQLite with 20 sample deals, 7 starter feeds, 2 tracked trials, and 4 watch rules
npm run seed

# 3. Start Vite dev server (:5173, proxies /api -> :3001) + Express 5 API (:3001)
npm run dev
```

Open `http://localhost:5173` in your browser.

### Production Build, Tests & Database Helpers

```powershell
# Typecheck, build client PWA + compiled server + copy schema.sql
npm run typecheck; npm run build

# Start production server serving dist/ PWA + /api/* on http://127.0.0.1:3001
npm start

# Run all Vitest unit & API integration tests
npx vitest run

# Reset SQLite database cleanly and re-seed demo data
npm run reset-db
```

### Optional `.env.local` Configuration

Copy `.env.example` to `.env.local` only if you want optional overrides (never commit `.env.local`):

```dotenv
PORT=3001
HOST=127.0.0.1
# DB_PATH=

# Optional Pass 2 AI Enricher (OFF | OLLAMA | GEMINI)
AI_PROVIDER=OFF
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash

# Optional default webhook targets
NTFY_TOPIC_URL=
DISCORD_WEBHOOK_URL=

# Optional future upgrade: IsThereAnyDeal API v2 key for historical all-time-low (historyLow) alerts
# ITAD_API_KEY=
```

### Feed Sources, CheapShark CORS Fallback & Quality Gate v2

- **Zero-key curated defaults:** Slickdeals Frontpage (with live `Thumb Score` parsing), DealNews, 9to5Toys, Doctor of Credit, gun.deals (with ammo `$/rd` parsing), **GamerPower Giveaways**, **Steam Specials (50%+ Off)**, and **CheapShark PC Deals**. Higher-volume coupon/forum feeds (`Hip2Save`, `Money Saving Mom`, `Slickdeals Popular`, `TechBargains`, `Slickdeals Hot Deals Forum`, and `GG.deals Freebies`) are preconfigured but disabled by default and toggleable in **Watch**.
- **CheapShark browser CORS fallback:** If Cloudflare Workers or a shared server IP receives `HTTP 403` from CheapShark, clicking **Sync** or **Test** automatically fetches CheapShark directly from your browser via CORS, filters out shovelware (`>= 65%` off and `>= 200` Steam reviews or `>= 75` Metacritic), and posts the normalized payload to `POST /api/ingest/cheapshark` (strictly Zod-validated).
- **Quality Modes (`Wow Only` / `Strict` / `All Deals`):** `Strict` drops shipping-only codes, editorial roundups, generic `"Up to X% off"` banners, and filler junk while respecting `Min Score` and `Min Community Thumbs` (default `▲ 25`). `Wow Only` surfaces only high-thumb community deals, verified `$0` freebies, genuine B1G1/credit bundles, or exact-priced `>= 45%` off drops (plus any `BOOST` watchlisted keywords).
- **Optional future IsThereAnyDeal (`ITAD_API_KEY`) upgrade:** Core PC game feeds require zero keys. If you later want verified all-time-low (`historyLow`) price alerts across PC storefronts, an IsThereAnyDeal API v2 adapter can be added behind `ITAD_API_KEY` (already reserved as an optional commented env var in `.env.example`).

---

## 2. iPhone Home Screen PWA Installation on LAN

> **Important HTTPS Requirement:** On iOS Safari, **true offline Service Worker installation**, standalone app caching, and the modern **`navigator.clipboard`** API require a **secure HTTPS origin**. Plain `http://192.168.x.x:3001` will NOT register the Service Worker for full offline mode (though promo-code copying still falls back automatically to synchronous `document.execCommand('copy')`).

Recommended zero-cost HTTPS options for LAN / personal phone access:

1. **Tailscale HTTPS (simplest & private):**
   - Install Tailscale on your Windows PC and iPhone.
   - Start DropScout locally (`npm run build; npm start` on `127.0.0.1:3001`).
   - Run: `tailscale serve --bg http://127.0.0.1:3001`
   - Open your `https://<pc-name>.<tailnet>.ts.net` URL in Safari on iPhone → **Share → Add to Home Screen**.
2. **Local Reverse Proxy with Trusted Certificate (`Caddy` / `mkcert`):**
   - Set `HOST=127.0.0.1` and terminate TLS in front of `:3001` with a locally trusted certificate installed on your iPhone.
3. **Cloudflare Tunnel (`cloudflared`):**
   - Expose `http://127.0.0.1:3001` behind an authenticated HTTPS tunnel hostname (recommended only with Cloudflare Access enabled since DropScout has no built-in login).

---

## 3. Cloudflare Workers + D1 Deployment

DropScout ships with a ready-to-deploy Web-standard Worker entrypoint (`worker/index.ts`), an async D1 repository (`server/db/d1Repository.ts`), SQL migrations (`migrations/0001_init.sql`, `migrations/0002_feeds_and_quality.sql`, `migrations/0003_quality_v2.sql`), and `wrangler.jsonc`. Local Node + SQLite development remains unchanged.

1. **Create the D1 database** (one-time) and paste its returned `database_id` into `wrangler.jsonc`:
   ```powershell
   npx wrangler d1 create dropscout-db
   ```
2. **Build the React PWA (`dist/`):**
   ```powershell
   npm run build:client
   ```
3. **Apply the D1 schema migrations and deploy:**
   ```powershell
   npx wrangler d1 migrations apply dropscout-db --remote
   npx wrangler deploy
   ```
   *(Each statement in `migrations/0003_quality_v2.sql` also uses plain ASCII single quotes with zero `--` comments so it can be pasted directly into the Cloudflare D1 Console if needed.)*
4. **Optional first-time demo seed on your deployed Worker:** open **Watch → Load Demo Seed**, or run:
   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://<your-worker>.workers.dev/api/seed" -ContentType "application/json" -Body "{}"
   ```

> **Free-plan Cron pacing:** `wrangler.jsonc` schedules a `*/30 * * * *` Cron Trigger that polls at most 2 due feeds (15 items each, no AI batch) per invocation to stay comfortably within Cloudflare Workers' 10 ms Free-plan CPU limit. Set optional secrets (`GEMINI_API_KEY`, `NTFY_TOPIC_URL`, `DISCORD_WEBHOOK_URL`) via `npx wrangler secret put <NAME>`.
