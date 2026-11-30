# `dbmaps` — Post-Migration & Security Rollout To-Do (`TODO.md`)

> **Current Status (`v1.7.0`)**: All code for **Multi-Layer Rate Limiting**, **Firebase Admin SDK (ADC + Local JWT)**, **Staged Strict Firestore Rules (`firestore.rules.strict`)**, and **Firebase App Check (reCAPTCHA v3)** is already implemented and verified.  
> **Not Done Yet**: Cloud IAM binding, Cloud Run production deployment of `v1.7.0`, Step 2 strict rules promotion, and reCAPTCHA v3 / App Check registration.  
> Follow these checkboxes in order after importing this repo into your new AI Studio app.

---

## Phase 0 — Move Repository Into Your New AI Studio App

- [ ] **Push latest repo to GitHub** and import it into your new AI Studio app.
- [ ] **Keep `firebase-applet-config.json` untouched** so the new workspace stays connected to project `dbmaps-13772` and named DB `ai-studio-databaseschemade-873ae683-0972-4af0-b9fb-22741040f306` *(do NOT provision a new blank database over it)*.
- [ ] **Add your environment secrets** in the new workspace's **Settings → Environment Variables**:
  - `GEMINI_API_KEY` *(Paid billing key if using `gemini-4-argon` or Pro models)*
  - `TALLYSALE_API_KEY`
  - `TALLYSALE_API_SECRET`
  - `ADMIN_EMAIL=aungkyawminn.aya@gmail.com`
- [ ] **Leave these 4 hardening variables at safe defaults for now** (you will enable them in Phases 2 & 3):
  - `REQUIRE_FIREBASE_ADMIN=false`
  - `ENFORCE_API_APP_CHECK=false`
  - `VITE_RECAPTCHA_SITE_KEY=` *(leave blank until Phase 3)*
  - `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=` *(leave blank in production)*
- [ ] **Send this first prompt to the AI agent in your new app**:
  > *"Read `AGENTS.md`, `TODO.md`, and `PROD_DEPLOY.md` first so you have full context on our production setup and pending security rollout before making any changes."*

---

## Phase 1 (Step 1) — Activate Firebase Admin SDK on Cloud Run (`dbmaps.app`)

> **Goal**: Switch server-side Firestore writes to Firebase Admin SDK via IAM/ADC with **zero downtime** while keeping current `firestore.rules` active during cutover.

- [ ] **Find your Cloud Run runtime service account email**:
  - Open Google Cloud Console → **Cloud Run** → select your `dbmaps` service → **Security** tab → copy the **Service Account** email.
