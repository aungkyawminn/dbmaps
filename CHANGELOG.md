# CHANGELOG

All notable changes, bug fixes, and architectural improvements to `dbmaps` are documented in this file.
This changelog is also visible in-app at [`/changelog`](/changelog) alongside the integrated community issue tracker.

---

## [v1.7.0] - 2026-11-29

### Added
- **Multi-Layer Rate Limiting & Admin Configuration UI (`server.js`, `AdminPage.vue`, `AdminDashboardModal.vue`, `schemaStore.js`)**:
  - Implemented 0ms in-memory rate-limiting middleware backed by Firestore-persisted configuration (`system/config.rateLimits`), bounded RAM buckets (`MAX_RATE_LIMIT_BUCKETS = 10,000` with 60s expiry sweeps), optional non-blocking async multi-instance Cloud Run convergence (`rate_limits`), and standard `RateLimit-*` / `Retry-After` response headers.
  - Added tiered per-endpoint policies covering Presto AI (`aiFreePerMin`, `aiProPerMin`, `aiIpBurstPerMin`), Billing (`billingPerMin`), Webhooks (`webhookPerMin`), Admin (`adminPerMin`), Auth Proxy (`authProxyPerMin`), and General API (`generalApiPerMin`).
  - Added a live **Rate Limiting & Abuse Protection** settings card in Admin Console (System Config) with a master kill switch, multi-instance sync toggle, window/cache TTL tuning, live server bucket telemetry, and Reset Defaults.
  - Added reactive HTTP `429` countdown banners in `PrestoAgentPanel.vue`, `AiGenModal.vue`, and `BillingModal.vue` (preserving typed prompts), visibility-aware 15s presence heartbeats, 800ms direct-sync coalescing, and per-session clone/upvote deduplication.
- **Firebase Admin SDK Migration (`serverFirebase.js`, `server.js`)**:
  - Introduced a unified server-side Firebase Admin SDK adapter using Application Default Credentials (ADC — zero static service account key files) against the named Firestore database, with a zero-downtime Step 1 Web SDK fallback until IAM (`roles/datastore.user`) is granted and an opt-in `REQUIRE_FIREBASE_ADMIN=true` strict mode.
  - Upgraded Firebase ID token verification from Identity Toolkit REST calls to local cryptographic `verifyIdToken()` (<1ms, zero network hop, zero IAM required).
  - Added read-only **Security Runtime Status** visibility inside Admin Console showing live Firestore server driver, ID token verifier mode, and App Check status.
- **Firebase App Check Integration (`src/firebase.js`, `serverFirebase.js`, `schemaStore.js`)**:
  - Integrated `ReCaptchaV3Provider` with auto-refresh in monitor-first mode (safe no-op until `VITE_RECAPTCHA_SITE_KEY` is configured), fail-open `X-Firebase-AppCheck` header forwarding, and optional server-side token monitoring (`ENFORCE_API_APP_CHECK`).
- **Zero-Downtime Step 2 Strict Rules & Deployment Runbook (`firestore.rules.strict`, `PROD_DEPLOY.md`)**:
  - Hardened live `firestore.rules` with atomic `+1` counter guards (`views`, `clonesCount`, `votes`), `isValidId()` path validation, and schema-bounded `rate_limits` rules.
  - Prepared `firestore.rules.strict` removing all `!isSignedIn()` read/write fallbacks on `users`, `payment_requests`, `usage_logs`, `system`, and `rate_limits` for zero-downtime Step 2 promotion once Admin SDK IAM is verified live.

### Security & Fixes
- Switched Express IP extraction to trusted `req.ip` (`app.set('trust proxy', 1)`) instead of raw left-most `X-Forwarded-For` to prevent IP-spoofing rate-limit bypasses.
- Required strict `requireAuth` on `/api/generate-schema` and `/api/tallysale/*`, removed untrusted client `_config` overrides, enforced confirmed upstream gateway approval before Pro tier activation in `/api/tallysale/verify-payment`, and waited for Firebase auth restoration on AYA PGW redirect callbacks (`App.vue`).
- Strictly bound `/api/user-profile` and `/api/user-profile/complete-tour` Firestore access to verified JWT identity and scoped rate-limit/security runtime telemetry on `/api/system-config` strictly to authenticated admins.

