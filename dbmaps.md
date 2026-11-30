# dbmaps — Modern Database Architecture & Schema Studio

> **Version**: 1.7.0  
> **Brand**: dbmaps  
> **Production Domain**: `https://dbmaps.app`  
> **Architecture**: Vue 3 (Composition API, Pure JS) + Express 5 (`server.js` + `serverFirebase.js`) + Tailwind CSS v4 + Cloud Firestore (Firebase Admin SDK + Web SDK)  
> **Live Routes**: `/` (Home & Showcase), `/app` (ERD Studio), `/marketplace` (Schema Marketplace), `/changelog` (Releases & Issue Tracker), `/admin` (Admin Control Center), `/learn-dbml` (DBML Guide), `/privacy-policy`, `/terms-of-service`, `/dictionary?dbdictionary=<id>` (Published Data Dictionary)

> **For AI Agents**: Start with [`AGENTS.md`](./AGENTS.md) for non-negotiable engineering invariants, then use this document and [`PROD_DEPLOY.md`](./PROD_DEPLOY.md) as detailed references.

---

## 🤖 AI Agent Quick Context & Metadata

```json
{
  "system": "dbmaps",
  "version": "1.7.0",
  "production_url": "https://dbmaps.app",
  "archetype": "Collaborative Database Schema Designer, Marketplace & Presto AI Consultant",
  "frontend": {
    "framework": "Vue 3 (Pure JavaScript ES Modules)",
    "script_setup": true,
    "state_store": "src/stores/schemaStore.js",
    "styling": "Tailwind CSS v4",
    "editor": "CodeMirror 6 (@codemirror/state, @codemirror/view)",
    "icons": "lucide-vue-next",
    "brand_icons": "/public/icons/*.svg",
    "app_check": "Firebase App Check (ReCaptchaV3Provider, monitor-first, 1.5s fail-open cap)"
  },
  "backend": {
    "runtime": "Node.js 20+ (ESM)",
    "server": "server.js",
    "firebase_adapter": "serverFirebase.js (firebase-admin ADC + local verifyIdToken + Step 1 fallback)",
    "port": 3000,
    "gemini_sdk": "@google/genai",
    "gemini_models": [
      "gemini-3.8-flash",
      "gemini-4-argon",
      "gemini-3.1-pro-preview",
      "gemini-3.1-flash-lite",
      "gemini-2.5-flash",
      "gemini-2.5-pro"
    ],
    "rate_limiting": "0ms in-memory bounded buckets + Firestore-persisted system/config.rateLimits + optional async multi-instance sync",
    "auth_proxy": "/__/auth/* & /__/firebase/* -> https://dbmaps-13772.firebaseapp.com"
  },
  "firebase": {
    "project_id": "dbmaps-13772",
    "ownership": "user-owned GCP project",
    "firestore_database_id": "ai-studio-databaseschemade-873ae683-0972-4af0-b9fb-22741040f306",
    "root_superadmin": "aungkyawminn.aya@gmail.com",
    "rules_live": "firestore.rules (Step 1 compatible + atomic counters + isValidId)",
    "rules_strict_staged": "firestore.rules.strict (Step 2 strict server-only writes)"
  },
  "supported_dialects": [
    "postgres",
    "mysql",
    "sqlite",
    "mssql",
    "mariadb",
    "snowflake",
    "dbml"
  ],
  "routing_modes": {
    "/": "LandingPage.vue (Home & Interactive Showcase)",
    "/app": "Studio Workspace (Canvas, CodeEditor, Sidebar, PrestoAgentPanel, Navbar)",
    "/marketplace": "MarketplacePage.vue (System & Community Schema Blueprints)",
    "/changelog": "ChangelogPage.vue (Release Timeline & Community Issue Tracker)",
    "/admin": "AdminPage.vue (Users, Roles, Billing, AI Config, Rate Limits, Security Runtime Status)",
    "/learn-dbml": "LearnDbmlPage.vue (Interactive DBML Syntax Guide & Holistics Attribution)",
    "/privacy-policy": "LegalPage.vue (Privacy Policy)",
    "/terms-of-service": "LegalPage.vue (Terms of Service)",
    "?dbdictionary=<id>": "PublishedDictionaryView.vue (Standalone Read-Only Data Dictionary)"
  }
}
```

---

## 🧭 System Overview & Core Philosophy

**dbmaps** is a real-time collaborative database schema visualization, DBML/SQL engineering, and AI architecture platform.

Key pillars:
1. **Zero-Lag Visual Canvas**: Infinite pan/zoom (10%–250%), color-coded table cards, bezier/orthogonal cardinality connectors (`1:1`, `N:1`, `N:M`, plus optional/nullable `>?`, `-?`, `<>?`), topological auto-layout, and draggable minimap.
2. **True Bidirectional Sync**: CodeMirror 6 DBML v2 editor and visual canvas stay continuously synchronized with fault-tolerant in-house parsing (`dbmlParser.js`) and PK/FK normalization (`normalizeTableKeys`).
3. **Non-Destructive Presto AI Consultant**: Persistent left-sidebar conversational AI Database Architect (`PrestoAgentPanel.vue`) with automatic empty-vs-populated context detection, architectural insights (`consultantNotes`), and explicit **Approve & Apply** / **Discard** Proposal Cards that never delete untouched tables.
4. **Production Security & Performance**: Server-side `@google/genai` metering, Firebase Admin SDK (ADC + `<1ms` local JWT verification), first-party `/__/auth/*` reverse proxy (bypassing regional ISP blocks on `*.firebaseapp.com`), live-configurable in-memory rate limiting, monitor-first reCAPTCHA v3 App Check, and atomic Firestore security rules.