- [ ] **Grant least-privilege IAM role `roles/datastore.user`** *(never Owner or Editor)* on project `dbmaps-13772`:
  - Via Console: [IAM & Admin (`dbmaps-13772`)](https://console.cloud.google.com/iam-admin/iam?project=dbmaps-13772) → **Grant Access** → paste the Cloud Run service account → Role: **Cloud Datastore User** (`roles/datastore.user`) → **Save**.
  - Or via CLI:
    ```bash
    gcloud projects add-iam-policy-binding dbmaps-13772 \
      --member="serviceAccount:<YOUR_CLOUD_RUN_SERVICE_ACCOUNT_EMAIL>" \
      --role="roles/datastore.user"
    ```
  - *(Optional — only if you also want Admin SDK writes inside the new AI Studio preview container: ask the new AI agent to look up the new preview service account email and grant `roles/datastore.user` to it too.)*
- [ ] **Deploy `v1.7.0` to Cloud Run** (`dbmaps.app`).
- [ ] **Verify Step 1 is live and healthy**:
  - Run `curl -s https://dbmaps.app/api/health` and confirm:
    - `"firestoreDriver": "admin-sdk"`
    - `"tokenVerifier": "admin-jwt"`
    - `"rateLimitingEnabled": true`
  - Open `https://dbmaps.app/admin` → **System Config** → verify **Security Runtime Status** shows **Firebase Admin SDK (ADC)** and **Local Admin SDK JWT**.
  - Run a quick live smoke test: send 1 Presto AI prompt and click **Save System Config** in Admin Console to confirm Admin SDK writes succeed.

---

## Phase 2 (Step 2) — Promote Strict Firestore Rules & Lock Admin Mode

> **CRITICAL**: Do **NOT** run Phase 2 until Phase 1 confirms `"firestoreDriver": "admin-sdk"` in production!

- [ ] **Promote `firestore.rules.strict` → `firestore.rules` and deploy** *(removes all `!isSignedIn()` read/write fallbacks from `users`, `payment_requests`, `usage_logs`, `system`, and `rate_limits`)*:
  - **Option A (Let AI Agent do it)**: In your new AI Studio app, simply tell the agent: *"Phase 1 is verified live—please promote `firestore.rules.strict` to `firestore.rules` and deploy it."*
  - **Option B (Run locally via Firebase CLI)**:
    ```bash
    cp firestore.rules.strict firestore.rules
    firebase deploy --only firestore:rules --project dbmaps-13772
    ```
- [ ] **Enforce strict Admin SDK mode on Cloud Run**:
  - Update your Cloud Run service environment variable to `REQUIRE_FIREBASE_ADMIN=true` so the backend never falls back to the Web SDK.
- [ ] **Verify live app**: Refresh `https://dbmaps.app`, verify login, Presto AI, Admin Console, Marketplace cloning, and published Data Dictionary views all work with zero errors.

---

## Phase 3 (Step 3) — Configure Firebase App Check (reCAPTCHA v3 · Monitor First)

> **Goal**: Protect public Firestore collections (`rooms`, `marketplace_templates`, `published_dictionaries`, `issues`) and Express APIs against bots without blocking legitimate users (including Myanmar ISP routes without VPN).

- [ ] **Create a reCAPTCHA v3 key pair**:
  - Go to [Google reCAPTCHA Admin](https://www.google.com/recaptcha/admin/create).
  - Label: `dbmaps.app` · Type: **Score based (v3)** · Domains: `dbmaps.app` *(plus any preview/staging domain if desired)* → **Submit**.
  - Copy both the **Site Key** (public) and **Secret Key** (private).
- [ ] **Register the Secret Key in Firebase Console (Monitor Mode First)**:
  - Open [Firebase Console → App Check (`dbmaps-13772`)](https://console.firebase.google.com/project/dbmaps-13772/appcheck) → **Apps** → select the `dbmaps` web app → **reCAPTCHA v3** → paste the **Secret Key** → **Save**.
  - **Leave Cloud Firestore and Authentication UNENFORCED (Monitor mode)** at first!
- [ ] **Wire the public Site Key into your app & redeploy**:
  - Set `VITE_RECAPTCHA_SITE_KEY=<YOUR_PUBLIC_SITE_KEY>` in Cloud Run / build environment *(or share only the public Site Key with your AI agent to add to `firebase-applet-config.json`)* and deploy.
- [ ] **Verify token delivery in Admin Console**:
  - Open `https://dbmaps.app/admin` → **System Config** → confirm **Security Runtime Status** shows **Firebase App Check: Configured (reCAPTCHA v3 · Monitor-only)** and verify the verified counter increments when using the app.
- [ ] **Observe metrics for 24–72 hours**:
  - Check **Firebase Console → App Check → Metrics** (and test on Myanmar ISP without VPN to confirm reCAPTCHA loads smoothly; client already has a 1.5s fail-open cap).
- [ ] **Switch to Enforce (once verified traffic is ~99%+)**:
  - In **Firebase Console → App Check → APIs**, click **Enforce** on **Cloud Firestore** (and optionally **Authentication**).
  - *(Optional)* Set `ENFORCE_API_APP_CHECK=true` on Cloud Run to require valid `X-Firebase-AppCheck` headers on `/api/generate-schema` and `/api/tallysale/*`.

---

## Phase 4 (Optional) — Ongoing Operations & Tuning

- [ ] **Tune Rate Limits Live in Admin Console**: Visit `https://dbmaps.app/admin` → **System Config** → **Rate Limiting & Abuse Protection** to adjust per-minute caps anytime with zero redeploy.
- [ ] **Firestore TTL for `rate_limits`** *(only needed if you turn ON "Async Multi-Instance Firestore Sync" in Admin Console)*:
  - In Firebase Console → Firestore → **Time-to-live (TTL)** policies, add a TTL policy on collection `rate_limits`, field `expiresAt` so expired rate-limit buckets are automatically cleaned up.
- [ ] **Revoke old preview IAM grant (if you ever granted one)**: If you granted `roles/datastore.user` to an old AI Studio preview service account, remove it in IAM once you finish migrating to the new app.
