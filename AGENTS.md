# AGENTS.md — AI Coding Agent Context & Operating Guide for `dbmaps`

> **Read this file first** when starting work on `dbmaps` in a new AI Studio workspace, IDE, or agent session. It captures the live production architecture, non-negotiable invariants, Firebase/security configuration, and historical decisions so you can work safely without breaking live users on **`https://dbmaps.app`**.

---

## 1. Project Snapshot

| Property | Value |
| :--- | :--- |
| **Product Name** | `dbmaps` (lowercase/mixed brand style) |
| **Live Production URL** | `https://dbmaps.app` (Google Cloud Run + Custom Domain Mapping; also supports Debian VPS Nginx/PM2) |
| **Current Release** | `v1.7.0` |
| **Frontend Stack** | Vue 3 (`<script setup>`, Composition API, **pure JavaScript ES Modules** — no TypeScript in `src/`), Tailwind CSS v4, CodeMirror 6, `lucide-vue-next`, custom brand SVGs in `/public/icons/` |
| **State Store** | Single central reactive store: `src/stores/schemaStore.js` (do **not** introduce parallel ad-hoc state stores) |
| **Backend Runtime** | Node.js 20+ / Express 5 (`server.js` + `serverFirebase.js`) on `0.0.0.0:${PORT || 3000}` |
| **AI Engine** | `@google/genai` server-side only (`/api/generate-schema`), dynamic model selection via Firestore `system/config` (`gemini-3.8-flash` default, `gemini-4-argon`, `gemini-3.1-pro-preview`, `gemini-3.1-flash-lite`, `gemini-2.5-flash`) |
| **Billing / Payments** | TallySale & AYA Pay PGW (`/api/tallysale/*`, HMAC-SHA256 webhooks) |

---

## 2. Firebase & Cloud Configuration (CRITICAL)

- **Ownership**: User-owned Google Cloud / Firebase project (`dbmaps-13772`) with Cloud Billing & IAM managed by the owner.
- **Named Firestore Database ID**: `ai-studio-databaseschemade-873ae683-0972-4af0-b9fb-22741040f306`
  - **CRITICAL**: Always pass `firebaseConfig.firestoreDatabaseId` as the second argument to `getFirestore(app, firestoreDatabaseId)` in both `src/firebase.js` and `serverFirebase.js`. Omitting it silently targets `(default)` and breaks all production data!
  - When importing into a new AI Studio workspace, **preserve `firebase-applet-config.json`** — do NOT re-provision a blank database over it unless explicitly instructed.
- **Root Superadmin**: `aungkyawminn.aya@gmail.com` (protected from demotion; additional admins are assigned via `users/{uid}.role == 'admin'`).
- **First-Party Auth Proxy (Myanmar ISP Bypass)**:
  - `server.js` proxies `/__/auth/*` and `/__/firebase/*` to `https://dbmaps-13772.firebaseapp.com`.
  - `src/firebase.js` dynamically sets `authDomain` to `dbmaps.app` when accessed on `dbmaps.app` (and sanitizes `VITE_FIREBASE_AUTH_DOMAIN`). **Never remove this proxy** — users in restricted ISP regions rely on it for VPN-free Google Sign-In.

---

## 3. Current Production Security & Hardening State (`v1.7.0`)

1. **Firebase Admin SDK (`serverFirebase.js`)**:
   - Uses **Application Default Credentials (ADC)** via `firebase-admin` — **never** generate, ask for, or commit static service account JSON key files.
   - `verifyFirebaseToken()` runs **local cryptographic `adminAuth.verifyIdToken()`** (<1ms, zero IAM required).
   - `adminDb` sets `ignoreUndefinedProperties: true` and runs a boot IAM probe (`probeAdminFirestore()`): uses Admin SDK when `roles/datastore.user` is granted, or gracefully falls back to Web SDK during Step 1 cutover unless `REQUIRE_FIREBASE_ADMIN=true`.
   - Because Admin SDK bypasses `firestore.rules`, **every Express endpoint must enforce its own auth (`requireAuth` / `requireAdmin`), ownership binding (`req.user.uid`), and input validation**.
