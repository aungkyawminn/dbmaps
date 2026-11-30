# `dbmaps` — Production Deployment Architecture & Operations Guide (`PROD_DEPLOY.md`)

This document describes the **current production deployment architecture** of **dbmaps** (`https://dbmaps.app`) — a real-time collaborative Entity Relationship Diagram (ERD) studio, DBML/SQL code editor, Schema Marketplace, and Presto AI Consultant platform.

---

## 1. Current Production Deployment Architecture

### 1.1 High-Level Overview

A bird's-eye view of how traffic flows between the **User Browser**, **`dbmaps.app`**, **Google Cloud Run**, **Firebase**, **Google Gemini AI**, and **TallySale**:

```mermaid
flowchart LR
    USER["User Browser<br/>(Vue 3 SPA)"]
    DOMAIN["dbmaps.app<br/>(Custom Domain & Managed HTTPS)"]
    CLOUDRUN["Google Cloud Run<br/>(Node.js / Express 5 :3000)<br/>SPA + /api/* + /__/auth/* Proxy"]
    FIREBASE[("Firebase<br/>(Auth + Cloud Firestore)")]
    GEMINI["Google Gemini API<br/>(Presto AI Engine)"]
    TALLYSALE["TallySale / AYA Pay<br/>(Checkout & Webhooks)"]

    USER <-->|"HTTPS (App, API, Auth Proxy)"| DOMAIN
    DOMAIN <-->|"Managed Ingress"| CLOUDRUN
    CLOUDRUN <-->|"Auth Proxy, Token Check,<br/>Credits & Admin Data"| FIREBASE
    USER <-->|"Real-Time ERD Sync<br/>(Firestore onSnapshot)"| FIREBASE
    CLOUDRUN <-->|"AI Schema Prompts<br/>(Server GEMINI_API_KEY)"| GEMINI
    CLOUDRUN <-->|"Invoices & HMAC Webhooks"| TALLYSALE
```

---

### 1.2 Detailed Component Architecture

The application runs as a unified **Node.js + Express 5** server (`server.js` listening on `0.0.0.0:3000`) serving the compiled **Vue 3 + Tailwind CSS 4 + CodeMirror 6** Single Page Application (`/dist`), a **first-party Firebase Auth reverse proxy** (`/__/*`), **server-side Gemini AI & credit-metering endpoints** (`/api/*`), and **HMAC-verified TallySale payment webhooks**.

