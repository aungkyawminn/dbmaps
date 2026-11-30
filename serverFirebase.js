import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initializeApp as initializeAdminApp, getApps as getAdminApps, getApp as getAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getAppCheck as getAdminAppCheck } from 'firebase-admin/app-check';
import { initializeApp as initializeWebApp, getApps as getWebApps, getApp as getWebApp } from 'firebase/app';
import {
  getFirestore as getLiteFirestore,
  doc as liteDoc,
  getDoc as liteGetDoc,
  setDoc as liteSetDoc,
  updateDoc as liteUpdateDoc,
  deleteDoc as liteDeleteDoc,
  collection as liteCollection,
  getDocs as liteGetDocs,
  query as liteQuery,
  where as liteWhere,
  orderBy as liteOrderBy,
  limit as liteLimit
} from 'firebase/firestore/lite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase project configuration from firebase-applet-config.json
let serverFirebaseConfig = null;
try {
  const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(firebaseConfigPath)) {
    serverFirebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
  }
} catch (err) {
  console.warn('[ServerFirebase] Failed to read firebase-applet-config.json:', err.message);
}

const projectId = serverFirebaseConfig?.projectId || process.env.GOOGLE_CLOUD_PROJECT || '';
const rawDatabaseId = serverFirebaseConfig?.firestoreDatabaseId || '';
const hasNamedDatabase = Boolean(rawDatabaseId && rawDatabaseId !== '(default)');
const requireAdminSdk = String(process.env.REQUIRE_FIREBASE_ADMIN || '').toLowerCase().trim() === 'true';
const enforceApiAppCheck = String(process.env.ENFORCE_API_APP_CHECK || '').toLowerCase().trim() === 'true';

let adminApp = null;
let adminDb = null;
let adminAuth = null;
let adminAppCheck = null;
let liteDb = null;

// Active runtime state
let activeFirestoreDriver = 'none'; // 'admin-sdk' | 'web-sdk-fallback' | 'none'
let adminProbeCompleted = false;
let adminProbeError = null;

const appCheckStats = {
  verified: 0,
  missing: 0,
  invalid: 0
};

// 1. Initialize Firebase Admin SDK with Application Default Credentials (ADC — zero static key files)
if (projectId && projectId !== 'remixed-project-id') {
  try {
    adminApp = getAdminApps().length > 0
      ? getAdminApp()
      : initializeAdminApp({ projectId });

    adminAuth = getAdminAuth(adminApp);
    adminAppCheck = getAdminAppCheck(adminApp);
    adminDb = hasNamedDatabase
      ? getAdminFirestore(adminApp, rawDatabaseId)
      : getAdminFirestore(adminApp);
    try {
      adminDb.settings({ ignoreUndefinedProperties: true });
    } catch (_) {
      // Settings already applied on reused Firestore instance
    }

    activeFirestoreDriver = 'admin-sdk';
    console.log(
      `[ServerFirebase] Firebase Admin SDK initialized for project "${projectId}" (DB: ${hasNamedDatabase ? rawDatabaseId : '(default)'}).`
    );
  } catch (err) {
    adminProbeError = err.message;
    console.warn('[ServerFirebase] Firebase Admin SDK init warning:', err.message);
  }
}

// 2. Initialize legacy Web SDK Firestore Lite fallback ONLY when strict Admin mode is not forced
// Allows zero-downtime Step 1 cutover and local dev before IAM/ADC is configured
if (!requireAdminSdk && serverFirebaseConfig) {
  try {
    const existingWeb = getWebApps().find((a) => a.name === 'server-app');
    const fbApp = existingWeb || initializeWebApp(serverFirebaseConfig, 'server-app');
    liteDb = hasNamedDatabase
      ? getLiteFirestore(fbApp, rawDatabaseId)
      : getLiteFirestore(fbApp);

    if (activeFirestoreDriver === 'none') {
      activeFirestoreDriver = 'web-sdk-fallback';
    }
  } catch (err) {
    console.warn('[ServerFirebase] Legacy Web SDK fallback init warning:', err.message);
  }
}

// 3. Startup ADC IAM probe: confirm Admin SDK Firestore read works; fall back cleanly during Step 1 if IAM is pending
export async function probeAdminFirestore() {
  if (!adminDb) {
    adminProbeCompleted = true;
    return { ok: false, driver: activeFirestoreDriver, reason: adminProbeError || 'Admin SDK not initialized' };
  }

  try {
    await adminDb.collection('system').doc('config').get();
    activeFirestoreDriver = 'admin-sdk';
    adminProbeCompleted = true;
    adminProbeError = null;
    console.log('[ServerFirebase] ADC IAM verified: Firestore Admin SDK is active.');
    return { ok: true, driver: 'admin-sdk' };
  } catch (err) {
    adminProbeCompleted = true;
    adminProbeError = err?.message || String(err);

    if (requireAdminSdk) {
      activeFirestoreDriver = 'admin-sdk';
      console.error(
        '[ServerFirebase] REQUIRE_FIREBASE_ADMIN=true but Admin SDK Firestore probe failed. Grant roles/datastore.user to the runtime service account:',
        adminProbeError
      );
      return { ok: false, driver: 'admin-sdk', reason: adminProbeError };
    }

    if (liteDb) {
      activeFirestoreDriver = 'web-sdk-fallback';
      console.warn(
        '[ServerFirebase] Admin SDK Firestore IAM not granted yet; using Web SDK fallback for Step 1 compatibility (grant roles/datastore.user to activate Admin SDK).'
      );
      return { ok: false, driver: 'web-sdk-fallback', reason: adminProbeError };
    }

    return { ok: false, driver: activeFirestoreDriver, reason: adminProbeError };
  }
}