---

## 💎 Core Features Catalog

### 1. Visual ERD Canvas & Academic HD Exporter (`Canvas.vue`, `TableCard.vue`, `RelationshipLine.vue`, `ExportModal.vue`)
- Draggable color-coded table cards (`[headercolor: #...]`), `PK`/`FK`/`UQ`/Index badges, inline editing, and multi-database folder clusters with drag-and-drop reordering (`Sidebar.vue`, `NewFolderModal.vue`).
- Publication-ready exports: **1x/2x/3x HD PNG & JPG**, **Vector SVG**, **Academic A4/Letter PDF** with optional Academic Report Header Banner, **Copy Image to Clipboard**, and multi-dialect SQL DDL + DBML v2 export.

### 2. Custom Zero-Dependency DBML v2 & SQL Engine (`dbmlParser.js`, `dbmlCodeMirror.js`, `sqlImporter.js`)
- In-house, fault-tolerant DBML v2 parser, validator (`validateDBML`), generator (`generateDBML`), and CodeMirror 6 `StreamLanguage` highlighter (no `@dbml/*` packages).
- Supports triple-quoted multiline `'''...'''` notes (including JSON/Markdown), `Enum`, `Project`, `TableGroup`, `indexes`, inline and standalone `Ref` with nullable cardinality (`>?`, `-?`, `<>?`), and official Holistics attribution (`/learn-dbml`).
- Automatic SQL DDL dialect detection and import for PostgreSQL, MySQL, SQLite, MS SQL Server, MariaDB, and Snowflake.

### 3. Presto AI Consultant & Credit Metering (`PrestoAgentPanel.vue`, `AiGenModal.vue`, `server.js`)
- Docked in Left Sidebar (`Presto AI` tab) with multi-turn `conversationHistory`, automatic `new` vs `existing` diagram sensing, non-destructive smart merge, and `429` countdown recovery that preserves typed prompts.
- Gated behind authenticated Google SSO (`requireAuth` on `/api/generate-schema`), metered by `rawTokens × MODEL_RATES[model].creditMultiplier` (Free tier: `50,000` credits/month; Pro tier: `1,000,000` credits/month), and logged to `usage_logs`.

### 4. Schema Marketplace, Data Dictionary & Changelog (`MarketplacePage.vue`, `DocsModal.vue`, `PublishedDictionaryView.vue`, `ChangelogPage.vue`)
- 12+ verified `dbmaps System` blueprints + community publishing, one-click cloning (session-deduplicated atomic `+1` `clonesCount`), and Admin moderation.
- Searchable Data Dictionary with Markdown notes, standalone HTML export, and optional password-protected shareable links (`published_dictionaries`).
- Public Release Timeline & Community Issue Tracker (`/changelog`) with session-deduplicated upvotes (`issues`).

### 5. Cloud Collaboration, Billing & Admin Control Center (`AdminPage.vue`, `AdminDashboardModal.vue`, `BillingModal.vue`)
- Real-time Firestore `onSnapshot` sync, visibility-aware 15s presence heartbeats (`rooms/{roomId}/presence/{sessionId}`), 800ms direct-sync coalescing, granular sharing (`public`, `password`, `restricted` email allowlist), Copy-on-Write sample project forking, and version snapshots (`VersionModal.vue`).
- TallySale / AYA Pay PGW invoicing, HMAC-SHA256 webhooks, upstream-verified payment callback checks, and auth-restoration-safe PGW redirect handling (`App.vue`).
- Admin Control Center (`/admin`): User Management & Role Promotion (`user`/`admin`), Billing Approvals & Token Cost Analytics, Dynamic AI Model & Quota Switching, **Rate Limiting & Abuse Protection** live configuration, and read-only **Security Runtime Status** (Firestore driver, JWT verifier, App Check status).

---

## 📁 Source Code Map