```mermaid
flowchart TB
    %% Client Layer
    subgraph CLIENT["Client Layer (User Browser)"]
        SPA["dbmaps SPA<br/>Vue 3 + Tailwind CSS 4 + CodeMirror 6"]
        APPCHECK["Firebase App Check<br/>(reCAPTCHA v3 · Monitor-First)"]
        LOCAL["Browser Storage<br/>localStorage + IndexedDB Auth Persistence"]
        GA["Google Analytics 4<br/>(gtag / Firebase Analytics)"]
        SPA <--> LOCAL
        SPA <--> APPCHECK
        SPA -. "Telemetry Events" .-> GA
    end

    %% Edge / Ingress Layer
    subgraph EDGE["Edge & TLS Ingress (dbmaps.app)"]
        DNS["Custom Domain DNS<br/>dbmaps.app"]
        TLS["HTTPS Edge / Reverse Proxy<br/>Google Cloud Run Managed TLS<br/>or Debian VPS Nginx (HTTP/2 + Let's Encrypt)"]
        DNS --> TLS
    end

    %% Application Runtime Layer
    subgraph RUNTIME["Application Runtime (Node.js 20+ / Express 5 on 0.0.0.0:3000)"]
        STATIC["Static Asset Server<br/>/dist (Vite Build) & /public"]
        AUTHPROXY["First-Party Auth Proxy<br/>/__/auth/* & /__/firebase/*"]
        RATELIMIT["Rate Limiter & Config Cache<br/>0ms In-Memory Buckets + Firestore Config"]
        AUTHMW["Auth & RBAC Middleware<br/>Firebase Admin SDK Local JWT verifyIdToken()<br/>+ Monitor-First App Check Verification"]
        AIAPI["Presto AI Consultant API<br/>POST /api/generate-schema<br/>Token Metering & Quota Engine"]
        ADMINAPI["Admin & Config API<br/>/api/admin/* & /api/system-config"]
        PAYAPI["Billing & Webhook API<br/>/api/tallysale/* & /api/payment-request*"]
        HEALTH["Health Probe<br/>GET /api/health"]
    end

    %% Google Cloud & Firebase Layer
    subgraph GCP["Google Cloud & Firebase Services (Project: dbmaps-13772)"]
        FBAUTH["Firebase Auth Handler<br/>dbmaps-13772.firebaseapp.com"]
        FIRESTORE[("Cloud Firestore Database<br/>(Named DB + firestore.rules RBAC)<br/>projects, users, user_settings, rooms,<br/>system/config, rate_limits, usage_logs,<br/>payment_requests, marketplace_templates,<br/>published_dictionaries, issues")]
        GEMINI["Google Gemini API (@google/genai)<br/>gemini-3.8-flash | gemini-4-argon<br/>gemini-3.1-pro-preview | gemini-3.1-flash-lite<br/>gemini-2.5-flash"]
    end

    %% External Payment Provider
    subgraph PAYMENT["External Payment Gateway"]
        TALLYSALE["TallySale / AYA Pay PGW<br/>Hosted Checkout & HMAC-SHA256 Webhooks"]
    end

    %% Connections: Client -> Edge -> Runtime
    SPA -- "HTTPS (HTML/JS/CSS, /api/*, /__/auth/*)" --> DNS
    TLS -- "Proxy Pass (HTTP :3000)" --> STATIC
    TLS -- "Proxy Pass (/__/*)" --> AUTHPROXY
    TLS -- "Proxy Pass (/api/*)" --> RATELIMIT
    RATELIMIT --> AUTHMW
    TLS -- "Health Check" --> HEALTH

    %% Real-time direct Firestore Sync from Browser
    SPA <-- "Real-Time onSnapshot Sync + App Check Token<br/>(ERD Collaboration, Presence, Marketplace)" --> FIRESTORE

    %% Runtime -> Auth / Gemini / Firestore / TallySale
    AUTHPROXY -- "HTTPS Proxy (Bypasses ISP *.firebaseapp.com blocks)" --> FBAUTH
    AUTHMW --> AIAPI
    AUTHMW --> ADMINAPI
    AUTHMW --> PAYAPI
    AIAPI -- "Server-Side GEMINI_API_KEY" --> GEMINI
    AIAPI <-- "Firebase Admin SDK (ADC / IAM)<br/>Config, Credits, Usage Logs" --> FIRESTORE
    ADMINAPI <-- "Users, Roles, Quotas, Rate Limits" --> FIRESTORE
    PAYAPI <-- "Invoices, Payment Status, Pro Upgrades" --> FIRESTORE
    PAYAPI -- "Create Invoice / Verify / SSO" --> TALLYSALE
    TALLYSALE -- "POST /api/tallysale/webhook<br/>(HMAC-SHA256 Signed)" --> DNS
```

---

## 2. Key Runtime Flows

### 2.1 First-Party Firebase Auth Proxy Flow (ISP / QUIC Block Bypass)

When accessed via `https://dbmaps.app`, `src/firebase.js` dynamically overrides `authDomain` to `dbmaps.app`. The Google Sign-In popup loads `https://dbmaps.app/__/auth/handler` instead of `*.firebaseapp.com`, avoiding regional ISP blocking and `ERR_QUIC_PROTOCOL_ERROR` without requiring a VPN.

