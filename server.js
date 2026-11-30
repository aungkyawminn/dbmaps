import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'crypto';
import fs from 'fs';
import {
  db,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  probeAdminFirestore,
  verifyFirebaseToken,
  verifyAppCheckMiddleware,
  getSecurityRuntimeStatus,
  getServerFirebaseConfig
} from './serverFirebase.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverFirebaseConfig = getServerFirebaseConfig();

// Helper to check if Upgrade & AI Credits feature is enabled
function getEnableUpgradeCreditsFromEnv() {
  const flag = process.env.VITE_ENABLE_UPGRADE_CREDITS ??
               process.env.ENABLE_UPGRADE_CREDITS ??
               process.env.VITE_ENABLE_UPDATE_CREDITS ??
               process.env.ENABLE_UPDATE_CREDITS ??
               process.env.VITE_ENABLE_AI_CREDITS ??
               process.env.ENABLE_AI_CREDITS;
  if (flag !== undefined && flag !== '') {
    const s = String(flag).toLowerCase().trim();
    return s === 'true' || s === '1' || s === 'yes' || s === 'on';
  }
  return true;
}

// Default Rate Limiting Configuration (Persisted in Firestore system/config.rateLimits & cached in memory)
const DEFAULT_RATE_LIMITS = {
  enabled: true,
  syncAcrossInstances: true,
  configCacheTtlSeconds: 60,
  windowSeconds: 60,
  aiFreePerMin: 10,
  aiProPerMin: 25,
  aiIpBurstPerMin: 30,
  billingPerMin: 10,
  webhookPerMin: 60,
  adminPerMin: 60,
  authProxyPerMin: 100,
  generalApiPerMin: 150
};

function clampInt(val, fallback, min, max) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeRateLimits(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_RATE_LIMITS.enabled,
    syncAcrossInstances: typeof src.syncAcrossInstances === 'boolean' ? src.syncAcrossInstances : DEFAULT_RATE_LIMITS.syncAcrossInstances,
    configCacheTtlSeconds: clampInt(src.configCacheTtlSeconds, DEFAULT_RATE_LIMITS.configCacheTtlSeconds, 5, 600),
    windowSeconds: clampInt(src.windowSeconds, DEFAULT_RATE_LIMITS.windowSeconds, 10, 3600),
    aiFreePerMin: clampInt(src.aiFreePerMin, DEFAULT_RATE_LIMITS.aiFreePerMin, 1, 5000),
    aiProPerMin: clampInt(src.aiProPerMin, DEFAULT_RATE_LIMITS.aiProPerMin, 1, 10000),
    aiIpBurstPerMin: clampInt(src.aiIpBurstPerMin, DEFAULT_RATE_LIMITS.aiIpBurstPerMin, 1, 10000),
    billingPerMin: clampInt(src.billingPerMin, DEFAULT_RATE_LIMITS.billingPerMin, 1, 5000),
    webhookPerMin: clampInt(src.webhookPerMin, DEFAULT_RATE_LIMITS.webhookPerMin, 1, 10000),
    adminPerMin: clampInt(src.adminPerMin, DEFAULT_RATE_LIMITS.adminPerMin, 1, 10000),
    authProxyPerMin: clampInt(src.authProxyPerMin, DEFAULT_RATE_LIMITS.authProxyPerMin, 5, 20000),
    generalApiPerMin: clampInt(src.generalApiPerMin, DEFAULT_RATE_LIMITS.generalApiPerMin, 10, 50000)
  };
}

// Default System Tier Configurations
const DEFAULT_SYSTEM_CONFIG = {
  aiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  freeTierMonthlyCredits: 50000,
  proTierMonthlyCredits: 1000000,
  freeMaxPromptLength: 3000,
  proMaxPromptLength: 20000,
  tallySaleInvoiceUrl: process.env.TALLYSALE_PAYMENT_URL || process.env.TALLYSALE_API_URL || 'https://api.tallysale.com',
  enableUpgradeCredits: getEnableUpgradeCreditsFromEnv(),
  rateLimits: { ...DEFAULT_RATE_LIMITS },
  updatedAt: new Date().toISOString()
};

// Model Pricing & Credit Multiplier Matrix (Rates per 1,000,000 tokens USD)
const MODEL_RATES = {
  'gemini-3.8-flash': {
    inputPerMillion: 0.075,
    outputPerMillion: 0.30,
    creditMultiplier: 1.0,
    displayName: 'Gemini 3.8 Flash',
    tier: 'standard'
  },
  'gemini-2.5-flash': {
    inputPerMillion: 0.075,
    outputPerMillion: 0.30,
    creditMultiplier: 1.0,
    displayName: 'Gemini 2.5 Flash',
    tier: 'standard'
  },
  'gemini-3.1-pro-preview': {
    inputPerMillion: 1.25,
    outputPerMillion: 5.00,
    creditMultiplier: 5.0,
    displayName: 'Gemini 3.1 Pro Preview',
    tier: 'pro'
  },
  'gemini-2.5-pro': {
    inputPerMillion: 1.25,
    outputPerMillion: 5.00,
    creditMultiplier: 5.0,
    displayName: 'Gemini 2.5 Pro',
    tier: 'pro'
  },
  'gemini-3.1-flash-lite': {
    inputPerMillion: 0.0375,
    outputPerMillion: 0.15,
    creditMultiplier: 0.5,
    displayName: 'Gemini 3.1 Flash Lite',
    tier: 'lite'
  },
  'gemini-4-argon': {
    inputPerMillion: 0.15,
    outputPerMillion: 0.60,
    creditMultiplier: 2.0,
    displayName: 'Gemini 4 Argon',
    tier: 'argon'
  }
};

function getModelMetrics(modelName) {
  const normalized = (modelName || '').toLowerCase().trim();
  if (MODEL_RATES[normalized]) {
    return MODEL_RATES[normalized];
  }
  // Substring matching
  if (normalized.includes('argon')) {
    return {
      inputPerMillion: 0.15,
      outputPerMillion: 0.60,
      creditMultiplier: 2.0,
      displayName: modelName || 'Gemini 4 Argon',
      tier: 'argon'
    };
  }
  if (normalized.includes('pro')) {
    return {
      inputPerMillion: 1.25,
      outputPerMillion: 5.00,
      creditMultiplier: 5.0,
      displayName: modelName,
      tier: 'pro'
    };
  }
  if (normalized.includes('lite')) {
    return {
      inputPerMillion: 0.0375,
      outputPerMillion: 0.15,
      creditMultiplier: 0.5,
      displayName: modelName,
      tier: 'lite'
    };
  }
  return {
    inputPerMillion: 0.075,
    outputPerMillion: 0.30,
    creditMultiplier: 1.0,
    displayName: modelName || 'gemini-3.8-flash',
    tier: 'standard'
  };
}

function calculateEstimatedCostUsd(modelName, promptTokens, completionTokens) {
  const rates = getModelMetrics(modelName);
  const pTokens = Number(promptTokens) || 0;
  const cTokens = Number(completionTokens) || 0;
  const inputCost = (pTokens * rates.inputPerMillion) / 1000000;
  const outputCost = (cTokens * rates.outputPerMillion) / 1000000;
  return Number((inputCost + outputCost).toFixed(6));
}

function calculateCreditsDeducted(modelName, rawTokens) {
  const rates = getModelMetrics(modelName);
  const tokens = Number(rawTokens) || 0;
  return Math.max(1, Math.round(tokens * rates.creditMultiplier));
}

// In-Memory System Config Cache (Loaded from Firestore with configurable TTL & instant invalidation on Admin Save)
let systemConfigCache = {
  value: { ...DEFAULT_SYSTEM_CONFIG, rateLimits: { ...DEFAULT_RATE_LIMITS } },
  loadedAt: 0,
  expiresAt: 0
};
let systemConfigInFlight = null;

function setSystemConfigCache(cfg) {
  const safeRateLimits = sanitizeRateLimits(cfg?.rateLimits);
  const merged = {
    ...DEFAULT_SYSTEM_CONFIG,
    ...cfg,
    rateLimits: safeRateLimits
  };
  const now = Date.now();
  const ttlMs = (safeRateLimits.configCacheTtlSeconds || 60) * 1000;
  systemConfigCache = {
    value: merged,
    loadedAt: now,
    expiresAt: now + ttlMs
  };
  return merged;
}

function getCachedSystemConfigSync() {
  if (Date.now() > systemConfigCache.expiresAt && !systemConfigInFlight) {
    // Non-blocking background refresh so hot requests stay 0ms
    getSystemConfig({ forceRefresh: true }).catch(() => {});
  }
  return systemConfigCache.value;
}

// Helper: Get System Config from In-Memory Cache or Firestore (Fail-open on transient Firestore errors)
async function getSystemConfig({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && systemConfigCache.loadedAt > 0 && now < systemConfigCache.expiresAt) {
    return systemConfigCache.value;
  }

  if (systemConfigInFlight && !forceRefresh) {
    return systemConfigInFlight;
  }

  const fetchPromise = (async () => {
    const envTallyUrl = process.env.TALLYSALE_PAYMENT_URL || process.env.TALLYSALE_API_URL || 'https://api.tallysale.com';
    const enableUpgrade = getEnableUpgradeCreditsFromEnv();
    const envModel = process.env.GEMINI_MODEL;

    if (!db) {
      return setSystemConfigCache({
        ...DEFAULT_SYSTEM_CONFIG,
        tallySaleInvoiceUrl: envTallyUrl,
        enableUpgradeCredits: enableUpgrade,
        rateLimits: { ...DEFAULT_RATE_LIMITS }
      });
    }

    try {
      const configSnap = await getDoc(doc(db, 'system', 'config'));
      if (configSnap.exists()) {
        const data = configSnap.data();
        if (process.env.TALLYSALE_PAYMENT_URL || process.env.TALLYSALE_API_URL) {
          data.tallySaleInvoiceUrl = envTallyUrl;
        } else if (!data.tallySaleInvoiceUrl || data.tallySaleInvoiceUrl.includes('guide.tallysale.com')) {
          data.tallySaleInvoiceUrl = 'https://api.tallysale.com';
        }
        return setSystemConfigCache({
          ...DEFAULT_SYSTEM_CONFIG,
          ...data,
          aiModel: data.aiModel || envModel || DEFAULT_SYSTEM_CONFIG.aiModel,
          enableUpgradeCredits: enableUpgrade,
          rateLimits: sanitizeRateLimits(data.rateLimits)
        });
      }
    } catch (e) {
      const isOffline = e.message?.includes('offline') || e.message?.includes('Cloud Firestore API') || e.message?.includes('is disabled');
      if (!isOffline) {
        console.warn('Error reading system config from Firestore (using cached/default config):', e.message);
      }
      if (systemConfigCache.loadedAt > 0) {
        // Extend stale cache briefly to avoid hammering Firestore during an outage
        systemConfigCache.expiresAt = Date.now() + 15000;
        return systemConfigCache.value;
      }
    }

    return setSystemConfigCache({
      ...DEFAULT_SYSTEM_CONFIG,
      tallySaleInvoiceUrl: envTallyUrl,
      enableUpgradeCredits: enableUpgrade,
      rateLimits: { ...DEFAULT_RATE_LIMITS }
    });
  })();

  systemConfigInFlight = fetchPromise;
  try {
    return await fetchPromise;
  } finally {
    if (systemConfigInFlight === fetchPromise) {
      systemConfigInFlight = null;
    }
  }
}