2. **Staged Two-Step Firestore Rules**:
   - `firestore.rules` (currently deployed) includes atomic `+1` counter guards (`views`, `clonesCount`, `votes`), `isValidId()` validation, and schema-bounded `rate_limits`, while keeping Step-1 compatibility for live Cloud Run instances.
   - `firestore.rules.strict` is ready to promote once Cloud Run confirms `"firestoreDriver": "admin-sdk"` (`cp firestore.rules.strict firestore.rules && firebase deploy --only firestore:rules --project dbmaps-13772`), removing all `!isSignedIn()` fallbacks from `users`, `payment_requests`, `usage_logs`, `system`, and `rate_limits`.
3. **Multi-Layer Rate Limiting**:
   - Configured in Firestore (`system/config.rateLimits`), cached in RAM (`systemConfigCache`), evaluated at 0ms using bounded in-memory buckets (`MAX_RATE_LIMIT_BUCKETS = 10,000`, 60s sweep), with optional non-blocking async multi-instance sync (`rate_limits`).
   - Managed live in Admin Console (`AdminPage.vue` & `AdminDashboardModal.vue`) with a master kill switch.
   - Uses `app.set('trust proxy', 1)` + `req.ip` (never parse raw left-most `X-Forwarded-For`).
4. **Firebase App Check (Monitor-First)**:
   - `src/firebase.js` initializes `ReCaptchaV3Provider` with auto-refresh when `VITE_RECAPTCHA_SITE_KEY` (or `recaptchaSiteKey`) is set, with a **1.5s fail-open timeout** in `getAppCheckHeaderValue()` so slow/throttled reCAPTCHA never stalls API requests.
   - `verifyAppCheckMiddleware` runs in monitor mode unless `ENFORCE_API_APP_CHECK=true`.

---

## 4. Non-Negotiable Engineering Invariants (Do Not Break)

1. **Production Backward Compatibility First**: `dbmaps.app` is live in production. Always merge new Firestore config keys with defaults (e.g., `sanitizeRateLimits`) so existing documents never fail.
2. **Non-Destructive Presto AI Consultant**:
   - Presto lives in the left sidebar (`PrestoAgentPanel.vue`) with Proposal Cards + **Approve & Apply** / **Discard**.
   - Updating an active diagram in `applyAiGeneratedSchema()` MUST use non-destructive smart merge (never wipe untouched tables/relationships).
   - For new AI projects (`iss-112`), always `await setDoc(...)` and confirm write success **before** calling `selectProject(newProjId)` to prevent false "Collaboration Access Restricted" popups.
3. **Sample Project Copy-on-Write (`iss-108`)**: Static samples (`proj-1`, `proj-2`) must never be written under shared IDs; editing them forks into a user-owned `proj-*` document.
4. **Custom Zero-Dependency DBML Engine**: `src/utils/dbmlParser.js` and `src/utils/dbmlCodeMirror.js` are fault-tolerant in-house parsers (no `@dbml/*` packages). Preserve multiline `'''...'''` notes, `[headercolor: ...]`, nullable refs (`>?`, `-?`, `<>?`), canonical `N:1` cardinality, and `normalizeTableKeys()` (`iss-100`, `iss-111`).
5. **Payment Callback Resilience**:
   - `src/App.vue` waits for `isAuthResolved` before calling `verifyTallySalePayment()` on AYA PGW redirects.
   - `/api/tallysale/verify-payment` must ONLY upgrade to Pro after positive upstream gateway confirmation (`verifyRes.ok` and no failed/declined status).