```mermaid
sequenceDiagram
    autonumber
    actor User as User Browser (dbmaps.app)
    participant Edge as Edge Proxy (dbmaps.app)
    participant Express as server.js (/__ Proxy + Admin Auth)
    participant FB as dbmaps-13772.firebaseapp.com
    participant Google as Google OAuth 2.0

    User->>User: src/firebase.js sets authDomain = "dbmaps.app"
    User->>Edge: Open Sign-In Popup -> GET /__/auth/handler
    Edge->>Express: Forward /__/auth/handler
    Express->>FB: Fetch https://dbmaps-13772.firebaseapp.com/__/auth/handler
    FB-->>Express: Auth Handler HTML/JS
    Express-->>User: Proxied Auth Handler (Same-Origin HTTPS/TCP)
    User->>Google: Authenticate Google Account
    Google-->>User: OAuth Redirect -> https://dbmaps.app/__/auth/handler
    User->>Edge: API Calls with Authorization: Bearer <ID_TOKEN> (+ optional X-Firebase-AppCheck)
    Edge->>Express: Forward /api/*
    Express->>Express: Local Firebase Admin verifyIdToken() (<1ms, zero network hop)
```

---

### 2.2 Presto AI Consultant & Credit Metering Flow

All Gemini API requests stay strictly server-side so `GEMINI_API_KEY` is never exposed to the browser. Active model selection and credit multipliers are dynamically controlled via `system/config` in Firestore.

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Presto AI Sidebar)
    participant API as server.js (/api/generate-schema)
    participant DB as Cloud Firestore
    participant Gemini as Google Gemini API

    User->>API: POST /api/generate-schema (Prompt + History + Current Tables)
    API->>DB: Read system/config (Active Model, Quotas) & users/{uid}
    DB-->>API: Config (e.g., gemini-3.8-flash or gemini-4-argon) & Balance
    API->>API: Validate Auth, Prompt Length & Remaining Credits
    API->>Gemini: generateContent (Server GEMINI_API_KEY + Structured JSON Schema)
    Gemini-->>API: Generated Tables, Relationships, Consultant Notes & Token Usage
    API->>API: Calculate Credits = rawTokens × MODEL_RATES[model].creditMultiplier
    API->>DB: Deduct users/{uid}.creditsRemaining & Write usage_logs/{id}
    API-->>User: Return Proposal Card (Changes Summary + Inspector)
    User->>User: Review & Click "Approve & Apply" (Non-Destructive Merge)
    User->>DB: Sync Merged Schema -> projects/{projectId}