---

## [v1.6.0] - 2026-11-09

### Added
- **Interactive Presto AI Sidebar Agent (`PrestoAgentPanel.vue`, `Sidebar.vue`)**: Upgraded Presto AI from a standalone popup modal into a persistent, conversational AI Database Architect Agent docked directly in the Left Sidebar (`Presto AI` tab).
  - **Three Operation Modes**:
    - **New (`new`)**: Designs a brand-new database schema project from natural language prompts.
    - **Extend (`extend`)**: Adds new tables, columns, and relationships to the currently active diagram while preserving existing tables.
    - **Fix / Edit (`fix`)**: Inspects the active diagram's tables, columns, and relationships to repair missing foreign keys, normalize tables, add audit timestamps, or refactor column data types.
  - **Interactive Proposal & Approval Stage**: Every response from Presto Agent presents an interactive Proposal Card with status badges (`Awaiting Approval`, `Approved & Applied`, `Discarded`), bulleted architectural change summaries (`changesSummary`), an expandable Table & Column Inspector (`PK`/`FK` badges and SQL types), and explicit **Approve & Apply** / **Discard** actions so no changes touch the active diagram without user approval.
  - **Context-Aware Conversation History & Starter Prompts**: Maintains multi-turn conversation context and provides mode-specific quick starter prompts for New, Extend, and Fix/Edit workflows.
- **Admin Console User Role Management (`AdminPage.vue`, `AdminDashboardModal.vue`, `firestore.rules`)**:
  - Added interactive Role dropdowns (`User` / `Admin`) in the User Management table and quick **Make Admin** / **Revoke Admin** action buttons.
  - Protected the root superadmin account (`aungkyawminn.aya@gmail.com`) from accidental demotion.
  - Updated and deployed `firestore.rules` (`isAdmin()`) so users promoted to `role == 'admin'` in `users/{uid}` are granted full administrator permissions across Firestore collections.
- **First-Party Firebase Auth Reverse Proxy (`server.js`, `src/firebase.js`)**:
  - Added a server-side reverse proxy for `/__/auth/*` and `/__/firebase/*` that forwards authentication helper requests from the custom domain (`dbmaps.app`) to Firebase Auth (`dbmaps-13772.firebaseapp.com`).
  - Added dynamic `authDomain` detection in `src/firebase.js` (and `VITE_FIREBASE_AUTH_DOMAIN` support) so users on `dbmaps.app` authenticate via `https://dbmaps.app/__/auth/handler`, bypassing regional ISP blocks on `*.firebaseapp.com` (such as `ERR_QUIC_PROTOCOL_ERROR` in Myanmar) without requiring a VPN.

---

## [v1.5.2] - 2026-10-17

### Fixed
- **False "Collaboration Access Restricted" Popup on New AI Schema Creation (`iss-112`)**:
  - Coordinated initial Firestore document creation (`setDoc`) and verification in `applyAiGeneratedSchema` **before** calling `selectProject(newProjId)` to start the real-time `onSnapshot` subscription.
  - Eliminated the race condition where subscribing to a not-yet-written restricted project triggered a premature `permission-denied` error for regular users, showed the restriction modal, and switched away from the newly generated project.
  - Added explicit save verification so genuine Firestore write errors surface an accurate `Save Failed` toast while successful creation immediately selects the new project, places it first in Databases, and fits the diagram to the canvas.

---

## [v1.5.1] - 2026-10-16

### Fixed
- **AI-Generated Relationship Endpoint Cardinality & PK/FK Synchronization (`iss-111`)**:
  - Fixed reversed `1` / `N` relationship endpoint labels in newly generated AI schemas by normalizing child-to-parent foreign key references (`fromTable.fromColumn > toTable.toColumn`) to canonical `N:1` cardinality (`>` / `>?`), matching the manual DBML parser's internal format while preserving `1:1` and `N:M` semantics.
  - Normalized AI-generated primary key (`pk` / `isPk`) and foreign key (`fk` / `isFk`) flags across tables and relationship endpoints (`normalizeTableKeys`), ensuring PK/FK badges on table cards, immediate DBML code generation, and multi-dialect SQL DDL exports stay synchronized after save and reload.