// Unified DB handle marker passed into helper functions below
export const db = (adminDb || liteDb) ? { __unifiedDb: true } : null;

export function getServerFirebaseConfig() {
  return serverFirebaseConfig;
}

export function isUsingAdminSdk() {
  return activeFirestoreDriver === 'admin-sdk' && Boolean(adminDb);
}

// ============================================================================
// Unified Modular Firestore Wrapper (100% parity between Admin SDK & Lite SDK)
// ============================================================================
export function doc(_dbHandle, collectionName, docId) {
  return { __kind: 'doc', collectionName, docId: String(docId) };
}

export function collection(_dbHandle, collectionName) {
  return { __kind: 'collection', collectionName, constraints: [] };
}

export function where(field, op, value) {
  return { __constraint: 'where', field, op, value };
}

export function orderBy(field, direction = 'asc') {
  return { __constraint: 'orderBy', field, direction };
}

export function limit(count) {
  return { __constraint: 'limit', count: Number(count) };
}

export function query(colRef, ...constraints) {
  return {
    __kind: 'query',
    collectionName: colRef.collectionName,
    constraints: [...(colRef.constraints || []), ...constraints]
  };
}

function buildLiteRef(target) {
  if (!liteDb) throw new Error('Firestore Web SDK fallback is unavailable.');
  if (target.__kind === 'doc') {
    return liteDoc(liteDb, target.collectionName, target.docId);
  }
  const baseCol = liteCollection(liteDb, target.collectionName);
  if (!target.constraints || target.constraints.length === 0) {
    return baseCol;
  }
  const liteConstraints = target.constraints.map((c) => {
    if (c.__constraint === 'where') return liteWhere(c.field, c.op, c.value);
    if (c.__constraint === 'orderBy') return liteOrderBy(c.field, c.direction);
    if (c.__constraint === 'limit') return liteLimit(c.count);
    return null;
  }).filter(Boolean);
  return liteQuery(baseCol, ...liteConstraints);
}

function buildAdminRef(target) {
  if (!adminDb) throw new Error('Firebase Admin Firestore is unavailable.');
  if (target.__kind === 'doc') {
    return adminDb.collection(target.collectionName).doc(target.docId);
  }
  let q = adminDb.collection(target.collectionName);
  for (const c of (target.constraints || [])) {
    if (c.__constraint === 'where') q = q.where(c.field, c.op, c.value);
    else if (c.__constraint === 'orderBy') q = q.orderBy(c.field, c.direction);
    else if (c.__constraint === 'limit') q = q.limit(c.count);
  }
  return q;
}

function normalizeAdminDocSnap(rawSnap) {
  return {
    id: rawSnap.id,
    exists: () => Boolean(rawSnap.exists),
    data: () => rawSnap.data()
  };
}

function normalizeAdminQuerySnap(rawSnap) {
  const docs = rawSnap.docs.map(normalizeAdminDocSnap);
  return {
    empty: rawSnap.empty,
    size: docs.length,
    docs,
    forEach: (cb) => docs.forEach(cb)
  };
}

function isIamOrAuthError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const code = err?.code;
  return (
    code === 7 ||
    code === 16 ||
    msg.includes('permission_denied') ||
    msg.includes('permission denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('insufficient authentication scopes') ||
    msg.includes('could not load the default credentials') ||
    msg.includes('default credentials') ||
    msg.includes('could not refresh access token') ||
    msg.includes('metadata.google.internal') ||
    msg.includes('unable to detect a project id') ||
    msg.includes('unauthenticated') ||
    msg.includes('invalid_grant')
  );
}

async function runWithDriverFallback(adminOp, liteOp) {
  if (isUsingAdminSdk()) {
    try {
      return await adminOp();
    } catch (err) {
      if (!requireAdminSdk && liteDb && isIamOrAuthError(err)) {
        activeFirestoreDriver = 'web-sdk-fallback';
        adminProbeError = err?.message || String(err);
        console.warn('[ServerFirebase] Admin SDK IAM error detected; switching to Step 1 Web SDK fallback:', adminProbeError);
        return await liteOp();
      }
      throw err;
    }
  }
  if (liteDb) {
    return await liteOp();
  }
  throw new Error('No Firestore database driver is initialized.');
}