6. **Client Firestore Efficiency**: Keep visibility-aware 15s presence heartbeats (`document.hidden` pause), 800ms direct-sync coalescing in `syncActiveProjectToFirestore()`, and per-session clone/upvote deduplication.
7. **Secrets Discipline**: Never expose `GEMINI_API_KEY`, `TALLYSALE_API_KEY`, or `TALLYSALE_API_SECRET` in `src/*`. All secrets live strictly in server-side `process.env` with placeholders in `.env.example`.

---

## 5. Key Routes & File Map

- **SPA Routes** (`src/App.vue`): `/` (`LandingPage`), `/app` (ERD Studio), `/marketplace` (`MarketplacePage`), `/changelog` (`ChangelogPage`), `/admin` (`AdminPage`), `/dictionary?dbdictionary=<id>` (`PublishedDictionaryView`), `/learn-dbml` (`LearnDbmlPage`), `/privacy-policy` & `/terms-of-service` (`LegalPage`).
- **Core Files**:
  - `server.js` — Express 5 server, tiered rate limiter, AI metering, TallySale webhooks, `/__*` auth proxy, SPA fallback.
  - `serverFirebase.js` — Firebase Admin SDK (ADC Firestore + local `verifyIdToken()` + monitor-first App Check) + unified modular wrapper.
  - `src/firebase.js` — Firebase Web SDK v12 (Auth with localStorage/IndexedDB fallback, named Firestore DB, App Check reCAPTCHA v3).
  - `src/stores/schemaStore.js` — Central reactive state, Firestore sync, presence, marketplace, Presto AI, billing, admin APIs, `429` cooldown ticker.
  - `src/utils/dbmlParser.js`, `src/utils/dbmlCodeMirror.js`, `src/utils/sqlImporter.js` — Custom DBML v2 & multi-dialect SQL engine.

---

## 6. Deep-Dive Documentation Index

Read these as needed for specific tasks:
- **`TODO.md`** — Current pending post-migration & security rollout checklist (IAM, Step 2 strict rules, reCAPTCHA v3 App Check).
- **`dbmaps.md`** — Full product architecture, feature catalog, source map, and API reference.
- **`PROD_DEPLOY.md`** — Mermaid architecture & sequence diagrams, full `/api/*` security inventory, Firestore collection matrix, and **Section 10 Zero-Downtime Hardening Runbook**.
- **`CHANGELOG.md`** — Complete release history (`v1.0.0` – `v1.7.0`) and resolved issues (`iss-100` – `iss-112`).
- **`DEVELOPMENT_ACTIVITIES.md`** — Chronological Day-0 to present conversation & decision log.
- **`firebase-blueprint.json`** — Authoritative Firestore collection & entity JSON schema.
- **`firestore.rules`** & **`firestore.rules.strict`** — Live Step-1 rules vs. ready-to-promote Step-2 strict rules.
- **`.env.example`** — All required and optional environment variables.

---

## 7. Checklist When Importing This Repo Into a New AI Studio App

1. **Set Required Environment Secrets** in the new workspace's Settings → Environment Variables:
   - `GEMINI_API_KEY` (Paid billing key if using `gemini-4-argon` or Pro models; free-tier key works with `gemini-3.8-flash` / `gemini-3.1-flash-lite`)
   - `TALLYSALE_API_KEY`, `TALLYSALE_API_SECRET` (if testing billing/webhooks)
   - `ADMIN_EMAIL=aungkyawminn.aya@gmail.com`
   - Optional hardening vars (`REQUIRE_FIREBASE_ADMIN=false`, `ENFORCE_API_APP_CHECK=false`, `VITE_RECAPTCHA_SITE_KEY=`) can stay at defaults until Step 2/Step 3.
2. **Keep `firebase-applet-config.json` intact** so the app continues targeting project `dbmaps-13772` and database `ai-studio-databaseschemade-873ae683-0972-4af0-b9fb-22741040f306`.
3. **First Prompt Tip in the New App**: Tell the new agent *"Read `AGENTS.md`, `TODO.md`, and `PROD_DEPLOY.md` first before making any changes"* so it immediately loads all production invariants, Firebase IDs, and pending rollout steps.