---

## [v1.5.0] - 2026-10-14

### Added
- **Academic & High-Definition Diagram Exporter (`iss-110`)**: Added complete export system for downloading schema diagrams as HD versions of JPG, PNG, PDF, and SVG for Computer Science students and researchers.
  - **HD PNG (.png)**: Lossless raster with customizable scale multiplier (1x standard 1080p, 2x Retina 300 DPI for academic papers, 3x Ultra-HD 4K). Supports transparent or solid paper white background.
  - **HD JPG (.jpg)**: High-resolution compressed image with clean background, optimal for student portals and coursework submissions with upload size limits.
  - **Vector SVG (.svg)**: Pure vector XML with exact bezier/orthogonal foreign key paths, cardinality badges, table entity cards, and embedded fonts. Never pixelates at any print scale or zoom level.
  - **Academic PDF (.pdf)**: Publication-ready formal report formatted for A4 or US Letter paper with Landscape or Portrait orientation, centered high-res diagram, title, and metadata header.
  - **Academic Report Header Banner**: Optional customizable banner displaying Project Title, SQL Dialect, Generation Date, Table and Relationship metrics, and custom Course / Author note (e.g. "CS401 Database Systems - Final Project ERD").
  - **Copy Image to Clipboard**: Direct one-click PNG copy to clipboard for immediate pasting into Microsoft Word, Google Docs, Overleaf LaTeX, and PowerPoint slides.
  - **Unified Export Center Modal**: Redesigned `ExportModal` with segmented navigation between "Visual Diagram (HD)" and "SQL & DBML Scripts", live interactive SVG preview, dimensions calculator, and quick-download pills.
  - **Canvas & Navbar Shortcuts**: Added "Export Diagram" button on the canvas top toolbar and direct link under Navbar "Import & Export" menu.

---

## [v1.4.6] - 2026-10-14

### Fixed
- **Google SSO Popup Concurrency & Cancelled-Popup Error (`iss-109`)**: Resolved `Google Auth Error: FirebaseError: Firebase: Error (auth/cancelled-popup-request)` when clicking Google sign in.
  - Implemented module-level concurrency locking (`isAuthOperationInProgress`) and reactive `state.isLoggingIn` state across the application.
  - Added disabled states and interactive loading spinners to "Sign In with Google" buttons in `AuthModal`, `Navbar`, `LandingPage`, `AiGenModal`, and `ChangelogPage`, preventing rapid multi-clicks or double-clicks from spawning concurrent popups.
  - Suppressed non-fatal popup cancellations (`auth/cancelled-popup-request`, `auth/popup-closed-by-user`, `auth/user-cancelled`) from logging console errors or displaying intrusive error toasts.
  - Removed premature `syncActiveProjectToFirestore()` call from `loginWithGoogle()`, allowing `onAuthStateChanged` to cleanly initialize and subscribe to user cloud projects without race conditions.
  - Wrapped Firestore write error reporting in `syncActiveProjectToFirestore` to avoid unhandled rejection popups.

---

## [v1.4.5] - 2026-10-14

### Fixed
- **Post-Login Firestore Write Permission Error on `projects/proj-1` (`iss-108`)**: Resolved `Firestore Error: {"error":"Missing or insufficient permissions...","operationType":"write","path":"projects/proj-1"}` when users sign in via Google SSO.
  - Added `isSampleProjectId()` helper to guard built-in static templates (`proj-1`, `proj-2`). Pristine sample schemas are preserved locally in browser memory and are never written to Firestore under static IDs.
  - Implemented Copy-on-Write auto-forking: when an authenticated developer edits a sample blueprint, the system automatically forks it into a fresh, unique user-owned project ID (`proj-xxx`) with their own `ownerUid`, ensuring clean document isolation and zero permission conflicts.
  - Fixed active project watcher transition flush: switching from a guest sample project to the user's authenticated cloud database no longer triggers an auto-sync write on the old sample schema ID.
  - Pruned sample templates when loading authenticated cloud projects in `subscribeToFirestoreProjects` to maintain strict workspace isolation.