```text
dbmaps/
├── AGENTS.md                   # Primary AI agent onboarding & invariants brief (read first)
├── dbmaps.md                   # Complete architecture & feature reference manual (this file)
├── PROD_DEPLOY.md              # Mermaid deployment diagrams, route/security tables & Step 1-3 hardening runbook
├── CHANGELOG.md                # Release history (v1.0.0 – v1.7.0)
├── DEVELOPMENT_ACTIVITIES.md   # Complete Day-0 to present conversation & engineering log
├── DEPLOYMENT_GUIDE.md         # Self-hosted Debian VPS (Nginx + PM2 + Certbot) guide
├── ROADMAP.md                  # Product strategy & marketplace roadmap
├── AI_CREDIT_ANALYSIS.md       # Unit economics for 50,000 free AI credits
├── server.js                   # Express 5 server: AI proxy, rate limiter, billing/webhooks, /__* auth proxy
├── serverFirebase.js           # Firebase Admin SDK adapter (ADC Firestore, local verifyIdToken, App Check)
├── firebase-applet-config.json # Firebase client config (project dbmaps-13772 + named Firestore DB ID)
├── firebase-blueprint.json     # Authoritative Firestore collection & entity JSON schema
├── firestore.rules             # Active Step-1 Firestore rules (atomic counters, isValidId, RBAC)
├── firestore.rules.strict      # Ready-to-promote Step-2 strict rules (zero !isSignedIn() server fallbacks)
├── .env.example                # Environment variable template (secrets + optional hardening flags)
├── public/                     # Favicon & vector database brand icons (/public/icons/*.svg)
└── src/
    ├── App.vue                 # Top-level SPA router & auth-safe PGW redirect handler
    ├── main.js                 # Vue 3 bootstrapper
    ├── firebase.js             # Firebase Web SDK v12 (Auth proxy domain, Firestore named DB, App Check v3)
    ├── index.css               # Tailwind CSS v4 entrypoint
    ├── stores/
    │   └── schemaStore.js      # Central reactive store (projects, sync, presence, AI, billing, admin, 429)
    ├── utils/
    │   ├── dbmlParser.js       # Custom zero-dependency DBML v2 parser, validator & generator
    │   ├── dbmlCodeMirror.js   # CodeMirror 6 DBML syntax highlighter
    │   ├── sqlImporter.js      # Multi-dialect SQL DDL auto-detector & importer
    │   ├── sampleSchemas.js    # Copy-on-Write sample database schemas
    │   └── marketplaceTemplates.js # Built-in system blueprint catalog
    └── components/
        ├── LandingPage.vue, Navbar.vue, Sidebar.vue, Canvas.vue, TableCard.vue, RelationshipLine.vue
        ├── CodeEditor.vue, Minimap.vue, PrestoAgentPanel.vue, AiGenModal.vue
        ├── ExportModal.vue, ImportModal.vue, DocsModal.vue, PublishedDictionaryView.vue
        ├── MarketplacePage.vue, MarketplaceModal.vue, SubmitToMarketplaceModal.vue
        ├── AdminPage.vue, AdminDashboardModal.vue, BillingModal.vue
        ├── ShareModal.vue, AccessRestrictedModal.vue, AuthModal.vue, VersionModal.vue
        ├── NewTableModal.vue, NewRelModal.vue, NewProjectModal.vue, NewFolderModal.vue
        ├── ChangelogPage.vue, LearnDbmlPage.vue, LegalPage.vue, OnboardingTour.vue, LoadingScreen.vue
```

---

## 🔌 Backend API Endpoints (`server.js` on port `3000`)

| Endpoint | Security & Rate Limit | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public · `generalApiLimiter` | Liveness + `firestoreDriver`, `tokenVerifier`, `rateLimitingEnabled` |
| `ALL /__*` | Public Proxy · `authProxyLimiter` | First-party Firebase Auth proxy (`/__/auth/*`, `/__/firebase/*`) |
| `GET /api/system-config` | `optionalAuth` · `generalApiLimiter` | Public model/quotas; `rateLimits`, `rateLimitCache`, `securityStatus` scoped to admins |
| `GET /api/user-profile` | `optionalAuth` · `generalApiLimiter` | Returns verified user's profile (unauthenticated strictly returns guest profile) |
| `POST /api/user-profile/complete-tour` | `optionalAuth` · `generalApiLimiter` | Persists tour completion to Firestore for verified signed-in users only |
| `POST /api/generate-schema` | `verifyAppCheck` · `requireAuth` · `aiIpLimiter` + Free/Pro UID | Presto AI schema generation, token metering, credit deduction, `usage_logs` |
| `POST /api/tallysale/create-invoice` | `verifyAppCheck` · `requireAuth` · `billingLimiter` | Creates signed TallySale checkout invoice using server env keys |
| `POST /api/tallysale/merchant-sso-url` | `verifyAppCheck` · `requireAuth` · `billingLimiter` | Generates HMAC-signed TallySale Customer Portal SSO link |
| `POST /api/tallysale/verify-payment` | `verifyAppCheck` · `requireAuth` · `billingLimiter` | Verifies settlement; requires positive upstream PGW confirmation before Pro upgrade |
| `ALL /api/tallysale/webhook` | HMAC-SHA256 · `webhookLimiter` | Processes signed TallySale/AYA Pay payment settlement callbacks |
| `GET /api/tallysale/webhook-logs` | `requireAdmin` · `adminLimiter` | Admin audit viewer for received webhook payloads |
| `POST /api/payment-request` & `GET /api/payment-requests` | `requireAuth` · `billingLimiter` | Manual invoice proof submission and caller's payment history |
| `GET/POST /api/admin/*` | `requireAdmin` · `adminLimiter` | User/role/tier CRUD, payment approvals, and live `system/config` + `rateLimits` updates |