export async function getDoc(docRef) {
  return runWithDriverFallback(
    async () => normalizeAdminDocSnap(await buildAdminRef(docRef).get()),
    async () => liteGetDoc(buildLiteRef(docRef))
  );
}

export async function setDoc(docRef, data, options) {
  return runWithDriverFallback(
    async () => {
      const ref = buildAdminRef(docRef);
      if (options && options.merge) {
        return ref.set(data, { merge: true });
      }
      return ref.set(data);
    },
    async () => (options ? liteSetDoc(buildLiteRef(docRef), data, options) : liteSetDoc(buildLiteRef(docRef), data))
  );
}

export async function updateDoc(docRef, data) {
  return runWithDriverFallback(
    async () => buildAdminRef(docRef).update(data),
    async () => liteUpdateDoc(buildLiteRef(docRef), data)
  );
}

export async function deleteDoc(docRef) {
  return runWithDriverFallback(
    async () => buildAdminRef(docRef).delete(),
    async () => liteDeleteDoc(buildLiteRef(docRef))
  );
}

export async function getDocs(colOrQueryRef) {
  return runWithDriverFallback(
    async () => normalizeAdminQuerySnap(await buildAdminRef(colOrQueryRef).get()),
    async () => liteGetDocs(buildLiteRef(colOrQueryRef))
  );
}

// ============================================================================
// Local Cryptographic Firebase ID Token Verification (No IAM required)
// ============================================================================
const restTokenCache = new Map();

export async function verifyFirebaseToken(idToken) {
  if (!idToken || typeof idToken !== 'string') return null;
  const cleanToken = idToken.trim();
  if (!cleanToken) return null;

  // Primary: Local cryptographic JWT verification via Firebase Admin Auth (<1ms, zero IAM required)
  if (adminAuth) {
    try {
      const decoded = await adminAuth.verifyIdToken(cleanToken);
      return {
        uid: decoded.uid,
        email: (decoded.email || '').toLowerCase().trim(),
        emailVerified: Boolean(decoded.email_verified),
        displayName: decoded.name || '',
        adminClaim: decoded.admin === true
      };
    } catch (err) {
      // Do not fall back to REST for cryptographically invalid/expired tokens
      return null;
    }
  }

  // Secondary fallback (only if Admin Auth could not be initialized)
  const cached = restTokenCache.get(cleanToken);
  if (cached && cached.exp > Date.now()) {
    return cached.user;
  }

  const apiKey = serverFirebaseConfig?.apiKey || process.env.FIREBASE_API_KEY;
  if (!apiKey) return null;

  try {
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: cleanToken })
    });
    const data = await response.json();
    if (response.ok && data.users && data.users.length > 0) {
      const u = data.users[0];
      const verifiedUser = {
        uid: u.localId,
        email: (u.email || '').toLowerCase().trim(),
        emailVerified: Boolean(u.emailVerified),
        displayName: u.displayName || '',
        adminClaim: false
      };
      restTokenCache.set(cleanToken, { user: verifiedUser, exp: Date.now() + 5 * 60 * 1000 });
      if (restTokenCache.size > 1000) {
        const now = Date.now();
        for (const [k, v] of restTokenCache.entries()) {
          if (v.exp <= now) restTokenCache.delete(k);
        }
      }
      return verifiedUser;
    }
    return null;
  } catch (err) {
    console.error('[ServerFirebase] REST token verification network error:', err.message);
    return null;
  }
}

// ============================================================================
// Firebase App Check Verification Middleware (Monitor-first by default)
// ============================================================================
export async function verifyAppCheckMiddleware(req, res, next) {
  const token = req.headers['x-firebase-appcheck'];
  if (!token || typeof token !== 'string' || !token.trim()) {
    appCheckStats.missing += 1;
    if (enforceApiAppCheck) {
      return res.status(401).json({ error: 'App Check verification required.' });
    }
    req.appCheckVerified = false;
    return next();
  }

  if (!adminAppCheck) {
    req.appCheckVerified = false;
    return next();
  }

  try {
    await adminAppCheck.verifyToken(token.trim());
    appCheckStats.verified += 1;
    req.appCheckVerified = true;
    return next();
  } catch (err) {
    appCheckStats.invalid += 1;
    if (enforceApiAppCheck) {
      return res.status(401).json({ error: 'Invalid App Check attestation token.' });
    }
    req.appCheckVerified = false;
    return next();
  }
}

export function getSecurityRuntimeStatus() {
  return {
    firestoreDriver: activeFirestoreDriver,
    tokenVerifier: adminAuth ? 'admin-jwt' : 'identity-toolkit-rest',
    requireAdminSdk,
    adminProbeCompleted,
    appCheckMode: enforceApiAppCheck ? 'enforced' : 'monitor',
    appCheckConfiguredOnClient: Boolean(serverFirebaseConfig?.recaptchaSiteKey || process.env.VITE_RECAPTCHA_SITE_KEY),
    appCheckStats: { ...appCheckStats },
    projectId: projectId || null,
    firestoreDatabaseId: hasNamedDatabase ? rawDatabaseId : '(default)'
  };
}