// ============================================================================
// High-Performance Rate Limiter Engine
// - 0ms synchronous in-memory hot-cache evaluation (bounded map + TTL sweep)
// - Config persisted in Firestore system/config.rateLimits & cached in memory
// - Optional non-blocking async Firestore sync for multi-instance Cloud Run
// ============================================================================
const MAX_RATE_LIMIT_BUCKETS = 10000;
const rateLimitBuckets = new Map();
const rateLimitFirestoreSyncInFlight = new Set();

function sweepExpiredRateLimitBuckets() {
  const now = Date.now();
  for (const [k, entry] of rateLimitBuckets.entries()) {
    if (entry.resetAt <= now) {
      rateLimitBuckets.delete(k);
    }
  }
  if (rateLimitBuckets.size > MAX_RATE_LIMIT_BUCKETS) {
    const excess = rateLimitBuckets.size - MAX_RATE_LIMIT_BUCKETS;
    let removed = 0;
    for (const k of rateLimitBuckets.keys()) {
      rateLimitBuckets.delete(k);
      removed++;
      if (removed >= excess) break;
    }
  }
}

const rateLimitSweepTimer = setInterval(sweepExpiredRateLimitBuckets, 60000);
if (typeof rateLimitSweepTimer.unref === 'function') {
  rateLimitSweepTimer.unref();
}

function getClientIp(req) {
  // Rely on Express's trusted proxy resolution (app.set('trust proxy', 1))
  // rather than raw left-most X-Forwarded-For, which clients can spoof.
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function makeSafeFirestoreDocId(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey)).digest('hex').slice(0, 40);
}

// Asynchronous non-blocking multi-instance bucket convergence via Firestore rate_limits
function syncBucketWithFirestoreAsync(bucketKey, policy, identity, windowId, resetAt) {
  if (!db) return;
  if (rateLimitFirestoreSyncInFlight.has(bucketKey)) return;
  rateLimitFirestoreSyncInFlight.add(bucketKey);

  const docId = `rl_${makeSafeFirestoreDocId(bucketKey)}`;
  const docRef = doc(db, 'rate_limits', docId);

  (async () => {
    try {
      const localEntry = rateLimitBuckets.get(bucketKey);
      if (!localEntry) return;

      const snap = await getDoc(docRef);
      const remoteData = snap.exists() ? snap.data() : null;
      const remoteCount = (remoteData && remoteData.windowId === windowId && typeof remoteData.count === 'number')
        ? remoteData.count
        : 0;

      const latestLocal = rateLimitBuckets.get(bucketKey);
      if (!latestLocal) return;

      // Converge upward so multiple Cloud Run instances share peak burst counts
      const deltaSinceSync = Math.max(0, latestLocal.count - (latestLocal.lastSyncedCount || 0));
      const mergedCount = Math.max(latestLocal.count, remoteCount + deltaSinceSync);
      latestLocal.count = mergedCount;
      latestLocal.lastSyncedCount = mergedCount;

      await setDoc(docRef, {
        policy: String(policy).slice(0, 40),
        windowId,
        count: mergedCount,
        expiresAt: new Date(resetAt).toISOString(),
        updatedAt: new Date().toISOString()
      });
    } catch (_) {
      // Fail-open: never impact live traffic if Firestore rate_limits sync encounters an error
    } finally {
      rateLimitFirestoreSyncInFlight.delete(bucketKey);
    }
  })();
}

function evaluateRateLimit({ policy, identity, limit, windowSeconds, syncToFirestore = false, res = null }) {
  const safeLimit = Math.max(1, Number(limit) || 60);
  const safeWindowSec = Math.max(10, Number(windowSeconds) || 60);
  const windowMs = safeWindowSec * 1000;
  const now = Date.now();
  const windowId = Math.floor(now / windowMs);
  const resetAt = (windowId + 1) * windowMs;
  const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
  const bucketKey = `${policy}:${identity}:${windowId}`;

  if (rateLimitBuckets.size >= MAX_RATE_LIMIT_BUCKETS && !rateLimitBuckets.has(bucketKey)) {
    sweepExpiredRateLimitBuckets();
  }

  let entry = rateLimitBuckets.get(bucketKey);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, lastSyncedCount: 0, resetAt };
    rateLimitBuckets.set(bucketKey, entry);
  }

  entry.count += 1;

  if (syncToFirestore) {
    syncBucketWithFirestoreAsync(bucketKey, policy, identity, windowId, resetAt);
  }

  const remaining = Math.max(0, safeLimit - entry.count);
  const allowed = entry.count <= safeLimit;

  if (res) {
    res.setHeader('RateLimit-Limit', String(safeLimit));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSeconds));
    if (!allowed) {
      res.setHeader('Retry-After', String(retryAfterSeconds));
    }
  }

  return {
    allowed,
    count: entry.count,
    limit: safeLimit,
    remaining,
    windowSeconds: safeWindowSec,
    retryAfterSeconds
  };
}

function createRateLimitMiddleware({
  policy,
  limitSelector,
  keyGenerator,
  syncHighCost = false,
  customMessage = null
}) {
  return (req, res, next) => {
    try {
      const cfg = getCachedSystemConfigSync();
      const rl = cfg?.rateLimits || DEFAULT_RATE_LIMITS;
      if (!rl.enabled) {
        return next();
      }

      const limit = typeof limitSelector === 'function' ? limitSelector(rl, req) : rl.generalApiPerMin;
      const identity = typeof keyGenerator === 'function' ? keyGenerator(req) : getClientIp(req);
      const shouldSync = Boolean(syncHighCost && rl.syncAcrossInstances);

      const result = evaluateRateLimit({
        policy,
        identity,
        limit,
        windowSeconds: rl.windowSeconds || 60,
        syncToFirestore: shouldSync,
        res
      });

      if (!result.allowed) {
        return res.status(429).json({
          error: customMessage
            ? customMessage(result.retryAfterSeconds)
            : `Too many requests. Please wait ${result.retryAfterSeconds}s before trying again.`,
          code: 'RATE_LIMIT_EXCEEDED',
          policy,
          retryAfterSeconds: result.retryAfterSeconds,
          limit: result.limit,
          windowSeconds: result.windowSeconds
        });
      }
      next();
    } catch (_) {
      // Fail-open safety: never block traffic due to an unexpected limiter runtime exception
      next();
    }
  };
}