```

---

### 2.3 TallySale / AYA Pay Billing & Webhook Flow

```mermaid
sequenceDiagram
    autonumber
    actor User as User (Billing Modal)
    participant API as server.js (/api/tallysale/*)
    participant TS as TallySale / AYA Pay PGW
    participant DB as Cloud Firestore

    User->>API: POST /api/tallysale/create-invoice
    API->>TS: Create Signed Payment Invoice (TALLYSALE_API_KEY)
    TS-->>API: Hosted Payment URL & Invoice ID
    API->>DB: Record Pending Invoice in payment_requests/{id}
    API-->>User: Return Checkout URL
    User->>TS: Complete Payment on Hosted Checkout
    TS->>API: POST /api/tallysale/webhook (x-app-key, x-timestamp, x-signature)
    API->>API: Verify HMAC-SHA256(timestamp + "." + rawBody, TALLYSALE_API_SECRET)
    API->>DB: Mark payment_requests PAID & Upgrade users/{uid} -> tier: "pro"
    User->>API: POST /api/tallysale/verify-payment (Optional Return Check)
    API-->>User: Confirmed Pro Tier & 1,000,000 Monthly Credits
```

---

## 3. Infrastructure & Topology Options

`server.js` binds to `0.0.0.0:${PORT || 3000}` and cleanly handles `SIGTERM`/`SIGINT` graceful shutdown, allowing deployment on either **Google Cloud Run** (current managed custom-domain setup for `dbmaps.app`) or a **self-hosted Debian VPS (Nginx + PM2)**.

| Layer | Option A: Google Cloud Run (Managed Serverless) | Option B: Debian 11/12 VPS (Self-Hosted) |
| :--- | :--- | :--- |
| **Ingress & TLS** | Cloud Run Domain Mapping (`dbmaps.app`) with Google-managed TLS certificates | Nginx reverse proxy (`:80` → `:443` HTTP/2) + Let's Encrypt Certbot auto-renewal |
| **App Process** | Container running `NODE_ENV=production node server.js` on port `3000` | PM2 Cluster Mode (`ecosystem.config.cjs`, `max_memory_restart: 800M`) under non-root `dbmaps` user |
| **Static Assets** | Served directly by Express (`dist/` + `public/`) | Nginx caches `/dist` static assets (30d) + proxies `/api/*` and `/__*` to `127.0.0.1:3000` |
| **Firewall / Ops** | GCP IAM + Cloud Run ingress controls + Cloud Logging | UFW (`22`, `80`, `443` only) + Fail2ban + `/var/log/dbmaps/` |
| **Scaling** | Automatic horizontal scaling (0-to-N or min-instances=1) | Vertical / PM2 multi-core cluster (`instances: 'max'`) |

---

## 4. Backend Route & Proxy Inventory (`server.js`)

| Method | Route | Auth & Rate-Limit Guard | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public · `generalApiLimiter` | Liveness & runtime readiness (`firestoreConnected`, `firestoreDriver`, `tokenVerifier`, `rateLimitingEnabled`) |
| `ALL` | `/__*` | Public Proxy · `authProxyLimiter` | Proxies `/__/auth/*` & `/__/firebase/*` to `https://dbmaps-13772.firebaseapp.com` |
| `GET` | `/api/system-config` | `optionalAuth` · `generalApiLimiter` | Returns active AI model & quotas; includes `rateLimits`, `rateLimitCache`, and `securityStatus` for authenticated admins only |
| `GET` | `/api/user-profile` | `optionalAuth` · `generalApiLimiter` | Strictly binds non-guest lookups to verified JWT `uid` (unauthenticated requests receive guest profile only) |
| `POST` | `/api/user-profile/complete-tour` | `optionalAuth` · `generalApiLimiter` | Persists onboarding tour completion to Firestore for verified signed-in users only |
| `POST` | `/api/generate-schema` | `verifyAppCheck` · `requireAuth` · `aiIpLimiter` + Free/Pro UID limiter | Presto AI Consultant generation, token metering, credit deduction & usage logging |
| `POST` | `/api/payment-request` | `verifyAppCheck` · `requireAuth` · `billingLimiter` | Submits manual/invoice upgrade request bound to `req.user.uid` |
| `GET` | `/api/payment-requests` | `requireAuth` · `billingLimiter` | Lists caller's own payment history (or target user for admins) |
| `POST` | `/api/tallysale/create-invoice` | `verifyAppCheck` · `requireAuth` · `billingLimiter` | Creates TallySale hosted payment invoice using server-only env credentials |
| `POST` | `/api/tallysale/merchant-sso-url` | `verifyAppCheck` · `requireAuth` · `billingLimiter` | Generates TallySale merchant portal SSO link |
| `POST` | `/api/tallysale/verify-payment` | `verifyAppCheck` · `requireAuth` · `billingLimiter` | Verifies invoice settlement; requires positive upstream PGW confirmation before Pro activation |
| `ALL` | `/api/tallysale/webhook`, `/callback`, `/return` | HMAC-SHA256 · `webhookLimiter` | Receives real-time TallySale payment notifications |
| `GET` | `/api/tallysale/webhook-logs` | `requireAdmin` · `adminLimiter` | Audits verified/rejected webhook payloads |
| `GET` | `/api/admin/users` | `requireAdmin` · `adminLimiter` | Lists registered users, tiers, roles, and credit usage |
| `POST` | `/api/admin/create-user`, `update-user`, `delete-user` | `requireAdmin` · `adminLimiter` | Manages user accounts, roles (`admin`/`user`), tiers, and credit overrides |
| `GET` | `/api/admin/payment-requests` | `requireAdmin` · `adminLimiter` | Lists all upgrade requests & token usage telemetry (`metricsSummary`) |
| `POST` | `/api/admin/approve-payment` | `requireAdmin` · `adminLimiter` | Approves payment request and activates Pro tier |
| `POST` | `/api/admin/system-config` | `requireAdmin` · `adminLimiter` | Updates AI model, quotas, and rate-limit settings in Firestore & refreshes in-memory server cache immediately |
| `GET` | `*all` (Production) | Public | Serves `dist/index.html` for Vue SPA client-side routing (`/`, `/app`, `/marketplace`, `/changelog`, `/admin`, `/dictionary`, `/learn-dbml`, `/privacy-policy`, `/terms-of-service`) |

---

## 5. AI Engine Model & Credit Rate Matrix

Configured dynamically in Firestore (`system/config`) via the Admin Control Center and metered server-side in `server.js`:

| Model ID | Display Name | Input / 1M Tokens | Output / 1M Tokens | Credit Multiplier | API Tier Requirement |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `gemini-3.1-flash-lite` | Gemini 3.1 Flash Lite | `$0.0375` | `$0.15` | `0.5x` | Free or Paid API Key |
| `gemini-3.8-flash` *(Default)* | Gemini 3.8 Flash | `$0.075` | `$0.30` | `1.0x` | Free or Paid API Key |
| `gemini-2.5-flash` | Gemini 2.5 Flash | `$0.075` | `$0.30` | `1.0x` | Free or Paid API Key |
| `gemini-4-argon` | Gemini 4 Argon | `$0.15` | `$0.60` | `2.0x` | **Paid Billing API Key Required** |
| `gemini-3.1-pro-preview` | Gemini 3.1 Pro Preview | `$1.25` | `$5.00` | `5.0x` | **Paid Billing API Key Required** |
| `gemini-2.5-pro` | Gemini 2.5 Pro | `$1.25` | `$5.00` | `5.0x` | **Paid Billing API Key Required** |

---

## 6. Cloud Firestore Data & Security Architecture (`firestore.rules`)

- **Firebase Project ID**: `dbmaps-13772`
- **Named Firestore Database**: Configured in `firebase-applet-config.json` (`firestoreDatabaseId`)
- **Admin Privilege (`isAdmin()`)**: Root superadmin email (`aungkyawminn.aya@gmail.com`), custom token `admin == true`, or `users/{uid}.role == 'admin'`.

| Collection | Access Policy Summary |
| :--- | :--- |
| `projects/{projectId}` | Isolated by `ownerUid` / `ownerEmail`; supports `public`, `password`, and `restricted` (`allowedEmails`) collaboration modes without allowing collaborators to steal ownership. |
| `user_settings/{userId}` | Strict owner or admin read/write for database folders and workspace preferences. |
| `users/{userId}` | Profile, tier, role, and credit balance. Admin/server-managed writes (strictly locked down in Step 2 `firestore.rules.strict`). |
| `system/{configId}` | Active AI model, credit quotas, and `rateLimits` policy. Admin/server-only writes. |
| `rate_limits/{bucketId}` | Optional async multi-instance burst-convergence counters. Schema-bounded (`isValidRateLimitBucket`); client writes fully denied in `firestore.rules.strict`. |
| `usage_logs/{logId}` | Per-request AI token & USD cost logs. Scoped to user or admin; server-only writes in `firestore.rules.strict`. |
| `payment_requests/{requestId}` | TallySale invoices and upgrade requests. Scoped to owner or admin. |
| `marketplace_templates/{templateId}` | Public catalog reads; `isValidId()` path check; authenticated publish; owner/admin edits + atomic `+1` `clonesCount` guard. |
| `published_dictionaries/{dictionaryId}` | Public read-only data dictionary snapshots; `isValidId()` path check; owner/admin edits + atomic `+1` `views` guard. |
| `rooms/{roomId}/presence/{sessionId}` | Live collaborative editing presence state with `isValidId()` validation and visibility-aware 15s heartbeat. |
| `issues/{issueId}` | Public changelog/issue tracker reads; `isValidId()` path check; authenticated submissions; atomic `+1` `votes` guard. |

---

## 7. Production Environment Variables (`.env`)

Never commit real secrets to version control. Configure via Cloud Run Secret Manager / Environment Variables or `/var/www/dbmaps/.env` (`chmod 600`):

```ini
NODE_ENV=production
PORT=3000
APP_URL=https://dbmaps.app

# Server-Side Gemini AI (Link to Paid Google Cloud Billing for Argon/Pro models)
GEMINI_API_KEY=your_server_side_gemini_api_key
GEMINI_MODEL=gemini-3.8-flash

# Root Superadmin Account
ADMIN_EMAIL=aungkyawminn.aya@gmail.com

# TallySale / AYA Pay Payment Gateway
TALLYSALE_API_KEY=your_tallysale_api_key
TALLYSALE_API_SECRET=your_tallysale_api_secret
TALLYSALE_PAYMENT_URL=https://api.tallysale.com
TALLYSALE_PORTAL_URL=https://tallysale.com

# Firebase & Analytics
FIREBASE_API_KEY=optional_fallback_if_not_in_firebase_applet_config
VITE_FIREBASE_AUTH_DOMAIN=dbmaps.app
VITE_ENABLE_UPGRADE_CREDITS=true
VITE_GA_MEASUREMENT_ID=G-31PW33MP6B

# Optional Production Hardening Flags (Safe defaults: false / blank during Step 1)
REQUIRE_FIREBASE_ADMIN=false
VITE_RECAPTCHA_SITE_KEY=
ENFORCE_API_APP_CHECK=false
```

> **Note on `VITE_FIREBASE_AUTH_DOMAIN`**: Provide the bare hostname (`dbmaps.app`) without `https://`. When accessed from `dbmaps.app`, `src/firebase.js` also applies this automatically.
> **Note on Hardening Flags**: All three flags above are optional during Step 1. Set `REQUIRE_FIREBASE_ADMIN=true` only after Step 1 confirms `"firestoreDriver": "admin-sdk"`, and set `VITE_RECAPTCHA_SITE_KEY` when enabling Step 3 Firebase App Check (see Section 10).

---

## 8. Mandatory Console Configuration for `dbmaps.app`

To ensure seamless Google Sign-In via the first-party `/__/auth/handler` proxy and automated payments:

1. **Firebase Console → Authentication → Settings → Authorized Domains**:
   - Add `dbmaps.app`
2. **Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Web Client**:
   - Add Authorized JavaScript Origin: `https://dbmaps.app`
   - Add Authorized Redirect URI: `https://dbmaps.app/__/auth/handler`
3. **Firebase Firestore Rules**:
   - Deploy `firestore.rules` via `firebase deploy --only firestore:rules` whenever rule changes occur.
4. **TallySale Merchant Portal**:
   - Set Webhook Endpoint: `https://dbmaps.app/api/tallysale/webhook` (`POST`, HMAC-SHA256 headers: `x-app-key`, `x-timestamp`, `x-signature`).

---

## 9. Build, Deploy & Verification Checklist

### Standard Production Build & Start
```bash
npm ci
npm run build        # Compiles Vue 3 + Tailwind CSS SPA into /dist
NODE_ENV=production npm start
```

> For complete step-by-step Debian 11/12 VPS setup (dedicated `dbmaps` system user, PM2 `ecosystem.config.cjs`, Nginx config, Certbot SSL, UFW, Fail2ban, and zero-downtime `deploy.sh`), refer to [`DEPLOYMENT_GUIDE.md`](./DEPLOYMENT_GUIDE.md).

### Post-Deployment Verification Matrix

| Check | Command / Verification | Expected Output |
| :--- | :--- | :--- |
| **Health Endpoint** | `curl -s https://dbmaps.app/api/health` | `{"status":"ok","hasGeminiKey":true,"firestoreConnected":true,...}` |
| **First-Party Auth Proxy** | `curl -I https://dbmaps.app/__/auth/handler` | `HTTP/2 200` (proxied from Firebase Auth without hitting `*.firebaseapp.com` directly) |
| **Admin Route Protection** | `curl -i https://dbmaps.app/api/admin/users` | `HTTP 401 Unauthorized` |
| **Webhook Signature Guard** | `curl -i -X POST https://dbmaps.app/api/tallysale/webhook` | `HTTP 401` (rejects unsigned payloads) |
| **SPA Deep-Link Routing** | Visit `https://dbmaps.app/marketplace` & `/changelog` | Loads Vue SPA cleanly with `200 OK` |
| **Google SSO Login (No VPN)** | Sign in on `https://dbmaps.app` | Popup loads `dbmaps.app/__/auth/handler` and completes cleanly |

---

## 10. Zero-Downtime Production Hardening Runbook (Admin SDK + Strict Rules + App Check)

Follow this **two-step zero-downtime sequence** so live traffic on `dbmaps.app` never experiences a permission outage during cutover.

### Step 1: Grant Least-Privilege IAM & Deploy Server + Client

1. **Grant `roles/datastore.user` (never Owner or Editor) to your Cloud Run runtime service account** on project `dbmaps-13772`:
   ```bash
   gcloud projects add-iam-policy-binding dbmaps-13772 \
     --member="serviceAccount:<YOUR_CLOUD_RUN_SERVICE_ACCOUNT_EMAIL>" \
     --role="roles/datastore.user"
   ```
   *(Optional — AI Studio preview testing only: grant `roles/datastore.user` to `ais-sandbox@ais-asia-southeast1-4beef8a38b.iam.gserviceaccount.com`. Note that this preview service account is shared across your AI Studio preview apps, covers all Firestore databases in `dbmaps-13772`, does not cover published Cloud Run services, and can be revoked anytime in IAM.)*

2. **Deploy the updated Express backend & Vue frontend** (keeping the existing `firestore.rules` active during Step 1):
   - No service account JSON key files are needed — `serverFirebase.js` authenticates automatically using Cloud Run's **Application Default Credentials (ADC)** against database `ai-studio-databaseschemade-873ae683-0972-4af0-b9fb-22741040f306`.
   - ID tokens are verified locally via Firebase Admin Auth `verifyIdToken()` (<1ms, zero IAM required).

3. **Verify Step 1 Live Before Tightening Rules**:
   ```bash
   curl -s https://dbmaps.app/api/health
   # Confirm: "firestoreDriver": "admin-sdk", "tokenVerifier": "admin-jwt"
   ```
   Also open **Admin Console → System Config** on `https://dbmaps.app/admin` and confirm the **Security Runtime Status** card shows **Firebase Admin SDK (ADC)** and **Local Admin SDK JWT**, then run one quick AI prompt and save System Config to confirm writes succeed.

### Step 2: Promote Strict Firestore Rules & Lock Admin Mode

Once Step 1 is confirmed healthy in production:

1. **Promote `firestore.rules.strict` and deploy rules** (removes all `!isSignedIn()` read/write fallbacks from `users`, `payment_requests`, `usage_logs`, `system`, and `rate_limits`):
   ```bash
   cp firestore.rules.strict firestore.rules
   firebase deploy --only firestore:rules --project dbmaps-13772
   ```
2. **Enable strict fail-closed Admin SDK mode on Cloud Run**:
   Set environment variable `REQUIRE_FIREBASE_ADMIN=true` on your Cloud Run service so it never falls back to the client Web SDK.

### Step 3: Firebase App Check (reCAPTCHA v3 — Monitor First, Then Enforce)

1. In **Google reCAPTCHA Admin Console**, create a **reCAPTCHA v3** site key for `dbmaps.app`.
2. In **Firebase Console → App Check → Apps**, register your web app with the reCAPTCHA v3 secret key (leave **Cloud Firestore** and **Authentication** in **Unenforced / Monitor** mode initially).
3. Add the public site key to your deployment (`VITE_RECAPTCHA_SITE_KEY=<site-key>` or `recaptchaSiteKey` in `firebase-applet-config.json`) and redeploy the frontend.
4. Monitor **Firebase Console → App Check → Metrics** for 24–72 hours. Once legitimate verified traffic reaches ~99%+, enable **Enforce** on Cloud Firestore (and optionally set `ENFORCE_API_APP_CHECK=true` on Cloud Run to require verified App Check headers on `/api/generate-schema` and `/api/tallysale/*`).