---

## [v1.4.4] - 2026-10-11

### Fixed
- **Sign Out ReferenceError (`iss-107`)**: Fixed unhandled exception `"Sign Out Error: stopPresenceTracking is not defined"` when signing out of Google SSO. Declared and exported `stopPresenceTracking()` in `src/stores/schemaStore.js` to ensure clean disconnection from live rooms, unbinding of active presence records, and immediate rollback to guest mode.
- **Firestore Permission Rejections on Guest Sync (`iss-106`)**: Fixed `Firestore Error: {"error":"Missing or insufficient permissions...","operationType":"write","path":"projects/proj-1"}`. `syncActiveProjectToFirestore` now checks for guest / unauthenticated status before attempting Firestore writes, safely caching changes to browser `localStorage` and preventing security rule violations.
- **Vite Client HMR WebSocket Transport (`iss-105`)**: Resolved uncaught WebSocket connection errors (`createWebSocketModuleRunnerTransport/connect/@vite/client:454:22`) within Google Cloud preview container reverse proxies. Set `hmr: false` in `server.js` and `vite.config.ts`, and added global error suppression in `index.html` to silence benign connection drops in iframe sandboxes.

---

## [v1.4.3] - 2026-09-25

### Added & Improved
- **Sidebar Quick-Filter Ergonomics (`iss-104`)**: Redesigned database filter elements to compact micro-pills (<24px height), recovering over 80% vertical canvas real estate for tables.
- **Search Clear Triggers**: Added one-click [X] clear buttons to database Explorer and Table field search inputs.
- **Automated Folder Expansion**: Selecting a database filter pill automatically expands the corresponding folder accordion.

---

## [v1.4.2] - 2026-09-24

### Fixed & Added
- **Accidental Drag Initiation on Click (`iss-103`)**: Replaced root container draggable handlers with dedicated `GripVertical` drag handles to prevent accidental dimming lockups when expanding or collapsing database folders.
- **Cross-Database Schema Migration (`iss-102`)**: Added drag-and-drop support for moving schema cards between different database groups and reordering schemas within the same group.
- **Global Event Bus Cleanup**: Added Escape key and mouseup listeners to abort dragged states cleanly.

---

## [v1.4.1] - 2026-09-24

### Fixed
- **Filter Scroll Accessibility (`iss-101`)**: Resolved quick filter pill truncation on standard desktop mouse setups with improved flex-wrapping.

---

## [v1.4.0] - 2026-09-20

### Added
- **Hierarchical Multi-Database Groups & Cluster Management**: Expanded workspace organization from flat project lists to multi-database hierarchical clusters with inline renaming (`Enter` to save, `Esc` to cancel) and safe deletion fallback (re-homing contained schemas to the primary database cluster).

---

## [v1.3.0] - 2026-09-15

### Added
- **Bidirectional DBML / Canvas Sync & Nullable Cardinality Syntax (`iss-100`)**: Added real-time two-way synchronization between visual ERD canvas nodes and the CodeMirror 6 DBML editor, with support for `1:1`, `N:1`, and `N:M` cardinality connectors and nullable foreign key operators (`>?`).

---

## [v1.2.0] - 2026-09-05

### Added
- **Cloud Firestore Real-Time Collaboration & Guest State Fallback**: Added multi-user presence tracking, granular sharing permissions (Public, Password-protected, Restricted by email), version history snapshots, and automatic migration of local guest schemas upon Google SSO sign-in.

---

## [v1.1.0] - 2026-08-25

### Added
- **Multi-Dialect SQL DDL Importer & Living Data Dictionary**: Added client-side AST SQL parser for importing `CREATE TABLE` & `ALTER TABLE` scripts (PostgreSQL, MySQL, SQLite, SQL Server) and publishable read-only `dbdictionary` documentation views.

---

## [v1.0.0] - 2026-08-10

### Initial Launch
- Visual infinite pan/zoom canvas, CodeMirror 6 DBML editor, Presto AI Schema Assistant powered by Gemini, multi-dialect support (PostgreSQL, MySQL, SQLite, SQL Server, Snowflake), and Schema Marketplace.