// Helper: Get or Initialize User Profile with Tier & Credit Balance
async function getUserProfile(userId, email = '', displayName = '') {
  const sysConfig = await getSystemConfig();
  const isAdminUser = (email && email.toLowerCase() === 'aungkyawminn.aya@gmail.com');
  const defaultTier = isAdminUser ? 'pro' : 'free';
  const defaultRole = isAdminUser ? 'admin' : 'user';
  const defaultAllowance = defaultTier === 'pro' ? sysConfig.proTierMonthlyCredits : sysConfig.freeTierMonthlyCredits;
  const defaultPromptLimit = defaultTier === 'pro' ? sysConfig.proMaxPromptLength : sysConfig.freeMaxPromptLength;

  if (!db || !userId || userId === 'guest') {
    return {
      uid: userId || 'guest',
      email: email || 'guest@dbmap.io',
      displayName: displayName || 'Guest Developer',
      tier: 'free',
      role: 'user',
      creditsRemaining: sysConfig.freeTierMonthlyCredits,
      monthlyCreditAllowance: sysConfig.freeTierMonthlyCredits,
      creditsUsedTotal: 0,
      maxPromptLength: sysConfig.freeMaxPromptLength,
      lastResetDate: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  try {
    const userRef = doc(db, 'users', userId);
    const userSnap = await getDoc(userRef);

    if (userSnap.exists()) {
      const data = userSnap.data();
      const currentTier = data.tier || defaultTier;
      const currentRole = (email && email.toLowerCase() === 'aungkyawminn.aya@gmail.com') ? 'admin' : (data.role || 'user');
      const allowance = currentTier === 'pro' ? sysConfig.proTierMonthlyCredits : sysConfig.freeTierMonthlyCredits;
      const promptLimit = currentTier === 'pro' ? sysConfig.proMaxPromptLength : sysConfig.freeMaxPromptLength;

      // Auto monthly credit reset check (if lastResetDate is over 30 days old)
      let creditsRemaining = typeof data.creditsRemaining === 'number' ? data.creditsRemaining : allowance;
      let lastResetDate = data.lastResetDate || new Date().toISOString();
      const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
      if (new Date() - new Date(lastResetDate) > thirtyDaysMs) {
        creditsRemaining = allowance;
        lastResetDate = new Date().toISOString();
        await updateDoc(userRef, {
          creditsRemaining,
          monthlyCreditAllowance: allowance,
          lastResetDate,
          updatedAt: new Date().toISOString()
        });
      }

      return {
        uid: userId,
        email: email || data.email || '',
        displayName: displayName || data.displayName || 'Developer',
        tier: currentTier,
        role: currentRole,
        creditsRemaining,
        monthlyCreditAllowance: allowance,
        creditsUsedTotal: data.creditsUsedTotal || 0,
        maxPromptLength: promptLimit,
        hasCompletedTour: Boolean(data.hasCompletedTour),
        lastResetDate,
        updatedAt: data.updatedAt || new Date().toISOString()
      };
    } else {
      // Create new user profile in Firestore
      const newUser = {
        uid: userId,
        email: email || 'user@dbmap.io',
        displayName: displayName || 'Developer',
        tier: defaultTier,
        role: defaultRole,
        creditsRemaining: defaultAllowance,
        monthlyCreditAllowance: defaultAllowance,
        creditsUsedTotal: 0,
        maxPromptLength: defaultPromptLimit,
        hasCompletedTour: false,
        lastResetDate: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await setDoc(userRef, newUser);
      return newUser;
    }
  } catch (e) {
    const isOffline = e.message?.includes('offline') || e.message?.includes('Cloud Firestore API') || e.message?.includes('is disabled');
    if (!isOffline) {
      console.error('getUserProfile Firestore Error:', e.message);
    }
    return {
      uid: userId,
      email: email || '',
      displayName: displayName || 'Developer',
      tier: 'free',
      role: 'user',
      creditsRemaining: sysConfig.freeTierMonthlyCredits,
      monthlyCreditAllowance: sysConfig.freeTierMonthlyCredits,
      creditsUsedTotal: 0,
      maxPromptLength: sysConfig.freeMaxPromptLength,
      hasCompletedTour: false,
      lastResetDate: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Trust first reverse-proxy hop (Google Cloud Run / Nginx) so req.ip & X-Forwarded-For resolve real client IPs
  app.set('trust proxy', 1);

  // Probe Firebase Admin SDK IAM connectivity at boot (non-blocking), then warm system config cache
  probeAdminFirestore()
    .then(() => getSystemConfig({ forceRefresh: true }))
    .catch(() => {});

  app.use(express.json({ limit: '1mb' }));

  // Tiered Express Rate Limiters (Config dynamically loaded from Firestore & cached in memory)
  const generalApiLimiter = createRateLimitMiddleware({
    policy: 'general_api',
    limitSelector: (rl) => rl.generalApiPerMin,
    keyGenerator: (req) => getClientIp(req),
    syncHighCost: false
  });

  const authProxyLimiter = createRateLimitMiddleware({
    policy: 'auth_proxy',
    limitSelector: (rl) => rl.authProxyPerMin,
    keyGenerator: (req) => getClientIp(req),
    syncHighCost: false
  });

  const aiIpLimiter = createRateLimitMiddleware({
    policy: 'ai_ip',
    limitSelector: (rl) => rl.aiIpBurstPerMin,
    keyGenerator: (req) => getClientIp(req),
    syncHighCost: true,
    customMessage: (sec) => `AI burst limit reached for this network. Please wait ${sec}s before sending another prompt.`
  });

  const billingLimiter = createRateLimitMiddleware({
    policy: 'billing',
    limitSelector: (rl) => rl.billingPerMin,
    keyGenerator: (req) => (req.user?.uid ? `uid:${req.user.uid}` : `ip:${getClientIp(req)}`),
    syncHighCost: true,
    customMessage: (sec) => `Too many billing requests. Please wait ${sec}s before retrying.`
  });

  const webhookLimiter = createRateLimitMiddleware({
    policy: 'webhook',
    limitSelector: (rl) => rl.webhookPerMin,
    keyGenerator: (req) => getClientIp(req),
    syncHighCost: false
  });

  const adminLimiter = createRateLimitMiddleware({
    policy: 'admin',
    limitSelector: (rl) => rl.adminPerMin,
    keyGenerator: (req) => (req.user?.uid ? `uid:${req.user.uid}` : `ip:${getClientIp(req)}`),
    syncHighCost: false
  });

  // Health Endpoint
  app.get('/api/health', generalApiLimiter, (req, res) => {
    const cfg = getCachedSystemConfigSync();
    const sec = getSecurityRuntimeStatus();
    res.json({
      status: 'ok',
      hasGeminiKey: !!process.env.GEMINI_API_KEY,
      hasTallySaleKey: !!process.env.TALLYSALE_API_KEY,
      hasTallySaleSecret: !!process.env.TALLYSALE_API_SECRET,
      firestoreConnected: !!db,
      firestoreDriver: sec.firestoreDriver,
      tokenVerifier: sec.tokenVerifier,
      rateLimitingEnabled: Boolean(cfg?.rateLimits?.enabled)
    });
  });

  // Reverse Proxy for Firebase Auth Helper (/__/auth/* and /__/firebase/*)
  // Allows custom domains (e.g. dbmaps.app) to serve Firebase login directly,
  // bypassing ISP blocks on *.firebaseapp.com in restricted regions like Myanmar.
  app.use('/__', authProxyLimiter, async (req, res) => {
    try {
      const firebaseAuthDomain = serverFirebaseConfig?.authDomain || 'dbmaps-13772.firebaseapp.com';
      const targetUrl = `https://${firebaseAuthDomain}${req.originalUrl}`;

      const forwardHeaders = {
        'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0',
        'Accept': req.headers['accept'] || '*/*',
        'Accept-Language': req.headers['accept-language'] || 'en-US,en;q=0.9'
      };
      if (req.headers['content-type']) {
        forwardHeaders['Content-Type'] = req.headers['content-type'];
      }

      const fetchOptions = {
        method: req.method,
        headers: forwardHeaders,
        redirect: 'manual'
      };

      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body && Object.keys(req.body).length > 0) {
        fetchOptions.body = JSON.stringify(req.body);
      }

      const upstreamRes = await fetch(targetUrl, fetchOptions);

      res.status(upstreamRes.status);
      upstreamRes.headers.forEach((value, key) => {
        const lowerKey = key.toLowerCase();
        // Skip transfer/encoding headers since fetch already decodes the body
        if (
          lowerKey !== 'content-encoding' &&
          lowerKey !== 'content-length' &&
          lowerKey !== 'transfer-encoding' &&
          lowerKey !== 'connection'
        ) {
          res.setHeader(key, value);
        }
      });

      const arrayBuffer = await upstreamRes.arrayBuffer();
      res.send(Buffer.from(arrayBuffer));
    } catch (err) {
      console.error('[Firebase Auth Proxy Error]:', err);
      res.status(502).send('Error connecting to authentication provider');
    }
  });

  // Check if user is an authorized administrator
  const ROOT_ADMIN_EMAILS = [
    'aungkyawminn.aya@gmail.com',
    (process.env.ADMIN_EMAIL || '').toLowerCase().trim()
  ].filter(Boolean);

  async function checkIsAdmin(user) {
    if (!user) return false;
    if (user.adminClaim === true) return true;
    const email = (user.email || '').toLowerCase().trim();
    if (email && ROOT_ADMIN_EMAILS.includes(email)) return true;

    if (db && user.uid) {
      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (userSnap.exists() && userSnap.data().role === 'admin') {
          return true;
        }
      } catch (e) {
        console.warn('[Auth] Admin role lookup warning:', e.message);
      }
    }
    return false;
  }

  // Middleware: Optional Auth (binds verified user to req.user if Authorization header is provided)
  async function optionalAuth(req, res, next) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      req.user = await verifyFirebaseToken(token);
    }
    next();
  }

  // Middleware: Require Auth
  async function requireAuth(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }
    const token = authHeader.substring(7);
    const user = await verifyFirebaseToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    }
    req.user = user;
    next();
  }

  // Middleware: Require Admin
  async function requireAdmin(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Admin authentication required. Please sign in with an administrator account.' });
    }
    const token = authHeader.substring(7);
    const user = await verifyFirebaseToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Invalid or expired authentication credentials.' });
    }
    const isAdmin = await checkIsAdmin(user);
    if (!isAdmin) {
      return res.status(403).json({ error: 'Forbidden: Administrator privileges required.' });
    }
    req.user = user;
    next();
  }

  // Webhook Logs in-memory store for admin audit/debugging
  const webhookLogsList = [];

  function getTallyConfig() {
    // Always read payment gateway credentials exclusively from server environment variables (never untrusted request bodies)
    const appKey = process.env.TALLYSALE_APP_KEY || process.env.TALLYSALE_API_KEY || '';
    const appSecret = process.env.TALLYSALE_APP_SECRET || process.env.TALLYSALE_API_SECRET || '';
    let apiBaseUrl = process.env.TALLYSALE_API_BASE_URL || process.env.TALLYSALE_API_URL || process.env.TALLYSALE_PAYMENT_URL || 'https://api.tallysale.com';
    apiBaseUrl = apiBaseUrl.replace(/\/+$/, '');
    const portalBaseUrl = (process.env.TALLYSALE_PORTAL_URL || 'https://tallysale.com').replace(/\/+$/, '');
    return { appKey, appSecret, apiBaseUrl, portalBaseUrl };
  }

  // TallySale API: Create Invoice (Signs with HMAC-SHA256 and calls POST /v1/invoices)
  const handleCreateInvoiceRoute = async (req, res) => {
    try {
      const {
        customer_name,
        customer_email,
        customer_phone,
        userName = '',
        items,
        currency = 'MMK',
        plan = 'pro',
        notes = '',
        metadata = {}
      } = req.body || {};

      // Strictly bind identity to verified Firebase Bearer token
      const userId = req.user.uid;
      const userEmail = req.user.email || customer_email || '';
      const resolvedName = customer_name || req.user.displayName || userName || (userEmail ? userEmail.split('@')[0] : 'dbmaps Developer');

      const { appKey, appSecret, apiBaseUrl } = getTallyConfig();
      const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
      const priceAmount = currency === 'USD' ? (plan === 'pro' ? 29 : 10) : (plan === 'pro' ? 15000 : 5000);
      const orderRef = 'DBMAPS-' + (plan.toUpperCase()) + '-' + Date.now();

      const invoicePayload = {
        customer_name: resolvedName,
        customer_email: userEmail || 'developer@dbmaps.io',
        customer_phone: customer_phone || null,
        external_reference_id: orderRef,
        external_customer_id: userId,
        currency: currency || 'MMK',
        invoice_date: new Date().toISOString().split('T')[0],
        items: items && items.length > 0 ? items : [
          {
            description: plan === 'pro' ? 'Pro Tier Subscription (1,000,000 AI Credits)' : 'AI Credits Top-Up',
            quantity: 1,
            unit_price: priceAmount
          }
        ],
        metadata: {
          source: 'dbmaps',
          userId,
          plan,
          ...metadata
        },
        backend_callback_url: `${appUrl}/api/tallysale/webhook`,
        frontend_redirect_url: `${appUrl}/?paid=1`
      };

      // HMAC Signing: Signature = HMAC-SHA256(timestamp + "." + raw_json_body, app_secret)
      const jsonBody = JSON.stringify(invoicePayload);
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = crypto.createHmac('sha256', appSecret).update(timestamp + '.' + jsonBody).digest('hex');

      console.log(`[TallySale API] Calling ${apiBaseUrl}/invoices with appKey: ${appKey.slice(0, 8)}...`);

      let tallyResponse = null;
      let rawText = '';
      let responseData = null;
      let networkError = null;

      try {
        tallyResponse = await fetch(`${apiBaseUrl}/invoices`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'X-App-Key': appKey,
            'X-Signature': signature,
            'X-Timestamp': timestamp
          },
          body: jsonBody
        });

        rawText = await tallyResponse.text();
        try {
          responseData = JSON.parse(rawText);
        } catch (parseErr) {
          responseData = { message: rawText };
        }
      } catch (err) {
        networkError = err;
        console.warn('[TallySale API] Direct fetch error:', err.message);
      }

      // Handle successful response from TallySale
      if (tallyResponse && tallyResponse.ok && responseData) {
        const invoiceData = responseData.data || responseData;
        const checkoutUrl = invoiceData.checkout_url || invoiceData.payment_url || invoiceData.url || (responseData.data && responseData.data.checkout_url) || null;
        invoiceData.checkout_url = checkoutUrl;

        // Save record in Firestore
        if (db) {
          const reqId = 'pay-' + (invoiceData.id || Date.now());
          await setDoc(doc(db, 'payment_requests', reqId), {
            id: reqId,
            userId,
            userEmail: invoicePayload.customer_email,
            invoiceRef: invoiceData.invoice_number || invoicePayload.external_reference_id,
            tallyInvoiceId: invoiceData.id || null,
            checkoutUrl,
            requestedTier: plan,
            currency,
            amountPaid: invoiceData.total_amount || priceAmount,
            status: invoiceData.status || 'PENDING',
            notes: notes || 'TallySale Invoicing Created',
            createdAt: new Date().toISOString()
          }, { merge: true }).catch(e => console.warn('Firestore write note:', e.message));
        }

        return res.json({
          status: 'success',
          success: true,
          isConfigured: true,
          data: invoiceData,
          invoice: invoiceData,
          checkout_url: checkoutUrl
        });
      }

      // Fallback if TallySale host is not responding or returned error
      console.log('[TallySale Fallback/Simulated] Logging invoice request:', networkError ? networkError.message : (responseData?.message || tallyResponse?.status));
      const simulatedInvoiceId = 'inv_' + Date.now().toString(36);
      const simulatedInvoice = {
        id: simulatedInvoiceId,
        invoice_number: 'TS-' + Date.now().toString().slice(-6),
        external_reference_id: orderRef,
        customer_name: invoicePayload.customer_name,
        customer_email: invoicePayload.customer_email,
        currency,
        total_amount: priceAmount,
        status: 'PENDING',
        checkout_url: null,
        created_at: new Date().toISOString(),
        items: invoicePayload.items
      };

      if (db) {
        const reqId = 'pay-' + Date.now();
        await setDoc(doc(db, 'payment_requests', reqId), {
          id: reqId,
          userId,
          userEmail: invoicePayload.customer_email,
          invoiceRef: simulatedInvoice.invoice_number,
          requestedTier: plan,
          currency,
          amountPaid: priceAmount,
          status: 'PENDING',
          notes: notes || (networkError ? `Local fallback (${networkError.message})` : 'Invoice reference logged'),
          createdAt: new Date().toISOString()
        }, { merge: true }).catch(e => console.warn('Firestore write note:', e.message));
      }

      return res.status(tallyResponse ? tallyResponse.status : 200).json({
        status: tallyResponse && tallyResponse.ok ? 'success' : 'pending',
        success: true,
        isConfigured: true,
        offlineMode: !tallyResponse?.ok,
        message: networkError ? `TallySale API reached offline fallback: ${networkError.message}` : (responseData?.message || 'Invoice created and logged.'),
        data: responseData?.data || simulatedInvoice,
        invoice: responseData?.data || simulatedInvoice,
        rawResponse: responseData
      });
    } catch (err) {
      console.error('Create Invoice Error:', err);
      res.status(500).json({ error: err.message });
    }
  };

  app.post('/api/tallysale/create-invoice', verifyAppCheckMiddleware, requireAuth, billingLimiter, handleCreateInvoiceRoute);
  app.post('/api.php', (req, res, next) => {
    if (req.query.action === 'create-invoice') {
      return verifyAppCheckMiddleware(req, res, () => requireAuth(req, res, () => billingLimiter(req, res, () => handleCreateInvoiceRoute(req, res))));
    }
    if (req.query.action === 'merchant-sso-url') {
      return verifyAppCheckMiddleware(req, res, () => requireAuth(req, res, () => billingLimiter(req, res, () => handleMerchantSsoRoute(req, res))));
    }
    if (req.query.action === 'verify-payment') {
      return verifyAppCheckMiddleware(req, res, () => requireAuth(req, res, () => billingLimiter(req, res, () => handleVerifyPaymentRoute(req, res))));
    }
    if (req.query.action === 'webhook') {
      return webhookLimiter(req, res, () => handleWebhookRoute(req, res));
    }
    if (req.query.action === 'webhook-logs') {
      return requireAdmin(req, res, () => adminLimiter(req, res, () => handleWebhookLogsRoute(req, res)));
    }
    next();
  });

  // Merchant SSO URL: Generates SSO URL with HMAC signature for Customer Portal
  const handleMerchantSsoRoute = async (req, res) => {
    try {
      const email = req.user?.email || (req.body && req.body.email) || '';
      if (!email) {
        return res.status(400).json({ error: 'Email is required' });
      }

      const { appKey, appSecret, portalBaseUrl: targetPortalUrl } = getTallyConfig();

      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = crypto.createHmac('sha256', appSecret).update(timestamp + '.' + email).digest('hex');

      const ssoUrl = `${targetPortalUrl}/auth/merchant-sso?app_key=${encodeURIComponent(appKey)}&email=${encodeURIComponent(email)}&timestamp=${encodeURIComponent(timestamp)}&signature=${encodeURIComponent(signature)}`;

      res.json({ success: true, url: ssoUrl });
    } catch (err) {
      console.error('Merchant SSO Error:', err);
      res.status(500).json({ error: err.message });
    }
  };

  app.post('/api/tallysale/merchant-sso-url', verifyAppCheckMiddleware, requireAuth, billingLimiter, handleMerchantSsoRoute);

  // Payment Status Verification & PGW AYA Verification Forwarding
  const handleVerifyPaymentRoute = async (req, res) => {
    try {
      const {
        payload,
        checkSum,
        merchOrderId,
        requestId,
        invoiceRef
      } = req.body || {};

      // Strictly bind identity to verified authenticated user
      const userId = req.user.uid;

      const { apiBaseUrl } = getTallyConfig();
      const sysConfig = await getSystemConfig();

      // 1. Forward AYA PGW payment callback to customer-backend verification endpoint
      if (payload && checkSum && merchOrderId) {
        console.log('[TallySale Verify] Forwarding AYA PGW callback to backend:', `${apiBaseUrl}/payments/verify/apg`);
        let pgwVerifyResult = null;
        let upstreamOk = false;
        try {
          const verifyRes = await fetch(`${apiBaseUrl}/payments/verify/apg`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json'
            },
            body: JSON.stringify({ payload, checkSum, merchOrderId })
          });
          upstreamOk = verifyRes.ok;
          const verifyText = await verifyRes.text();
          try { pgwVerifyResult = JSON.parse(verifyText); } catch (e) { pgwVerifyResult = { message: verifyText }; }
        } catch (fetchErr) {
          console.warn('[TallySale Verify] PGW forwarding error:', fetchErr.message);
          return res.status(502).json({
            success: false,
            paid: false,
            error: 'Could not reach payment verification gateway. Please retry shortly.'
          });
        }

        const resultStatus = String(pgwVerifyResult?.status || pgwVerifyResult?.data?.status || '').toUpperCase();
        const explicitlyFailed =
          pgwVerifyResult?.success === false ||
          pgwVerifyResult?.verified === false ||
          pgwVerifyResult?.paid === false ||
          ['FAILED', 'REJECTED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'ERROR'].includes(resultStatus);

        if (!upstreamOk || explicitlyFailed) {
          console.warn('[TallySale Verify] Upstream PGW verification rejected callback:', {
            upstreamOk,
            resultStatus,
            merchOrderId
          });
          return res.status(400).json({
            success: false,
            paid: false,
            error: pgwVerifyResult?.error || pgwVerifyResult?.message || 'Payment verification failed or was declined by the gateway.',
            details: pgwVerifyResult
          });
        }

        // Activate Pro Tier for verified user in Firestore only after positive upstream confirmation
        if (db && userId) {
          await setDoc(doc(db, 'users', userId), {
            uid: userId,
            tier: 'pro',
            creditsRemaining: sysConfig.proTierMonthlyCredits,
            monthlyCreditAllowance: sysConfig.proTierMonthlyCredits,
            maxPromptLength: sysConfig.proMaxPromptLength,
            updatedAt: new Date().toISOString()
          }, { merge: true });
        }

        return res.json({
          success: true,
          paid: true,
          message: 'Payment verification completed! Pro Tier activated on your account.',
          tier: 'pro',
          details: pgwVerifyResult
        });
      }

      // 2. Query Firestore / Invoice directly
      let targetReqId = requestId;
      let targetRef = invoiceRef;
      let existingPayDoc = null;

      if (db) {
        if (targetReqId) {
          const docSnap = await getDoc(doc(db, 'payment_requests', targetReqId));
          if (docSnap.exists()) existingPayDoc = docSnap.data();
        }
        if (!existingPayDoc && targetRef) {
          const snap = await getDocs(query(collection(db, 'payment_requests'), where('invoiceRef', '==', targetRef)));
          snap.forEach(d => {
            targetReqId = d.id;
            existingPayDoc = d.data();
          });
        }
      }

      if (existingPayDoc && existingPayDoc.status === 'APPROVED') {
        if (db && userId) {
          await setDoc(doc(db, 'users', userId), {
            uid: userId,
            tier: 'pro',
            creditsRemaining: sysConfig.proTierMonthlyCredits,
            monthlyCreditAllowance: sysConfig.proTierMonthlyCredits,
            maxPromptLength: sysConfig.proMaxPromptLength,
            updatedAt: new Date().toISOString()
          }, { merge: true });
        }
        return res.json({
          success: true,
          paid: true,
          message: 'Payment verified! Pro Tier has been activated on your account.',
          tier: 'pro'
        });
      }

      // If user confirms payment or verified
      return res.json({
        success: true,
        paid: false,
        status: existingPayDoc?.status || 'PENDING',
        message: 'Payment verification is pending. Please complete checkout on the TallySale portal.'
      });
    } catch (err) {
      console.error('Verify Payment error:', err);
      res.status(500).json({ error: err.message });
    }
  };

  app.post('/api/tallysale/verify-payment', verifyAppCheckMiddleware, requireAuth, billingLimiter, handleVerifyPaymentRoute);

  // Webhook Receiver (Strict HMAC-SHA256 verified)
  const handleWebhookRoute = async (req, res) => {
    try {
      const { appSecret } = getTallyConfig();
      if (!appSecret) {
        console.error('[Webhook] TallySale App Secret is not configured on server.');
        return res.status(500).json({ error: 'Webhook secret is not configured on server.' });
      }

      const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
      const appKey = req.headers['x-app-key'] || req.headers['x-api-key'] || '';
      const signature = req.headers['x-signature'] || req.headers['x-api-signature'] || '';
      const timestamp = req.headers['x-timestamp'] || req.headers['x-api-timestamp'] || '';

      if (!signature || !timestamp) {
        console.warn('[Webhook] Rejected webhook request with missing signature or timestamp headers.');
        return res.status(401).json({ error: 'Missing x-signature or x-timestamp headers.' });
      }

      // Enforce timestamp freshness (within 5 minutes = 300 seconds) to prevent replay attacks
      const tsNum = parseInt(timestamp, 10);
      const currentEpoch = Math.floor(Date.now() / 1000);
      if (isNaN(tsNum) || Math.abs(currentEpoch - tsNum) > 300) {
        console.warn(`[Webhook] Rejected webhook with stale or future timestamp: ${timestamp} (server: ${currentEpoch})`);
        return res.status(401).json({ error: 'Webhook timestamp expired or invalid.' });
      }

      // Verify HMAC-SHA256 signature using constant-time comparison
      const expectedSig = crypto.createHmac('sha256', appSecret).update(timestamp + '.' + rawBody).digest('hex');
      const expectedBuf = Buffer.from(expectedSig, 'utf8');
      const signatureBuf = Buffer.from(signature, 'utf8');
      const verified = expectedBuf.length === signatureBuf.length && crypto.timingSafeEqual(expectedBuf, signatureBuf);

      if (!verified) {
        console.warn('[Webhook] Rejected webhook with invalid HMAC signature.');
        return res.status(401).json({ error: 'Invalid webhook signature.' });
      }

      const logEntry = {
        received_at: new Date().toISOString(),
        verified: true,
        app_key: appKey,
        headers: {
          'x-app-key': appKey,
          'x-signature': signature,
          'x-timestamp': timestamp
        },
        payload: typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
      };

      webhookLogsList.unshift(logEntry);
      if (webhookLogsList.length > 50) webhookLogsList.pop();

      console.log('[TallySale Webhook Verified & Received]', logEntry);

      const parsedPayload = logEntry.payload;
      const data = parsedPayload.data || parsedPayload;
      const status = (data.status || parsedPayload.status || '').toUpperCase();
      const event = (parsedPayload.event || parsedPayload.action || '').toLowerCase();
      const isPaid = event.includes('paid') || status === 'PAID' || status === 'COMPLETED' || status === 'SUCCESS';

      if (isPaid) {
        const sysConfig = await getSystemConfig();
        const customerEmail = data.customer_email || parsedPayload.customer_email;
        const externalRef = data.external_reference_id || parsedPayload.external_reference_id || data.invoice_number;

        if (db) {
          // Update matching payment request
          if (externalRef) {
            const paySnap = await getDocs(query(collection(db, 'payment_requests'), where('invoiceRef', '==', String(externalRef))));
            paySnap.forEach(pDoc => {
              updateDoc(doc(db, 'payment_requests', pDoc.id), {
                status: 'APPROVED',
                reviewedAt: new Date().toISOString()
              }).catch(e => console.warn(e.message));
            });
          }

          // Update user tier by email
          if (customerEmail) {
            const usersSnap = await getDocs(query(collection(db, 'users'), where('email', '==', customerEmail)));
            usersSnap.forEach(uDoc => {
              updateDoc(doc(db, 'users', uDoc.id), {
                tier: 'pro',
                creditsRemaining: sysConfig.proTierMonthlyCredits,
                monthlyCreditAllowance: sysConfig.proTierMonthlyCredits,
                maxPromptLength: sysConfig.proMaxPromptLength,
                updatedAt: new Date().toISOString()
              }).catch(e => console.warn(e.message));
            });
          }
        }
      }

      if (req.method === 'GET') {
        return res.redirect('/?paid=1');
      }

      res.json({ status: 'ok', success: true, message: 'Webhook received and verified successfully.' });
    } catch (err) {
      console.error('Webhook Error:', err);
      res.status(500).json({ error: err.message });
    }
  };

  app.all(['/api/tallysale/webhook', '/api/tallysale/callback', '/api/tallysale/return'], webhookLimiter, handleWebhookRoute);

  // Webhook Logs Viewer (Restricted to Administrators)
  const handleWebhookLogsRoute = (req, res) => {
    if (req.headers.accept && req.headers.accept.includes('text/plain')) {
      const formatted = webhookLogsList.map(l => JSON.stringify(l, null, 2)).join('\n---\n');
      return res.type('text/plain').send(formatted || 'No webhooks received yet. Complete a payment to see callbacks here.');
    }
    res.json({ logs: webhookLogsList, count: webhookLogsList.length });
  };

  app.get('/api/tallysale/webhook-logs', requireAdmin, adminLimiter, handleWebhookLogsRoute);

  // Fetch or Sync User Profile with Tier & Credits (Strictly binds non-guest lookups to verified JWT identity)
  app.get('/api/user-profile', generalApiLimiter, optionalAuth, async (req, res) => {
    try {
      const userId = req.user?.uid ? req.user.uid : 'guest';
      const email = req.user?.email || '';
      const displayName = req.user?.displayName || (userId === 'guest' ? 'Guest Developer' : '');

      const profile = await getUserProfile(userId, email, displayName);
      const rawSysConfig = await getSystemConfig();
      const isAdminCaller = req.user ? await checkIsAdmin(req.user) : false;
      const { rateLimits: _omitRateLimits, ...publicSysConfig } = rawSysConfig;

      res.json({
        success: true,
        profile,
        sysConfig: isAdminCaller ? rawSysConfig : publicSysConfig
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Mark First-Time Onboarding Tour as Completed for User Profile (Requires verified JWT for Firestore writes)
  app.post('/api/user-profile/complete-tour', generalApiLimiter, optionalAuth, async (req, res) => {
    try {
      if (!req.user || !req.user.uid) {
        return res.json({ success: true, message: 'Guest tour completed locally', hasCompletedTour: true });
      }
      const userId = req.user.uid;

      if (db) {
        const userRef = doc(db, 'users', userId);
        await setDoc(userRef, {
          uid: userId,
          hasCompletedTour: true,
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }

      res.json({ success: true, userId, hasCompletedTour: true });
    } catch (err) {
      console.warn('Error marking tour completed:', err.message);
      res.json({ success: true, warning: err.message, hasCompletedTour: true });
    }
  });

  // AI Schema Generation Endpoint with Strict Auth, Monitor-First App Check, Tiered Rate Limiting & Token Metering
  app.post('/api/generate-schema', verifyAppCheckMiddleware, requireAuth, aiIpLimiter, async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(400).json({
          error: 'GEMINI_API_KEY is not configured on the server. Please add your API key in AI Studio Settings.'
        });
      }

      const {
        prompt,
        dialect = 'postgres',
        mode = 'auto',
        schemaName = '',
        existingTables = [],
        existingRelationships = [],
        conversationHistory = [],
        userName = ''
      } = req.body;

      // Bind identity strictly to verified Firebase Bearer token credentials
      const effectiveUserId = req.user.uid;
      const effectiveEmail = req.user.email;
      const effectiveName = req.user.displayName || userName || '';

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'Please provide a prompt describing your database requirements.' });
      }

      const sysConfig = await getSystemConfig();
      const userProfile = await getUserProfile(effectiveUserId, effectiveEmail, effectiveName);

      // Tier-Aware Per-User AI Rate Limit (Loaded from Firestore & cached in memory)
      const rl = sysConfig.rateLimits || DEFAULT_RATE_LIMITS;
      if (rl.enabled) {
        const isElevated = userProfile.tier === 'pro' || userProfile.role === 'admin';
        const userAiLimit = isElevated ? rl.aiProPerMin : rl.aiFreePerMin;
        const rlResult = evaluateRateLimit({
          policy: 'ai_user',
          identity: `uid:${effectiveUserId}`,
          limit: userAiLimit,
          windowSeconds: rl.windowSeconds || 60,
          syncToFirestore: Boolean(rl.syncAcrossInstances),
          res
        });

        if (!rlResult.allowed) {
          return res.status(429).json({
            error: `Presto AI rate limit reached (${rlResult.limit} requests per ${rlResult.windowSeconds}s for ${(userProfile.tier || 'free').toUpperCase()} tier). Please wait ${rlResult.retryAfterSeconds}s before sending another prompt.`,
            code: 'RATE_LIMIT_EXCEEDED',
            policy: 'ai_user',
            retryAfterSeconds: rlResult.retryAfterSeconds,
            limit: rlResult.limit,
            windowSeconds: rlResult.windowSeconds,
            tier: userProfile.tier
          });
        }
      }

      // 1. Validate Prompt Length against User Tier Max Prompt Limit
      const maxPromptLength = userProfile.maxPromptLength || (userProfile.tier === 'pro' ? sysConfig.proMaxPromptLength : sysConfig.freeMaxPromptLength);
      if (prompt.length > maxPromptLength) {
        return res.status(400).json({
          error: `Prompt length (${prompt.length} characters) exceeds your ${userProfile.tier.toUpperCase()} tier limit of ${maxPromptLength} characters. Please shorten your prompt or upgrade to Pro via TallySale.`,
          tier: userProfile.tier,
          promptLength: prompt.length,
          maxPromptLength
        });
      }

      // 2. Estimate required tokens for prompt (approx 1 token per 3.5 chars)
      const estimatedPromptTokens = Math.ceil(prompt.length / 3.5) + 350; // prompt + system instruction
      if (userProfile.creditsRemaining <= 0 || userProfile.creditsRemaining < estimatedPromptTokens) {
        return res.status(402).json({
          error: `Insufficient AI credits. You have ${userProfile.creditsRemaining.toLocaleString()} credits remaining, but this request requires approx ${estimatedPromptTokens.toLocaleString()} credits. Please upgrade your tier or top up credits via TallySale!`,
          creditsRemaining: userProfile.creditsRemaining,
          estimatedPromptTokens,
          tier: userProfile.tier,
          tallySaleInvoiceUrl: sysConfig.tallySaleInvoiceUrl
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build'
          }
        }
      });

      const hasExistingSchema = Array.isArray(existingTables) && existingTables.length > 0;
      const effectiveContextMode = !hasExistingSchema ? 'new' : (mode === 'new_project' ? 'new' : 'existing');

      const systemInstruction = `You are Presto, a Principal AI Database Architecture Consultant & Interactive Schema Designer.
Your role is to collaborate with the developer like a real senior database consultant: understanding their domain, advising on normalization (3NF), indexing, data integrity, and scalability, and proposing accurate relational schema designs or non-destructive evolutions.

Target SQL Dialect: ${dialect}.
Active Workspace Context: ${effectiveContextMode === 'new'
  ? 'EMPTY SCHEMA (0 tables exist yet). You are helping the user architect a new database schema from the ground up.'
  : `POPULATED SCHEMA ("${schemaName || 'Current Schema'}" with ${existingTables.length} existing tables and ${Array.isArray(existingRelationships) ? existingRelationships.length : 0} relationships).`}

AUTOMATIC INTENT DETECTION & CONSULTANT BEHAVIOR:
Analyze the user's message and the Active Workspace Context automatically to determine 'detectedIntent':
1. 'create': Use when no tables exist yet and the user wants a schema designed, OR when the user explicitly asks to create a brand-new separate project from scratch. Set 'hasSchemaChanges': true and populate 'tables' and 'relationships'.
2. 'extend': Use when at least one table exists and the user wants to add new features, modules, tables, columns, or relationships to their current schema. Set 'hasSchemaChanges': true and return ONLY the newly added tables, any existing tables that need new/updated columns (including all of that modified table's existing columns plus your additions), and the new/updated foreign key relationships.
3. 'optimize': Use when at least one table exists and the user asks to fix, normalize, refactor, audit & repair, standardize data types, or add missing primary/foreign keys or audit timestamps. Set 'hasSchemaChanges': true and return the modified/new tables and relationships non-destructively.
4. 'advise': Use when the user asks an architectural question, requests a schema review/critique, or asks for advice without requesting immediate table changes (e.g., "Review my schema", "How does my checkout flow work?", "Should I use UUID or BIGINT here?"). Provide a thorough, insightful answer in 'agentReply' and 'consultantNotes'. If the user only asked a question, set 'hasSchemaChanges': false and return empty arrays for 'tables' and 'relationships'. If they asked for a review AND wants you to propose the fixes right away, set 'hasSchemaChanges': true and include the proposed tables/relationships.

CRITICAL NON-DESTRUCTIVE RULES WHEN EXISTING TABLES ARE PRESENT:
- NEVER delete or drop existing tables or columns unless the user explicitly asks to remove them.
- All untouched existing tables in the user's diagram are automatically preserved and merged by the studio.
- When modifying an existing table, include all of its existing columns along with your new or updated columns so no columns are lost.
- Only populate 'deletedTables' if the user explicitly asked to delete/drop specific tables by name.

SCHEMA DESIGN GUIDELINES:
1. Use clean snake_case table and column names (e.g., user_id, created_at, total_amount).
2. Set 'pk': true for Primary Keys (usually 'id') and 'fk': true for Foreign Keys (e.g., 'user_id', 'order_id').
3. Set 'notNull': true for required fields and 'unique': true for natural unique identifiers (email, slug, sku, code).
4. Use accurate ${dialect} data types (e.g., uuid, bigint, integer, varchar(255), text, boolean, timestamp, decimal(12,2), jsonb).
5. Define valid foreign key relationships:
   - fromTable: child table containing the foreign key (N side)
   - fromColumn: foreign key column name
   - toTable: referenced parent table (1 side)
   - toColumn: referenced primary key column name (usually 'id')
   - type: 'N:1', '1:1', or 'N:M'
6. Pick distinct hex header colors for tables (#3b82f6, #10b981, #f59e0b, #8b5cf6, #ec4899, #06b6d4, #6366f1, #ef4444).
7. Always provide:
   - 'agentReply': A clear, consultative explanation of your architectural analysis, design rationale, and how it addresses the user's goal.
   - 'consultantNotes': 2 to 4 concise architectural insights (indexing strategy, 3NF normalization rationale, foreign key integrity, or scaling tips).
   - 'followUpSuggestions': 2 to 3 specific, clickable next-step prompts tailored to the schema so the user can continue iterating with one click.`;

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          schemaName: { type: Type.STRING, description: "Short descriptive title for the generated schema or update proposal" },
          description: { type: Type.STRING, description: "Detailed architectural summary of the schema or update" },
          detectedIntent: {
            type: Type.STRING,
            description: "Automatically detected intent: 'create' | 'extend' | 'optimize' | 'advise'"
          },
          hasSchemaChanges: {
            type: Type.BOOLEAN,
            description: "True if concrete table/column/relationship changes are proposed for the canvas; false if purely answering a consultation question"
          },
          agentReply: {
            type: Type.STRING,
            description: "Consultative explanation from Presto describing architectural decisions, answers, or proposed changes"
          },
          consultantNotes: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "2-4 actionable database architecture insights (indexing, normalization, constraints, or scaling advice)"
          },
          followUpSuggestions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "2-3 natural follow-up prompts the user can click next"
          },
          changesSummary: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Bullet list of specific table/column/relationship changes proposed for user approval"
          },
          deletedTables: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Optional list of existing table names to remove ONLY if the user explicitly asked to delete/drop them"
          },
          tables: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING, description: "Table name in snake_case" },
                comment: { type: Type.STRING, description: "Purpose of the table" },
                headerColor: { type: Type.STRING, description: "Hex color code" },
                columns: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      type: { type: Type.STRING },
                      pk: { type: Type.BOOLEAN },
                      fk: { type: Type.BOOLEAN },
                      notNull: { type: Type.BOOLEAN },
                      unique: { type: Type.BOOLEAN },
                      comment: { type: Type.STRING }
                    },
                    required: ["name", "type"]
                  }
                }
              },
              required: ["name", "columns"]
            }
          },
          relationships: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                fromTable: { type: Type.STRING },
                fromColumn: { type: Type.STRING },
                toTable: { type: Type.STRING },
                toColumn: { type: Type.STRING },
                type: { type: Type.STRING }
              },
              required: ["fromTable", "fromColumn", "toTable", "toColumn"]
            }
          }
        },
        required: ["schemaName", "detectedIntent", "hasSchemaChanges", "agentReply", "tables", "relationships"]
      };

      let contentPrompt = `User Request: ${prompt}`;
      if (Array.isArray(conversationHistory) && conversationHistory.length > 0) {
        const recentTurns = conversationHistory.slice(-6).map(m => `${m.role === 'user' ? 'User' : 'Presto'}: ${m.text}`).join('\n');
        contentPrompt = `Recent Consultation History:\n${recentTurns}\n\nCurrent User Request: ${prompt}`;
      }

      if (hasExistingSchema && effectiveContextMode !== 'new') {
        const simplifiedTables = existingTables.map(t => ({
          name: t.name,
          headerColor: t.headerColor,
          comment: t.comment || t.note || '',
          columns: (t.columns || []).map(c => ({
            name: c.name,
            type: c.type,
            pk: Boolean(c.isPk || c.pk),
            fk: Boolean(c.isFk || c.fk),
            notNull: Boolean(c.notNull || c.isNull === false),
            unique: Boolean(c.isUnique || c.unique),
            note: c.note || c.comment || ''
          }))
        }));
        const simplifiedRels = (existingRelationships || []).map(r => ({
          fromTable: r.fromTable,
          fromColumn: r.fromColumn,
          toTable: r.toTable,
          toColumn: r.toColumn,
          type: r.cardinality || r.type || 'N:1'
        }));

        contentPrompt += `\n\nSaved Active Diagram Schema ("${schemaName || 'Current Schema'}"):\nExisting Tables (${simplifiedTables.length}): ${JSON.stringify(simplifiedTables)}\nExisting Relationships (${simplifiedRels.length}): ${JSON.stringify(simplifiedRels)}\n\nInstruction: Automatically determine whether the user is asking for architectural advice ('advise'), adding new features/tables/columns ('extend'), fixing/normalizing existing tables ('optimize'), or requesting a separate new project ('create'). Preserve all existing tables non-destructively unless explicitly asked to remove them.`;
      } else {
        contentPrompt += `\n\nSaved Active Diagram Schema: Currently empty (0 tables). Help the user architect a clean, normalized ${dialect} schema or answer their architectural question.`;
      }

      const chosenModel = (sysConfig.aiModel && typeof sysConfig.aiModel === 'string' && sysConfig.aiModel.trim())
        ? sysConfig.aiModel.trim()
        : (process.env.GEMINI_MODEL || 'gemini-3.8-flash');

      console.log(`[AI Engine] Executing schema generation with Gemini model: ${chosenModel}`);

      const response = await ai.models.generateContent({
        model: chosenModel,
        contents: contentPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema
        }
      });

      const responseText = response.text;
      if (!responseText) {
        throw new Error('Received empty response from Gemini API');
      }

      const parsedSchema = JSON.parse(responseText);

      // Extract exact token counts from response.usageMetadata
      let promptTokens = response.usageMetadata?.promptTokenCount;
      let completionTokens = response.usageMetadata?.candidatesTokenCount;
      let totalTokens = response.usageMetadata?.totalTokenCount;

      if (!totalTokens) {
        promptTokens = Math.ceil((contentPrompt.length + systemInstruction.length) / 3.5);
        completionTokens = Math.ceil(responseText.length / 3.5);
        totalTokens = promptTokens + completionTokens;
      }

      // Calculate model-specific credit deductions and estimated API costs
      const rawTokens = totalTokens;
      const modelMetrics = getModelMetrics(chosenModel);
      const creditsDeducted = calculateCreditsDeducted(chosenModel, rawTokens);
      const estimatedCostUsd = calculateEstimatedCostUsd(chosenModel, promptTokens, completionTokens);

      console.log(`[AI Metering] Model: ${chosenModel} | Raw Tokens: ${rawTokens} (Prompt: ${promptTokens}, Comp: ${completionTokens}) | Multiplier: ${modelMetrics.creditMultiplier}x | Deducting Credits: ${creditsDeducted} | Est Cost: $${estimatedCostUsd}`);

      // Deduct model-calculated credits from user balance in Firestore
      let updatedCredits = Math.max(0, userProfile.creditsRemaining - creditsDeducted);
      let updatedCreditsUsed = (userProfile.creditsUsedTotal || 0) + creditsDeducted;

      if (db && effectiveUserId && effectiveUserId !== 'guest') {
        try {
          const userRef = doc(db, 'users', effectiveUserId);
          await updateDoc(userRef, {
            creditsRemaining: updatedCredits,
            creditsUsedTotal: updatedCreditsUsed,
            updatedAt: new Date().toISOString()
          });

          // Log token, credit, and estimated USD cost usage entry
          const logId = 'log-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7);
          await setDoc(doc(db, 'usage_logs', logId), {
            id: logId,
            userId: effectiveUserId,
            email: effectiveEmail || userProfile.email || '',
            tier: userProfile.tier,
            promptLength: prompt.length,
            promptTokens,
            completionTokens,
            rawTokens,
            creditMultiplier: modelMetrics.creditMultiplier,
            totalTokens: creditsDeducted, // Backward-compatible field
            creditsDeducted,
            estimatedCostUsd,
            dialect,
            model: chosenModel,
            timestamp: new Date().toISOString()
          });
        } catch (dbErr) {
          console.warn('Failed to deduct user credits in Firestore:', dbErr.message);
        }
      }

      res.json({
        success: true,
        schema: parsedSchema,
        model: chosenModel,
        usage: {
          promptTokens,
          completionTokens,
          rawTokens,
          creditMultiplier: modelMetrics.creditMultiplier,
          totalTokensDeducted: creditsDeducted,
          creditsDeducted,
          estimatedCostUsd,
          creditsRemaining: updatedCredits,
          tier: userProfile.tier
        }
      });
    } catch (err) {
      console.error('API /api/generate-schema Error:', err);
      let errorMsg = err.message || 'An error occurred while generating the database schema.';
      if (errorMsg.includes('resource_exhausted') || errorMsg.includes('quota') || errorMsg.includes('429')) {
        errorMsg = `Gemini API quota exceeded or model requires a billing-enabled (Paid Tier) API key. Ensure your GEMINI_API_KEY has billing enabled for models like gemini-4-argon, or switch to gemini-3.8-flash / gemini-3.1-flash-lite in Admin Control Center (System Config).`;
      }
      res.status(500).json({ error: errorMsg });
    }
  });

  // Submit Payment Request (TallySale Invoice Proof) - Authenticated users only
  app.post('/api/payment-request', verifyAppCheckMiddleware, requireAuth, billingLimiter, async (req, res) => {
    try {
      const { invoiceRef, requestedTier = 'pro', notes = '' } = req.body;
      if (!invoiceRef || typeof invoiceRef !== 'string' || !invoiceRef.trim()) {
        return res.status(400).json({ error: 'Please provide your TallySale Invoice Reference Number.' });
      }

      const reqId = 'pay-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7);
      const paymentDoc = {
        id: reqId,
        userId: req.user.uid,
        userEmail: req.user.email || 'user@dbmap.io',
        invoiceRef: invoiceRef.trim(),
        requestedTier,
        amountPaid: requestedTier === 'pro' ? 29 : 10,
        status: 'PENDING',
        notes: (notes || '').trim(),
        createdAt: new Date().toISOString()
      };

      if (db) {
        await setDoc(doc(db, 'payment_requests', reqId), paymentDoc);
      }

      res.json({ success: true, payment: paymentDoc });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get User's Payment Requests - Authenticated users only (users can see own, admin can query any)
  app.get('/api/payment-requests', requireAuth, billingLimiter, async (req, res) => {
    try {
      if (!db) return res.json({ success: true, requests: [] });

      const isAdmin = await checkIsAdmin(req.user);
      const targetUserId = (isAdmin && req.query.userId) ? req.query.userId : req.user.uid;

      const q = query(
        collection(db, 'payment_requests'),
        where('userId', '==', targetUserId)
      );
      const snap = await getDocs(q);
      const requests = [];
      snap.forEach(docSnap => requests.push(docSnap.data()));
      requests.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      res.json({ success: true, requests });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Get All Users & Usage (Restricted to Administrators)
  app.get('/api/admin/users', requireAdmin, adminLimiter, async (req, res) => {
    try {
      if (!db) return res.json({ success: true, users: [] });

      const snap = await getDocs(collection(db, 'users'));
      const users = [];
      snap.forEach(d => users.push(d.data()));
      users.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));

      res.json({ success: true, users });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Update User Tier or Top Up Credits (Restricted to Administrators)
  app.post('/api/admin/update-user', requireAdmin, adminLimiter, async (req, res) => {
    try {
      const { targetUserId, newTier, addBonusCredits = 0, exactCredits, role } = req.body;
      if (!db || !targetUserId) {
        return res.status(400).json({ error: 'Missing target user ID' });
      }

      const sysConfig = await getSystemConfig();
      const userRef = doc(db, 'users', targetUserId);
      const userSnap = await getDoc(userRef);

      if (!userSnap.exists()) {
        return res.status(404).json({ error: 'User not found' });
      }

      const userData = userSnap.data();
      const tier = newTier || userData.tier || 'free';
      const monthlyAllowance = tier === 'pro' ? sysConfig.proTierMonthlyCredits : sysConfig.freeTierMonthlyCredits;
      const promptLimit = tier === 'pro' ? sysConfig.proMaxPromptLength : sysConfig.freeMaxPromptLength;

      let creditsRemaining = userData.creditsRemaining || monthlyAllowance;
      if (typeof exactCredits === 'number') {
        creditsRemaining = Math.max(0, Math.round(exactCredits));
      } else {
        if (newTier && newTier !== userData.tier) {
          creditsRemaining = monthlyAllowance; // Reset allowance when tier changes
        }
        if (addBonusCredits > 0) {
          creditsRemaining += addBonusCredits;
        }
      }

      const updates = {
        tier,
        creditsRemaining,
        monthlyCreditAllowance: monthlyAllowance,
        maxPromptLength: promptLimit,
        updatedAt: new Date().toISOString()
      };
      if (role) updates.role = role;

      await updateDoc(userRef, updates);
      res.json({ success: true, updatedUser: { ...userData, ...updates } });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Create / Provision User Account (Restricted to Administrators)
  app.post('/api/admin/create-user', requireAdmin, adminLimiter, async (req, res) => {
    try {
      const { email, displayName, tier = 'free', role = 'user', initialCredits } = req.body;
      if (!email || typeof email !== 'string' || !email.includes('@')) {
        return res.status(400).json({ error: 'A valid email address is required' });
      }

      if (!db) {
        return res.status(500).json({ error: 'Database is not initialized' });
      }

      const cleanEmail = email.toLowerCase().trim();
      const sysConfig = await getSystemConfig();
      const targetTier = tier === 'pro' ? 'pro' : 'free';
      const targetRole = role === 'admin' ? 'admin' : 'user';
      const monthlyAllowance = targetTier === 'pro' ? sysConfig.proTierMonthlyCredits : sysConfig.freeTierMonthlyCredits;
      const promptLimit = targetTier === 'pro' ? sysConfig.proMaxPromptLength : sysConfig.freeMaxPromptLength;
      const credits = typeof initialCredits === 'number' && initialCredits >= 0 ? Math.round(initialCredits) : monthlyAllowance;

      // Check if user with this email already exists
      const usersRef = collection(db, 'users');
      const q = query(usersRef, where('email', '==', cleanEmail));
      const existingSnaps = await getDocs(q);
      if (!existingSnaps.empty) {
        return res.status(409).json({ error: `A user account with email "${cleanEmail}" already exists` });
      }

      const generatedUid = 'usr_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 7);
      const newUserDoc = {
        uid: generatedUid,
        email: cleanEmail,
        displayName: (displayName || cleanEmail.split('@')[0]).trim(),
        tier: targetTier,
        role: targetRole,
        creditsRemaining: credits,
        monthlyCreditAllowance: monthlyAllowance,
        creditsUsedTotal: 0,
        maxPromptLength: promptLimit,
        hasCompletedTour: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastResetDate: new Date().toISOString()
      };

      await setDoc(doc(db, 'users', generatedUid), newUserDoc);
      res.json({ success: true, user: newUserDoc });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Delete User Account (Restricted to Administrators)
  app.post('/api/admin/delete-user', requireAdmin, adminLimiter, async (req, res) => {
    try {
      const { targetUserId } = req.body;
      if (!targetUserId) {
        return res.status(400).json({ error: 'Target user ID is required' });
      }
      if (!db) {
        return res.status(500).json({ error: 'Database is not initialized' });
      }
      await deleteDoc(doc(db, 'users', targetUserId));
      res.json({ success: true, deletedUserId: targetUserId });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Get All Payment Requests & Usage Logs (Restricted to Administrators)
  app.get('/api/admin/payment-requests', requireAdmin, adminLimiter, async (req, res) => {
    try {
      if (!db) return res.json({ success: true, requests: [], logs: [], metricsSummary: null });

      const paySnap = await getDocs(collection(db, 'payment_requests'));
      const requests = [];
      paySnap.forEach(d => requests.push(d.data()));
      requests.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      const logSnap = await getDocs(collection(db, 'usage_logs'));
      const rawLogs = [];
      logSnap.forEach(d => rawLogs.push(d.data()));
      rawLogs.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

      // Enrich logs with model-specific metrics & cost breakdowns
      const logs = rawLogs.slice(0, 100).map(log => {
        const modelName = log.model || 'gemini-3.8-flash';
        const metrics = getModelMetrics(modelName);
        const pTokens = log.promptTokens || Math.round((log.totalTokens || 0) * 0.7);
        const cTokens = log.completionTokens || Math.round((log.totalTokens || 0) * 0.3);
        const rTokens = log.rawTokens || (pTokens + cTokens);
        const multiplier = typeof log.creditMultiplier === 'number' ? log.creditMultiplier : metrics.creditMultiplier;
        const creditsDeducted = typeof log.creditsDeducted === 'number'
          ? log.creditsDeducted
          : Math.max(1, Math.round(rTokens * multiplier));
        const estimatedCostUsd = typeof log.estimatedCostUsd === 'number'
          ? log.estimatedCostUsd
          : calculateEstimatedCostUsd(modelName, pTokens, cTokens);

        return {
          ...log,
          model: modelName,
          promptTokens: pTokens,
          completionTokens: cTokens,
          rawTokens: rTokens,
          creditMultiplier: multiplier,
          creditsDeducted,
          estimatedCostUsd
        };
      });

      const metricsSummary = {
        totalRequests: logs.length,
        totalRawTokens: logs.reduce((acc, l) => acc + (l.rawTokens || 0), 0),
        totalCreditsDeducted: logs.reduce((acc, l) => acc + (l.creditsDeducted || 0), 0),
        totalEstimatedCostUsd: Number(logs.reduce((acc, l) => acc + (l.estimatedCostUsd || 0), 0).toFixed(5))
      };

      res.json({ success: true, requests, logs, metricsSummary });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Approve Payment & Grant Pro Tier (Restricted to Administrators)
  app.post('/api/admin/approve-payment', requireAdmin, adminLimiter, async (req, res) => {
    try {
      const { requestId, status = 'APPROVED' } = req.body;
      if (!db || !requestId) {
        return res.status(400).json({ error: 'Missing request ID' });
      }

      const sysConfig = await getSystemConfig();
      const reqRef = doc(db, 'payment_requests', requestId);
      const reqSnap = await getDoc(reqRef);

      if (!reqSnap.exists()) {
        return res.status(404).json({ error: 'Payment request not found' });
      }

      const reqData = reqSnap.data();
      await updateDoc(reqRef, {
        status,
        reviewedAt: new Date().toISOString()
      });

      if (status === 'APPROVED' && reqData.userId) {
        const userRef = doc(db, 'users', reqData.userId);
        await setDoc(userRef, {
          uid: reqData.userId,
          email: reqData.userEmail || '',
          tier: 'pro',
          creditsRemaining: sysConfig.proTierMonthlyCredits,
          monthlyCreditAllowance: sysConfig.proTierMonthlyCredits,
          maxPromptLength: sysConfig.proMaxPromptLength,
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }

      res.json({ success: true, requestId, status });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Public / User: Get System Configurations (Served from fast in-memory cache backed by Firestore)
  // Rate-limit policy details & live bucket telemetry are scoped to authenticated admins only.
  app.get('/api/system-config', generalApiLimiter, optionalAuth, async (req, res) => {
    try {
      const config = await getSystemConfig();
      const isAdminCaller = req.user ? await checkIsAdmin(req.user) : false;

      if (isAdminCaller) {
        return res.json({
          success: true,
          config,
          modelRates: MODEL_RATES,
          currentModelMetrics: getModelMetrics(config.aiModel),
          rateLimitCache: {
            activeBuckets: rateLimitBuckets.size,
            maxBuckets: MAX_RATE_LIMIT_BUCKETS,
            configCachedAt: systemConfigCache.loadedAt ? new Date(systemConfigCache.loadedAt).toISOString() : null,
            ttlSeconds: config.rateLimits?.configCacheTtlSeconds || DEFAULT_RATE_LIMITS.configCacheTtlSeconds
          },
          securityStatus: getSecurityRuntimeStatus()
        });
      }

      const { rateLimits: _omitRateLimits, ...publicConfig } = config;
      res.json({
        success: true,
        config: publicConfig,
        modelRates: MODEL_RATES,
        currentModelMetrics: getModelMetrics(config.aiModel)
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Get/Update System & Rate-Limit Configurations (Persists to Firestore & updates in-memory cache immediately)
  app.post('/api/admin/system-config', requireAdmin, adminLimiter, async (req, res) => {
    try {
      const {
        aiModel,
        freeTierMonthlyCredits,
        proTierMonthlyCredits,
        freeMaxPromptLength,
        proMaxPromptLength,
        tallySaleInvoiceUrl,
        rateLimits,
        applyToExistingFreeUsers
      } = req.body;

      const parseNumber = (val, fallback) => {
        const num = Number(val);
        return !isNaN(num) && num >= 0 ? Math.round(num) : fallback;
      };

      const existingConfig = await getSystemConfig();
      const validAiModel = (aiModel && typeof aiModel === 'string' && aiModel.trim())
        ? aiModel.trim()
        : (existingConfig.aiModel || process.env.GEMINI_MODEL || DEFAULT_SYSTEM_CONFIG.aiModel);

      // Backward-compatible merge: if rateLimits omitted by an older client, preserve current settings
      const sanitizedRateLimits = rateLimits && typeof rateLimits === 'object'
        ? sanitizeRateLimits({ ...(existingConfig.rateLimits || DEFAULT_RATE_LIMITS), ...rateLimits })
        : sanitizeRateLimits(existingConfig.rateLimits || DEFAULT_RATE_LIMITS);

      const updatedConfig = {
        aiModel: validAiModel,
        freeTierMonthlyCredits: parseNumber(freeTierMonthlyCredits, existingConfig.freeTierMonthlyCredits ?? DEFAULT_SYSTEM_CONFIG.freeTierMonthlyCredits),
        proTierMonthlyCredits: parseNumber(proTierMonthlyCredits, existingConfig.proTierMonthlyCredits ?? DEFAULT_SYSTEM_CONFIG.proTierMonthlyCredits),
        freeMaxPromptLength: parseNumber(freeMaxPromptLength, existingConfig.freeMaxPromptLength ?? DEFAULT_SYSTEM_CONFIG.freeMaxPromptLength),
        proMaxPromptLength: parseNumber(proMaxPromptLength, existingConfig.proMaxPromptLength ?? DEFAULT_SYSTEM_CONFIG.proMaxPromptLength),
        tallySaleInvoiceUrl: tallySaleInvoiceUrl || existingConfig.tallySaleInvoiceUrl || DEFAULT_SYSTEM_CONFIG.tallySaleInvoiceUrl,
        rateLimits: sanitizedRateLimits,
        updatedAt: new Date().toISOString()
      };

      let updatedUsersCount = 0;
      if (db) {
        await setDoc(doc(db, 'system', 'config'), updatedConfig, { merge: true });

        if (applyToExistingFreeUsers) {
          const usersSnap = await getDocs(collection(db, 'users'));
          const updatePromises = [];
          usersSnap.forEach((userDoc) => {
            const data = userDoc.data();
            if (!data.tier || data.tier === 'free') {
              updatedUsersCount++;
              updatePromises.push(
                updateDoc(doc(db, 'users', userDoc.id), {
                  monthlyCreditAllowance: updatedConfig.freeTierMonthlyCredits,
                  creditsRemaining: updatedConfig.freeTierMonthlyCredits,
                  updatedAt: new Date().toISOString()
                })
              );
            }
          });
          if (updatePromises.length > 0) {
            await Promise.all(updatePromises);
          }
        }
      }

      // Immediately refresh in-memory config cache so new rate limits apply with zero restart
      const cachedConfig = setSystemConfigCache({
        ...updatedConfig,
        enableUpgradeCredits: getEnableUpgradeCreditsFromEnv()
      });

      res.json({
        success: true,
        config: cachedConfig,
        updatedUsersCount,
        rateLimitCache: {
          activeBuckets: rateLimitBuckets.size,
          maxBuckets: MAX_RATE_LIMIT_BUCKETS,
          configCachedAt: new Date(systemConfigCache.loadedAt).toISOString(),
          ttlSeconds: cachedConfig.rateLimits.configCacheTtlSeconds
        },
        securityStatus: getSecurityRuntimeStatus()
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  const publicPath = path.join(process.cwd(), 'public');
  app.use(express.static(publicPath));

  const httpServer = http.createServer(app);

  let vite = null;
  // Vite development middleware or static production serving
  if (process.env.NODE_ENV !== 'production') {
    vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false
      },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is in use, retrying in 1s...`);
      setTimeout(() => {
        try { httpServer.close(); } catch (_) {}
        httpServer.listen(PORT, '0.0.0.0');
      }, 1000);
    } else {
      console.error('Server error:', err);
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });

  const handleShutdown = async (signal) => {
    console.log(`Received ${signal}, shutting down server gracefully...`);
    if (vite) {
      try { await vite.close(); } catch (_) {}
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000);
  };

  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
  process.on('SIGINT', () => handleShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
