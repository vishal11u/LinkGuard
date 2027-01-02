import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const SERVER_FILE = (() => {
  try {
    if (typeof import.meta !== 'undefined' && typeof import.meta.url === 'string' && import.meta.url) {
      return fileURLToPath(import.meta.url);
    }
  } catch {
    // ignore in CommonJS bundles where import.meta.url is unavailable
  }
  return '';
})();
const SERVER_DIR = SERVER_FILE ? path.dirname(SERVER_FILE) : process.cwd();

const PORT = Number(process.env.PORT || 3000);
const MODEL = 'gemini-helium';
const FREE_GUEST_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;
const GUEST_RATE_LIMIT = 20;
const QUOTA_CONSUME_RATE_LIMIT = 25;
const KEY_VALIDATE_RATE_LIMIT = 6;
function parsePositiveIntEnv(name: string, fallback: number, maxAllowed = 1_000_000): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, maxAllowed);
}

const AUTH_RATE_LIMIT = parsePositiveIntEnv('AI_RATE_LIMIT_PER_MIN', 10, 120);
const AI_DAILY_LIMIT = parsePositiveIntEnv('AI_DAILY_LIMIT', 25, 10_000);
const AI_MONTHLY_LIMIT = parsePositiveIntEnv('AI_MONTHLY_LIMIT', 250, 100_000);
const AI_VIDEO_SCRIPT_MONTHLY_LIMIT = parsePositiveIntEnv('AI_VIDEO_SCRIPT_MONTHLY_LIMIT', 25, 10_000);
const AI_GLOBAL_DAILY_LIMIT = parsePositiveIntEnv('AI_GLOBAL_DAILY_LIMIT', 1000, 1_000_000);
const TOKEN_CACHE_TTL_MS = 5 * 60_000;
const GUEST_COOKIE_NAME = 'lg_gid';
const QUOTA_STORE_DIR = process.env.VERCEL
  ? path.join('/tmp', 'linkguard-runtime')
  : path.resolve(SERVER_DIR, '.runtime');
const QUOTA_STORE_PATH = path.join(QUOTA_STORE_DIR, 'guest-quota.json');
const SUBSCRIPTION_STORE_PATH = path.join(QUOTA_STORE_DIR, 'subscriptions.json');
const AI_USAGE_STORE_PATH = path.join(QUOTA_STORE_DIR, 'ai-usage.json');
const WEBHOOK_LOG_STORE_PATH = path.join(QUOTA_STORE_DIR, 'dodo-webhooks.json');
const GUEST_SECRET_PATH = path.join(QUOTA_STORE_DIR, 'guest-secret');
const MAX_QUOTA_KEYS = 10_000;
const MAX_WEBHOOK_LOG_ENTRIES = 100;
const MAX_WEBHOOK_STREAMS_PER_USER = 5;
const WEBHOOK_HEARTBEAT_MS = 25_000;
const DODO_LIVE_API_BASE = 'https://live.dodopayments.com';
const DODO_TEST_API_BASE = 'https://test.dodopayments.com';
const DODO_WEBHOOK_TOLERANCE_SEC = 300;
const DODO_SUBSCRIPTION_ID_RE = /^sub_[A-Za-z0-9_-]{6,120}$/;
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;
const DEVICE_FP_RE = /^[a-f0-9]{32,128}$/i;
const ALLOWED_QUOTA_ACTIONS = new Set([
  'url_scan',
  'deep_scan',
  'ai_brief',
  'ai_message',
  'ai_ask',
  'ai_video_script',
]);

export function loadOrCreateGuestSecret(secretPath = GUEST_SECRET_PATH): string {
  const envSecret = process.env.GUEST_QUOTA_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(existing)) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    const tmpPath = `${secretPath}.tmp`;
    fs.writeFileSync(tmpPath, generated, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, secretPath);
    try {
      fs.chmodSync(secretPath, 0o600);
    } catch {
      // ignore chmod failures on filesystems that don't support POSIX modes
    }
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const GUEST_HMAC_SECRET = loadOrCreateGuestSecret();
export const EXTENSION_TOKEN_PREFIX = 'lgext_';
export const EXTENSION_TOKEN_TTL_MS = 7 * 24 * 60 * 60_000;
const EXTENSION_TOKEN_DOMAIN_TAG = 'lgext-v1:';
const EXTENSION_TOKEN_RE = /^lgext_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function getExtensionTokenSecret(secretOverride?: string): string {
  if (secretOverride && secretOverride.length >= 16) return secretOverride;
  const envExtSecret = process.env.EXTENSION_AUTH_SECRET?.trim();
  if (envExtSecret && envExtSecret.length >= 16) return envExtSecret;
  return GUEST_HMAC_SECRET;
}

export function signExtensionToken(
  user: VerifiedUser,
  options?: { secret?: string; nowMs?: number; ttlMs?: number }
): { token: string; expiresAt: number } {
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? EXTENSION_TOKEN_TTL_MS;
  const expiresAt = nowMs + ttlMs;
  const payloadJson = JSON.stringify({
    uid: user.uid,
    email: user.email || '',
    exp: expiresAt,
  });
  const payloadB64 = Buffer.from(payloadJson, 'utf8').toString('base64url');
  const key = getExtensionTokenSecret(options?.secret);
  const sigB64 = crypto
    .createHmac('sha256', key)
    .update(`${EXTENSION_TOKEN_DOMAIN_TAG}${payloadB64}`, 'utf8')
    .digest('base64url');
  return {
    token: `${EXTENSION_TOKEN_PREFIX}${payloadB64}.${sigB64}`,
    expiresAt,
  };
}

export function verifyExtensionToken(
  token: string,
  options?: { secret?: string; nowMs?: number }
): VerifiedUser | null {
  if (!token || token.length > 1024 || !EXTENSION_TOKEN_RE.test(token)) return null;
  const withoutPrefix = token.slice(EXTENSION_TOKEN_PREFIX.length);
  const dotIdx = withoutPrefix.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = withoutPrefix.slice(0, dotIdx);
  const sigB64 = withoutPrefix.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const key = getExtensionTokenSecret(options?.secret);
  const expectedSigB64 = crypto
    .createHmac('sha256', key)
    .update(`${EXTENSION_TOKEN_DOMAIN_TAG}${payloadB64}`, 'utf8')
    .digest('base64url');

  try {
    const providedBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: unknown;
      email?: unknown;
      exp?: unknown;
    };
    if (typeof parsed?.uid !== 'string' || parsed.uid.length < 4 || parsed.uid.length > 128) {
      return null;
    }
    if (typeof parsed?.exp !== 'number' || !Number.isFinite(parsed.exp)) {
      return null;
    }
    const nowMs = options?.nowMs ?? Date.now();
    if (parsed.exp <= nowMs) return null;

    return {
      uid: parsed.uid,
      email: typeof parsed.email === 'string' ? parsed.email.trim().toLowerCase().slice(0, 160) : '',
    };
  } catch {
    return null;
  }
}

function parseAllowedExtensionOrigins(): Set<string> {
  const raw = process.env.ALLOWED_EXTENSION_ORIGINS ?? '';
  const set = new Set<string>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim().replace(/\/+$/, '');
    if (trimmed.startsWith('chrome-extension://') && /^chrome-extension:\/\/[a-p]{32}$/.test(trimmed)) {
      set.add(trimmed);
    }
  }
  return set;
}

const ALLOWED_EXTENSION_ORIGINS = parseAllowedExtensionOrigins();

export function isOriginAllowedForCors(origin: string | undefined, req: Pick<Request, 'headers'>): boolean {
  if (!origin) return false;
  const normalized = origin.trim().replace(/\/+$/, '');
  if (!normalized) return false;
  if (ALLOWED_EXTENSION_ORIGINS.has(normalized)) return true;
  const appUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (appUrl && normalized === appUrl) return true;
  const fwdHost = typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'].split(',')[0].trim() : '';
  const host = fwdHost || (typeof req.headers.host === 'string' ? req.headers.host.trim() : '');
  if (host) {
    try {
      if (new URL(normalized).host === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

function loadFirebaseWebApiKey(): string {
  if (process.env.FIREBASE_WEB_API_KEY?.trim()) return process.env.FIREBASE_WEB_API_KEY.trim();
  try {
    const candidates = [
      path.resolve(SERVER_DIR, 'firebase-applet-config.json'),
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ];
    for (const cfgPath of candidates) {
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        return typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '';
      }
    }
  } catch {
    // ignore missing config
  }
  return '';
}

const FIREBASE_WEB_API_KEY = loadFirebaseWebApiKey();

interface QuotaEntry {
  used: number;
  updatedAt: number;
}

type BillingInterval = 'monthly' | 'yearly';
type SubscriptionStatusValue =
  | 'none'
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'incomplete';

interface VerifiedUser {
  uid: string;
  email: string;
}

interface StoredSubscription {
  uid: string;
  email: string;
  customerId: string;
  subscriptionId: string;
  status: SubscriptionStatusValue;
  interval: BillingInterval | null;
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  updatedAt: number;
}

export interface AiUsageLimits {
  perMinute: number;
  daily: number;
  monthly: number;
  videoScriptsMonthly: number;
  globalDaily: number;
}

export interface AiQuotaSnapshot {
  dailyUsed: number;
  dailyLimit: number;
  dailyRemaining: number;
  monthlyUsed: number;
  monthlyLimit: number;
  monthlyRemaining: number;
  videoScriptsUsed: number;
  videoScriptsLimit: number;
  videoScriptsRemaining: number;
  perMinuteLimit: number;
  dayKey: string;
  monthKey: string;
}

type AiEndpointKind = 'general' | 'video_script';

interface AiUsageRecord {
  dayKey: string;
  dayUsed: number;
  monthKey: string;
  monthUsed: number;
  videoScriptsUsed: number;
  updatedAt: number;
}

const DEFAULT_AI_LIMITS: AiUsageLimits = {
  perMinute: AUTH_RATE_LIMIT,
  daily: AI_DAILY_LIMIT,
  monthly: AI_MONTHLY_LIMIT,
  videoScriptsMonthly: AI_VIDEO_SCRIPT_MONTHLY_LIMIT,
  globalDaily: AI_GLOBAL_DAILY_LIMIT,
};

const rateBuckets = new Map<string, number[]>();
const guestUsageByKey = new Map<string, QuotaEntry>();
const verifiedTokenCache = new Map<string, { user: VerifiedUser; expiresAt: number }>();
const subscriptionByUid = new Map<string, StoredSubscription>();
const dodoSyncThrottleByUid = new Map<string, number>();
const aiUsageByUid = new Map<string, AiUsageRecord>();
let globalAiDaily: { dayKey: string; used: number } = { dayKey: '', used: 0 };

function loadGuestQuotaStore(): void {
  try {
    if (!fs.existsSync(QUOTA_STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(QUOTA_STORE_PATH, 'utf8')) as {
      entries?: Record<string, { used?: unknown; updatedAt?: unknown }>;
    };
    if (!raw?.entries || typeof raw.entries !== 'object') return;
    for (const [k, v] of Object.entries(raw.entries)) {
      if (typeof k !== 'string' || !k.includes(':')) continue;
      const used = Number(v?.used);
      const updatedAt = Number(v?.updatedAt);
      if (Number.isFinite(used) && used > 0) {
        guestUsageByKey.set(k, {
          used: Math.min(Math.floor(used), FREE_GUEST_LIMIT),
          updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
        });
      }
    }
  } catch {
    // ignore corrupted store and start fresh
  }
}

let quotaSaveTimer: ReturnType<typeof setTimeout> | null = null;

function flushGuestQuotaStore(): void {
  try {
    if (guestUsageByKey.size > MAX_QUOTA_KEYS) {
      const sorted = Array.from(guestUsageByKey.entries()).sort((a, b) => a[1].updatedAt - b[1].updatedAt);
      const dropCount = guestUsageByKey.size - MAX_QUOTA_KEYS;
      for (let i = 0; i < dropCount; i++) {
        guestUsageByKey.delete(sorted[i][0]);
      }
    }
    fs.mkdirSync(QUOTA_STORE_DIR, { recursive: true });
    const payload = {
      version: 1,
      entries: Object.fromEntries(guestUsageByKey.entries()),
    };
    const tmpPath = `${QUOTA_STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmpPath, QUOTA_STORE_PATH);
  } catch {
    // non-fatal; in-memory enforcement remains active
  }
}

function scheduleGuestQuotaFlush(): void {
  if (quotaSaveTimer) return;
  quotaSaveTimer = setTimeout(() => {
    quotaSaveTimer = null;
    flushGuestQuotaStore();
  }, 150);
}

loadGuestQuotaStore();

function getUtcDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function getUtcMonthKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 7);
}

function secondsUntilNextUtcDay(nowMs = Date.now()): number {
  const now = new Date(nowMs);
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.ceil((next - nowMs) / 1000));
}

function secondsUntilNextUtcMonth(nowMs = Date.now()): number {
  const now = new Date(nowMs);
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return Math.max(60, Math.ceil((next - nowMs) / 1000));
}

function loadAiUsageStore(): void {
  try {
    if (!fs.existsSync(AI_USAGE_STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(AI_USAGE_STORE_PATH, 'utf8')) as {
      globalDaily?: { dayKey?: unknown; used?: unknown };
      users?: Record<string, Partial<AiUsageRecord>>;
    };
    const today = getUtcDayKey();
    const month = getUtcMonthKey();
    if (
      raw?.globalDaily &&
      raw.globalDaily.dayKey === today &&
      Number.isFinite(Number(raw.globalDaily.used))
    ) {
      globalAiDaily = { dayKey: today, used: Math.max(0, Math.floor(Number(raw.globalDaily.used))) };
    }
    if (raw?.users && typeof raw.users === 'object') {
      for (const [uid, rec] of Object.entries(raw.users)) {
        if (!uid || !rec || typeof rec !== 'object') continue;
        const recDay = typeof rec.dayKey === 'string' ? rec.dayKey : '';
        const recMonth = typeof rec.monthKey === 'string' ? rec.monthKey : '';
        if (recMonth !== month && recDay !== today) continue;
        aiUsageByUid.set(uid, {
          dayKey: today,
          dayUsed: recDay === today && Number.isFinite(Number(rec.dayUsed)) ? Math.max(0, Math.floor(Number(rec.dayUsed))) : 0,
          monthKey: month,
          monthUsed: recMonth === month && Number.isFinite(Number(rec.monthUsed)) ? Math.max(0, Math.floor(Number(rec.monthUsed))) : 0,
          videoScriptsUsed:
            recMonth === month && Number.isFinite(Number(rec.videoScriptsUsed))
              ? Math.max(0, Math.floor(Number(rec.videoScriptsUsed)))
              : 0,
          updatedAt: typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) ? rec.updatedAt : Date.now(),
        });
      }
    }
  } catch {
    // ignore corrupted store and start fresh
  }
}

let aiUsageSaveTimer: ReturnType<typeof setTimeout> | null = null;

function flushAiUsageStore(): void {
  try {
    if (aiUsageByUid.size > MAX_QUOTA_KEYS) {
      const sorted = Array.from(aiUsageByUid.entries()).sort((a, b) => a[1].updatedAt - b[1].updatedAt);
      const dropCount = aiUsageByUid.size - MAX_QUOTA_KEYS;
      for (let i = 0; i < dropCount; i++) {
        aiUsageByUid.delete(sorted[i][0]);
      }
    }
    fs.mkdirSync(QUOTA_STORE_DIR, { recursive: true });
    const payload = {
      version: 1,
      globalDaily: globalAiDaily,
      users: Object.fromEntries(aiUsageByUid.entries()),
    };
    const tmpPath = `${AI_USAGE_STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, AI_USAGE_STORE_PATH);
  } catch {
    // non-fatal; in-memory limits remain active
  }
}

function scheduleAiUsageFlush(): void {
  if (aiUsageSaveTimer) return;
  aiUsageSaveTimer = setTimeout(() => {
    aiUsageSaveTimer = null;
    flushAiUsageStore();
  }, 150);
}

function getNormalizedAiUsageRecord(uid: string, nowMs = Date.now()): AiUsageRecord {
  const dayKey = getUtcDayKey(nowMs);
  const monthKey = getUtcMonthKey(nowMs);
  const existing = aiUsageByUid.get(uid);
  if (!existing) {
    return { dayKey, dayUsed: 0, monthKey, monthUsed: 0, videoScriptsUsed: 0, updatedAt: nowMs };
  }
  return {
    dayKey,
    dayUsed: existing.dayKey === dayKey ? existing.dayUsed : 0,
    monthKey,
    monthUsed: existing.monthKey === monthKey ? existing.monthUsed : 0,
    videoScriptsUsed: existing.monthKey === monthKey ? existing.videoScriptsUsed : 0,
    updatedAt: existing.updatedAt,
  };
}

function getAiUsageSnapshot(uid: string, limits: AiUsageLimits = DEFAULT_AI_LIMITS): AiQuotaSnapshot {
  const rec = getNormalizedAiUsageRecord(uid);
  return {
    dailyUsed: rec.dayUsed,
    dailyLimit: limits.daily,
    dailyRemaining: Math.max(0, limits.daily - rec.dayUsed),
    monthlyUsed: rec.monthUsed,
    monthlyLimit: limits.monthly,
    monthlyRemaining: Math.max(0, limits.monthly - rec.monthUsed),
    videoScriptsUsed: rec.videoScriptsUsed,
    videoScriptsLimit: limits.videoScriptsMonthly,
    videoScriptsRemaining: Math.max(0, limits.videoScriptsMonthly - rec.videoScriptsUsed),
    perMinuteLimit: limits.perMinute,
    dayKey: rec.dayKey,
    monthKey: rec.monthKey,
  };
}

function incrementAiUsage(uid: string, kind: AiEndpointKind, limits: AiUsageLimits = DEFAULT_AI_LIMITS): AiQuotaSnapshot {
  const nowMs = Date.now();
  const rec = getNormalizedAiUsageRecord(uid, nowMs);
  rec.dayUsed += 1;
  rec.monthUsed += 1;
  if (kind === 'video_script') {
    rec.videoScriptsUsed += 1;
  }
  rec.updatedAt = nowMs;
  aiUsageByUid.set(uid, rec);

  if (globalAiDaily.dayKey !== rec.dayKey) {
    globalAiDaily = { dayKey: rec.dayKey, used: 1 };
  } else {
    globalAiDaily.used += 1;
  }
  scheduleAiUsageFlush();
  return getAiUsageSnapshot(uid, limits);
}

interface PendingAiQuota {
  committed: boolean;
  commit: () => AiQuotaSnapshot;
}

function commitAiUsage(res: Response): AiQuotaSnapshot | null {
  const pending = res.locals?.pendingAiQuota as PendingAiQuota | undefined;
  if (!pending) return null;
  const snapshot = pending.commit();
  if (!res.headersSent) {
    res.setHeader('X-LinkGuard-AI-Daily-Remaining', String(snapshot.dailyRemaining));
    res.setHeader('X-LinkGuard-AI-Monthly-Remaining', String(snapshot.monthlyRemaining));
    res.setHeader('X-LinkGuard-AI-Video-Remaining', String(snapshot.videoScriptsRemaining));
  }
  return snapshot;
}

loadAiUsageStore();

function loadSubscriptionStore(): void {
  try {
    if (!fs.existsSync(SUBSCRIPTION_STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(SUBSCRIPTION_STORE_PATH, 'utf8')) as {
      records?: Record<string, Partial<StoredSubscription>>;
    };
    if (!raw?.records || typeof raw.records !== 'object') return;
    for (const [uid, rec] of Object.entries(raw.records)) {
      if (!uid || !rec || typeof rec !== 'object') continue;
      subscriptionByUid.set(uid, {
        uid,
        email: typeof rec.email === 'string' ? rec.email : '',
        customerId: typeof rec.customerId === 'string' ? rec.customerId : '',
        subscriptionId: typeof rec.subscriptionId === 'string' ? rec.subscriptionId : '',
        status: normalizeSubscriptionStatus(rec.status),
        interval: rec.interval === 'monthly' || rec.interval === 'yearly' ? rec.interval : null,
        currentPeriodEnd:
          typeof rec.currentPeriodEnd === 'number' && Number.isFinite(rec.currentPeriodEnd)
            ? rec.currentPeriodEnd
            : null,
        cancelAtPeriodEnd: Boolean(rec.cancelAtPeriodEnd),
        updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
      });
    }
  } catch {
    // ignore corrupted store
  }
}

function flushSubscriptionStore(): void {
  try {
    fs.mkdirSync(QUOTA_STORE_DIR, { recursive: true });
    const payload = {
      version: 1,
      records: Object.fromEntries(subscriptionByUid.entries()),
    };
    const tmpPath = `${SUBSCRIPTION_STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, SUBSCRIPTION_STORE_PATH);
  } catch {
    // non-fatal; in-memory state stays authoritative for this process
  }
}

function normalizeSubscriptionStatus(raw: unknown): SubscriptionStatusValue {
  switch (String(raw ?? '').toLowerCase()) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'trialing';
    case 'past_due':
    case 'on_hold':
      return 'past_due';
    case 'canceled':
    case 'cancelled':
    case 'expired':
      return 'canceled';
    case 'unpaid':
    case 'failed':
      return 'unpaid';
    case 'incomplete':
    case 'pending':
      return 'incomplete';
    default:
      return 'none';
  }
}

export function getDodoConfig() {
  const apiKey = process.env.DODO_PAYMENTS_API_KEY?.trim() || '';
  const webhookKey = process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim() || '';
  const productMonthly = process.env.DODO_PRODUCT_MONTHLY?.trim() || '';
  const productYearly = process.env.DODO_PRODUCT_YEARLY?.trim() || '';
  const envRaw = process.env.DODO_PAYMENTS_ENVIRONMENT?.trim().toLowerCase() || '';
  const isTestMode =
    envRaw === 'test_mode' || envRaw === 'test' || (!envRaw && apiKey.startsWith('dodo_test_'));
  const apiBase = isTestMode ? DODO_TEST_API_BASE : DODO_LIVE_API_BASE;
  const hasProduct = Boolean(productMonthly || productYearly);
  return {
    apiKey,
    webhookKey,
    productMonthly,
    productYearly,
    environment: isTestMode ? 'test_mode' : 'live_mode',
    apiBase,
    configured: Boolean(apiKey && hasProduct),
  };
}

function isSubscriptionRecordActive(record: StoredSubscription | undefined | null): boolean {
  if (!record) return false;
  if (record.status !== 'active' && record.status !== 'trialing') return false;
  if (record.currentPeriodEnd && record.currentPeriodEnd + 60_000 < Date.now()) {
    return false;
  }
  return true;
}

function toSubscriptionSnapshot(record: StoredSubscription | undefined | null) {
  const active = isSubscriptionRecordActive(record);
  return {
    status: record?.status ?? 'none',
    active,
    interval: record?.interval ?? null,
    currentPeriodEnd: record?.currentPeriodEnd ?? null,
    cancelAtPeriodEnd: Boolean(record?.cancelAtPeriodEnd),
    hasCustomerPortal: Boolean(record?.customerId),
  };
}

function upsertSubscriptionRecord(record: StoredSubscription): StoredSubscription {
  subscriptionByUid.set(record.uid, record);
  flushSubscriptionStore();
  return record;
}

function findUidByCustomerId(customerId: string): string | null {
  if (!customerId) return null;
  for (const [uid, rec] of subscriptionByUid.entries()) {
    if (rec.customerId === customerId) return uid;
  }
  return null;
}

function resolveIntervalFromProductId(productId: string | undefined): BillingInterval | null {
  if (!productId) return null;
  const cfg = getDodoConfig();
  if (cfg.productMonthly && productId === cfg.productMonthly) return 'monthly';
  if (cfg.productYearly && productId === cfg.productYearly) return 'yearly';
  return null;
}

/**
 * Verifies Dodo Payments webhooks using the Standard Webhooks spec:
 * HMAC-SHA256 over `${webhook-id}.${webhook-timestamp}.${rawBody}` with base64-decoded `whsec_` key.
 */
export function verifyDodoWebhookSignature(
  rawBody: Buffer,
  headers: {
    webhookId?: string;
    webhookTimestamp?: string;
    webhookSignature?: string;
  },
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): boolean {
  const { webhookId, webhookTimestamp, webhookSignature } = headers;
  if (!webhookId || !webhookTimestamp || !webhookSignature || !secret || !rawBody) {
    return false;
  }
  if (!/^\d+$/.test(webhookTimestamp.trim())) return false;
  const tsNum = Number(webhookTimestamp.trim());
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > DODO_WEBHOOK_TOLERANCE_SEC) {
    return false;
  }

  const secretRaw = secret.trim().startsWith('whsec_')
    ? secret.trim().slice(6)
    : secret.trim();
  let keyBytes: Buffer;
  try {
    keyBytes = Buffer.from(secretRaw, 'base64');
  } catch {
    return false;
  }
  if (keyBytes.length === 0) return false;

  const signedContent = `${webhookId.trim()}.${webhookTimestamp.trim()}.${rawBody.toString('utf8')}`;
  const expectedB64 = crypto.createHmac('sha256', keyBytes).update(signedContent, 'utf8').digest('base64');
  const expectedBuf = Buffer.from(expectedB64, 'base64');

  const candidates = webhookSignature.trim().split(/\s+/);
  for (const entry of candidates) {
    const commaIdx = entry.indexOf(',');
    if (commaIdx === -1) continue;
    const version = entry.slice(0, commaIdx);
    const sigValue = entry.slice(commaIdx + 1);
    if (version !== 'v1' || !sigValue) continue;
    try {
      const sigBuf = Buffer.from(sigValue, 'base64');
      if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        return true;
      }
    } catch {
      // ignore malformed candidate
    }
  }
  return false;
}

async function dodoRequest<T = any>(
  method: 'GET' | 'POST',
  endpoint: string,
  body?: unknown
): Promise<{ ok: boolean; status: number; data: T }> {
  const cfg = getDodoConfig();
  if (!cfg.apiKey) {
    return { ok: false, status: 503, data: { error: { message: 'Dodo Payments is not configured.' } } as T };
  }
  const url = `${cfg.apiBase}${endpoint}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
    },
    body: method === 'POST' && body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}

function getTrustedAppOrigin(req: Request): string {
  const configuredAppUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configuredAppUrl) {
    try {
      const parsed = new URL(configuredAppUrl);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader && isOriginAllowedForCors(originHeader, req)) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through
    }
  }
  const fwdProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : '';
  const proto = fwdProto === 'https' || req.secure ? 'https' : 'http';
  const fwdHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
  const host = fwdHost || (typeof req.headers.host === 'string' ? req.headers.host.trim() : '');
  if (host) return `${proto}://${host}`;
  return 'https://link-guard-ten.vercel.app';
}

function findUidByEmail(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  for (const [uid, rec] of subscriptionByUid.entries()) {
    if (rec.email.trim().toLowerCase() === normalized) return uid;
  }
  return null;
}

function parseDodoDateMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 10_000_000_000 ? raw * 1000 : raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function applyDodoSubscriptionObject(
  sub: any,
  fallbackUid?: string,
  fallbackEmail?: string
): StoredSubscription | null {
  if (!sub || typeof sub !== 'object') return null;
  const customerId =
    typeof sub.customer_id === 'string'
      ? sub.customer_id
      : typeof sub.customer?.customer_id === 'string'
      ? sub.customer.customer_id
      : typeof sub.customer?.id === 'string'
      ? sub.customer.id
      : '';
  const customerEmail =
    typeof sub.customer?.email === 'string'
      ? sub.customer.email.trim().toLowerCase()
      : fallbackEmail?.trim().toLowerCase() || '';
  const metaUid =
    typeof sub.metadata?.firebase_uid === 'string' ? sub.metadata.firebase_uid.trim() : '';
  const uid =
    metaUid ||
    fallbackUid ||
    findUidByCustomerId(customerId) ||
    findUidByEmail(customerEmail) ||
    '';
  if (!uid) return null;

  const existing = subscriptionByUid.get(uid);
  const productId =
    typeof sub.product_id === 'string'
      ? sub.product_id
      : typeof sub.product_cart?.[0]?.product_id === 'string'
      ? sub.product_cart[0].product_id
      : undefined;
  const freq = String(sub.payment_frequency_interval ?? '').toLowerCase();
  const interval: BillingInterval | null =
    resolveIntervalFromProductId(productId) ??
    (freq === 'year' || freq === 'yearly'
      ? 'yearly'
      : freq === 'month' || freq === 'monthly'
      ? 'monthly'
      : existing?.interval ?? null);
  const currentPeriodEnd =
    parseDodoDateMs(sub.next_billing_date) ??
    parseDodoDateMs(sub.expires_at) ??
    existing?.currentPeriodEnd ??
    null;
  const subId =
    typeof sub.subscription_id === 'string'
      ? sub.subscription_id
      : typeof sub.id === 'string'
      ? sub.id
      : existing?.subscriptionId || '';

  return upsertSubscriptionRecord({
    uid,
    email: customerEmail || existing?.email || '',
    customerId: customerId || existing?.customerId || '',
    subscriptionId: subId,
    status: normalizeSubscriptionStatus(sub.status),
    interval,
    currentPeriodEnd,
    cancelAtPeriodEnd: Boolean(sub.cancel_at_next_billing_date),
    updatedAt: Date.now(),
  });
}

function extractItemsArray(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

async function syncSubscriptionFromDodo(
  user: VerifiedUser,
  force = false
): Promise<StoredSubscription | null> {
  const cfg = getDodoConfig();
  if (!cfg.apiKey) return subscriptionByUid.get(user.uid) ?? null;

  const cached = subscriptionByUid.get(user.uid);
  if (!force && isSubscriptionRecordActive(cached)) {
    return cached!;
  }

  const lastSync = dodoSyncThrottleByUid.get(user.uid) ?? 0;
  if (!force && Date.now() - lastSync < 20_000) {
    return cached ?? null;
  }
  dodoSyncThrottleByUid.set(user.uid, Date.now());

  try {
    let customerId = cached?.customerId || '';
    if (!customerId && user.email) {
      const custRes = await dodoRequest(
        'GET',
        `/customers?email=${encodeURIComponent(user.email)}&page_size=5`
      );
      if (custRes.ok) {
        const customers = extractItemsArray(custRes.data);
        for (const cust of customers) {
          const cid =
            typeof cust?.customer_id === 'string'
              ? cust.customer_id
              : typeof cust?.id === 'string'
              ? cust.id
              : '';
          if (!cid) continue;
          const subsRes = await dodoRequest(
            'GET',
            `/subscriptions?customer_id=${encodeURIComponent(cid)}&page_size=10`
          );
          if (!subsRes.ok) continue;
          const subs = extractItemsArray(subsRes.data);
          const matched = subs.find((s) => s?.metadata?.firebase_uid === user.uid);
          const active = subs.find((s) => String(s?.status ?? '').toLowerCase() === 'active');
          const picked = matched || active;
          if (picked) {
            return applyDodoSubscriptionObject(picked, user.uid, user.email);
          }
          if (!customerId) customerId = cid;
        }
      }
    }

    if (customerId) {
      const subsRes = await dodoRequest(
        'GET',
        `/subscriptions?customer_id=${encodeURIComponent(customerId)}&page_size=10`
      );
      if (subsRes.ok) {
        const subs = extractItemsArray(subsRes.data);
        if (subs.length > 0) {
          const active = subs.find((s) => String(s?.status ?? '').toLowerCase() === 'active');
          const chosen = active ?? subs[0];
          return applyDodoSubscriptionObject(chosen, user.uid, user.email);
        }
      }
    }
  } catch {
    // keep cached state if Dodo Payments is temporarily unreachable
  }

  return cached ?? null;
}

loadSubscriptionStore();

type WebhookEventSource = 'webhook' | 'verify_return';
type WebhookEventOutcome =
  | 'processed'
  | 'ignored'
  | 'duplicate'
  | 'invalid_signature'
  | 'malformed_payload'
  | 'unconfigured'
  | 'error';

interface StoredWebhookEvent {
  id: string;
  webhookId: string;
  source: WebhookEventSource;
  receivedAt: number;
  eventType: string;
  outcome: WebhookEventOutcome;
  httpStatus: number;
  duplicate: boolean;
  signatureVerified: boolean;
  subscriptionId: string | null;
  customerId: string | null;
  paymentId: string | null;
  subscriptionStatus: SubscriptionStatusValue | null;
  interval: BillingInterval | null;
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean | null;
  amountDisplay: string | null;
  currency: string | null;
  customerEmailMasked: string | null;
  summary: string;
  errorReason: string | null;
  targetUid: string | null;
  customerEmailHash: string | null;
}

const VALID_WEBHOOK_OUTCOMES = new Set<WebhookEventOutcome>([
  'processed',
  'ignored',
  'duplicate',
  'invalid_signature',
  'malformed_payload',
  'unconfigured',
  'error',
]);

interface WebhookStreamClient {
  id: string;
  user: VerifiedUser;
  isAdmin: boolean;
  res: Response;
}

let webhookEvents: StoredWebhookEvent[] = [];
const webhookStreamClients = new Set<WebhookStreamClient>();

function maskEmail(raw: string | undefined | null): string | null {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) return null;
  const [local, domain] = email.split('@');
  if (!local || !domain) return null;
  const prefix = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function hashEmailForMatch(raw: string | undefined | null): string | null {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) return null;
  return sha256(email).slice(0, 32);
}

function formatPaymentAmount(rawAmount: unknown, rawCurrency: unknown): {
  amountDisplay: string | null;
  currency: string | null;
} {
  const currency =
    typeof rawCurrency === 'string' && /^[A-Za-z]{3}$/.test(rawCurrency.trim())
      ? rawCurrency.trim().toUpperCase()
      : null;
  if (typeof rawAmount !== 'number' || !Number.isFinite(rawAmount) || rawAmount < 0) {
    return { amountDisplay: null, currency };
  }
  const major = rawAmount / 100;
  try {
    const formatted = currency
      ? new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(major)
      : major.toFixed(2);
    return { amountDisplay: formatted, currency };
  } catch {
    return {
      amountDisplay: currency ? `${currency} ${major.toFixed(2)}` : major.toFixed(2),
      currency,
    };
  }
}

function getBillingAdminEmails(): Set<string> {
  const raw = process.env.BILLING_ADMIN_EMAILS?.trim() ?? '';
  const admins = new Set<string>();
  for (const part of raw.split(',')) {
    const normalized = part.trim().toLowerCase();
    if (normalized && normalized.includes('@')) {
      admins.add(normalized);
    }
  }
  return admins;
}

function isBillingAdmin(user: VerifiedUser | null): boolean {
  if (!user?.email) return false;
  return getBillingAdminEmails().has(user.email.trim().toLowerCase());
}

function loadWebhookLogStore(): void {
  try {
    if (!fs.existsSync(WEBHOOK_LOG_STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(WEBHOOK_LOG_STORE_PATH, 'utf8')) as {
      events?: unknown;
    };
    if (!Array.isArray(raw?.events)) return;
    webhookEvents = raw.events
      .filter((entry): entry is StoredWebhookEvent => {
        if (!entry || typeof entry !== 'object') return false;
        const e = entry as Record<string, unknown>;
        return (
          typeof e.id === 'string' &&
          typeof e.eventType === 'string' &&
          typeof e.receivedAt === 'number' &&
          VALID_WEBHOOK_OUTCOMES.has(e.outcome as WebhookEventOutcome)
        );
      })
      .slice(0, MAX_WEBHOOK_LOG_ENTRIES);
  } catch {
    // ignore corrupted log store
  }
}

function flushWebhookLogStore(): void {
  try {
    fs.mkdirSync(QUOTA_STORE_DIR, { recursive: true });
    const tmpPath = `${WEBHOOK_LOG_STORE_PATH}.tmp`;
    fs.writeFileSync(
      tmpPath,
      JSON.stringify({ version: 1, events: webhookEvents.slice(0, MAX_WEBHOOK_LOG_ENTRIES) }),
      { encoding: 'utf8', mode: 0o600 }
    );
    fs.renameSync(tmpPath, WEBHOOK_LOG_STORE_PATH);
  } catch {
    // non-fatal on read-only or ephemeral filesystems
  }
}

function sanitizeWebhookEventForClient(event: StoredWebhookEvent) {
  return {
    id: event.id,
    webhookId: event.webhookId,
    source: event.source,
    receivedAt: event.receivedAt,
    eventType: event.eventType,
    outcome: event.outcome,
    httpStatus: event.httpStatus,
    duplicate: event.duplicate,
    signatureVerified: event.signatureVerified,
    subscriptionId: event.subscriptionId,
    customerId: event.customerId,
    paymentId: event.paymentId,
    subscriptionStatus: event.subscriptionStatus,
    interval: event.interval,
    currentPeriodEnd: event.currentPeriodEnd,
    cancelAtPeriodEnd: event.cancelAtPeriodEnd,
    amountDisplay: event.amountDisplay,
    currency: event.currency,
    customerEmailMasked: event.customerEmailMasked,
    summary: event.summary,
    errorReason: event.errorReason,
  };
}

function canUserViewWebhookEvent(
  event: StoredWebhookEvent,
  user: VerifiedUser,
  isAdmin: boolean
): boolean {
  if (isAdmin) return true;
  if (event.targetUid && event.targetUid === user.uid) return true;
  const sub = subscriptionByUid.get(user.uid);
  if (sub?.customerId && event.customerId && sub.customerId === event.customerId) {
    return true;
  }
  const userEmailHash = hashEmailForMatch(user.email);
  if (userEmailHash && event.customerEmailHash && userEmailHash === event.customerEmailHash) {
    return true;
  }
  return false;
}

function getWebhookConfigSummary() {
  const cfg = getDodoConfig();
  return {
    configured: cfg.configured,
    webhookKeyConfigured: Boolean(cfg.webhookKey),
    apiKeyConfigured: Boolean(cfg.apiKey),
    environment: cfg.environment as 'test_mode' | 'live_mode',
    endpointPath: '/api/billing/webhook',
  };
}

function buildWebhookStats(visibleEvents: StoredWebhookEvent[]) {
  let processed = 0;
  let ignored = 0;
  let duplicate = 0;
  let failed = 0;
  let lastWebhookAt: number | null = null;
  let lastSuccessAt: number | null = null;

  for (const ev of visibleEvents) {
    if (lastWebhookAt === null || ev.receivedAt > lastWebhookAt) {
      lastWebhookAt = ev.receivedAt;
    }
    if (ev.outcome === 'processed') {
      processed += 1;
      if (lastSuccessAt === null || ev.receivedAt > lastSuccessAt) {
        lastSuccessAt = ev.receivedAt;
      }
    } else if (ev.outcome === 'ignored') {
      ignored += 1;
    } else if (ev.outcome === 'duplicate') {
      duplicate += 1;
    } else {
      failed += 1;
    }
  }

  let invalidSignatureCount = 0;
  let malformedCount = 0;
  let globalLastWebhookAt: number | null = lastWebhookAt;
  for (const ev of webhookEvents) {
    if (ev.source === 'webhook' && (globalLastWebhookAt === null || ev.receivedAt > globalLastWebhookAt)) {
      globalLastWebhookAt = ev.receivedAt;
    }
    if (ev.outcome === 'invalid_signature') invalidSignatureCount += 1;
    if (ev.outcome === 'malformed_payload') malformedCount += 1;
  }

  return {
    total: visibleEvents.length,
    processed,
    ignored,
    duplicate,
    failed,
    invalidSignatureCount,
    malformedCount,
    lastWebhookAt: globalLastWebhookAt,
    lastSuccessAt,
  };
}

function buildWebhookLogResponse(
  user: VerifiedUser,
  options?: { outcome?: string; search?: string; limit?: number }
) {
  const admin = isBillingAdmin(user);
  const authorizedEvents = webhookEvents.filter((ev) => canUserViewWebhookEvent(ev, user, admin));
  const stats = buildWebhookStats(authorizedEvents);

  const outcomeFilter =
    typeof options?.outcome === 'string' ? options.outcome.trim().toLowerCase() : '';
  const searchFilter =
    typeof options?.search === 'string' ? options.search.trim().toLowerCase().slice(0, 80) : '';
  const limit = Math.min(Math.max(1, options?.limit ?? 50), MAX_WEBHOOK_LOG_ENTRIES);

  const filtered = authorizedEvents
    .filter((ev) => {
      if (outcomeFilter && outcomeFilter !== 'all') {
        if (outcomeFilter === 'failed') {
          if (
            ev.outcome !== 'invalid_signature' &&
            ev.outcome !== 'malformed_payload' &&
            ev.outcome !== 'unconfigured' &&
            ev.outcome !== 'error'
          ) {
            return false;
          }
        } else if (ev.outcome !== outcomeFilter) {
          return false;
        }
      }
      if (searchFilter) {
        const hay = [
          ev.eventType,
          ev.webhookId,
          ev.subscriptionId ?? '',
          ev.customerId ?? '',
          ev.paymentId ?? '',
          ev.subscriptionStatus ?? '',
          ev.summary,
          ev.outcome,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(searchFilter)) return false;
      }
      return true;
    })
    .slice(0, limit)
    .map(sanitizeWebhookEventForClient);

  return {
    scope: (admin ? 'all' : 'account') as 'all' | 'account',
    config: getWebhookConfigSummary(),
    stats,
    events: filtered,
  };
}

function hasProcessedWebhookId(webhookId: string): boolean {
  if (!webhookId || webhookId === 'unknown') return false;
  return webhookEvents.some(
    (ev) =>
      ev.source === 'webhook' &&
      ev.webhookId === webhookId &&
      (ev.outcome === 'processed' || ev.outcome === 'ignored')
  );
}

function broadcastWebhookEvent(event: StoredWebhookEvent): void {
  if (webhookStreamClients.size === 0) return;
  const sanitized = sanitizeWebhookEventForClient(event);
  for (const client of webhookStreamClients) {
    if (client.res.writableEnded || client.res.destroyed) {
      webhookStreamClients.delete(client);
      continue;
    }
    const visible = canUserViewWebhookEvent(event, client.user, client.isAdmin);
    const authorizedEvents = webhookEvents.filter((ev) =>
      canUserViewWebhookEvent(ev, client.user, client.isAdmin)
    );
    const stats = buildWebhookStats(authorizedEvents);
    try {
      if (visible) {
        client.res.write(
          `event: webhook_event\ndata: ${JSON.stringify({ event: sanitized, stats })}\n\n`
        );
      } else {
        // Still push aggregate delivery stats without disclosing another user's event details
        client.res.write(`event: webhook_stats\ndata: ${JSON.stringify({ stats })}\n\n`);
      }
    } catch {
      webhookStreamClients.delete(client);
    }
  }
}

function recordWebhookEvent(
  input: Omit<StoredWebhookEvent, 'id' | 'receivedAt'> & { receivedAt?: number }
): StoredWebhookEvent {
  const entry: StoredWebhookEvent = {
    ...input,
    id: `whlog_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    receivedAt: input.receivedAt ?? Date.now(),
    webhookId: clampString(input.webhookId, 128) || 'unknown',
    eventType: clampString(input.eventType, 96) || 'unknown',
    summary: clampString(input.summary, 280),
    errorReason: input.errorReason ? clampString(input.errorReason, 200) : null,
  };
  webhookEvents = [entry, ...webhookEvents].slice(0, MAX_WEBHOOK_LOG_ENTRIES);
  flushWebhookLogStore();
  broadcastWebhookEvent(entry);
  return entry;
}

loadWebhookLogStore();

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function signGuestId(id: string, secret = GUEST_HMAC_SECRET): string {
  const sig = crypto.createHmac('sha256', secret).update(id).digest('hex').slice(0, 24);
  return `${id}.${sig}`;
}

export function verifyGuestCookie(raw: string | null, secret = GUEST_HMAC_SECRET): string | null {
  if (!raw || !raw.includes('.')) return null;
  const [id, sig] = raw.split('.');
  if (!id || !sig || id.length < 16 || id.length > 64) return null;
  const expected = crypto.createHmac('sha256', secret).update(id).digest('hex').slice(0, 24);
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
  } catch {
    return null;
  }
}

function setGuestCookie(req: Request, res: Response, guestId: string): void {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const cookieAttrs = isSecure
    ? 'Path=/; HttpOnly; SameSite=None; Secure; Partitioned'
    : 'Path=/; HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${GUEST_COOKIE_NAME}=${encodeURIComponent(signGuestId(guestId))}; ${cookieAttrs}; Max-Age=${60 * 60 * 24 * 365}`
  );
}

interface ResolvedGuestKeys {
  ipKey: string;
  cookieKey: string | null;
  deviceIdKey: string | null;
  fpKey: string | null;
  /** Identifiers scoped to the individual browser/device (IP excluded to avoid shared-NAT lockouts). */
  quotaKeys: string[];
}

function resolveGuestKeys(req: Request, res: Response, issueCookie: boolean): ResolvedGuestKeys {
  const ipHash = sha256(`ip:${getClientIp(req)}`).slice(0, 32);
  const ipKey = `ip:${ipHash}`;

  let guestId = verifyGuestCookie(parseCookie(req.headers.cookie, GUEST_COOKIE_NAME));
  if (!guestId && issueCookie) {
    guestId = crypto.randomBytes(16).toString('hex');
    setGuestCookie(req, res, guestId);
  }
  const cookieKey = guestId ? `ck:${sha256(`ck:${guestId}`).slice(0, 32)}` : null;

  const rawDeviceId =
    typeof req.headers['x-linkguard-device-id'] === 'string'
      ? req.headers['x-linkguard-device-id'].trim()
      : '';
  const deviceIdKey = DEVICE_ID_RE.test(rawDeviceId)
    ? `id:${sha256(`id:${rawDeviceId}`).slice(0, 32)}`
    : null;

  const rawFp =
    typeof req.headers['x-linkguard-device-fp'] === 'string'
      ? req.headers['x-linkguard-device-fp'].trim().toLowerCase()
      : '';
  const fpKey = DEVICE_FP_RE.test(rawFp) ? `fp:${sha256(`fp:${rawFp}`).slice(0, 32)}` : null;

  // Enforce the 5-check quota strictly on device/browser identity — IP is used only for rate limiting.
  const quotaKeys = [cookieKey, deviceIdKey, fpKey].filter((k): k is string => Boolean(k));
  return { ipKey, cookieKey, deviceIdKey, fpKey, quotaKeys };
}

function getGuestUsed(keys: ResolvedGuestKeys): number {
  let maxUsed = 0;
  for (const key of keys.quotaKeys) {
    const entry = guestUsageByKey.get(key);
    if (entry && entry.used > maxUsed) maxUsed = entry.used;
  }
  return maxUsed;
}

function recordGuestUsage(keys: ResolvedGuestKeys, nextUsed: number): void {
  if (keys.quotaKeys.length === 0) return;
  const now = Date.now();
  const clamped = Math.min(Math.max(0, nextUsed), FREE_GUEST_LIMIT);
  for (const key of keys.quotaKeys) {
    guestUsageByKey.set(key, { used: clamped, updatedAt: now });
  }
  scheduleGuestQuotaFlush();
}

interface PendingGuestQuota {
  keys: ResolvedGuestKeys;
  usedBefore: number;
  committed: boolean;
  commit: () => number;
}

function commitGuestQuota(res: Response): number | null {
  const pending = res.locals?.pendingGuestQuota as PendingGuestQuota | undefined;
  if (!pending) return null;
  const remaining = pending.commit();
  if (!res.headersSent) {
    res.setHeader('X-LinkGuard-Guest-Remaining', String(remaining));
  }
  return remaining;
}

function checkRateLimit(key: string, maxRequests: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const hits = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (hits.length >= maxRequests) {
    const oldest = hits[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    rateBuckets.set(key, hits);
    return { allowed: false, retryAfterSec };
  }
  hits.push(now);
  rateBuckets.set(key, hits);
  if (rateBuckets.size > 5000) {
    for (const [k, arr] of rateBuckets.entries()) {
      if (arr.length === 0 || now - arr[arr.length - 1] > RATE_WINDOW_MS) {
        rateBuckets.delete(k);
      }
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

async function verifyFirebaseUser(idToken: string): Promise<VerifiedUser | null> {
  if (!FIREBASE_WEB_API_KEY || !idToken || idToken.length < 40) return null;
  const cacheKey = sha256(idToken);
  const cached = verifiedTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.user;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data?.users?.[0];
    // Match Firestore security rules: require verified email on server-side AI & billing routes
    if (!user?.localId || user.emailVerified !== true) return null;
    const verified: VerifiedUser = {
      uid: user.localId,
      email: typeof user.email === 'string' ? user.email.trim().toLowerCase() : '',
    };
    if (verifiedTokenCache.size > 2000) {
      verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(cacheKey, { user: verified, expiresAt: Date.now() + TOKEN_CACHE_TTL_MS });
    return verified;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(idToken: string): Promise<string | null> {
  const user = await verifyFirebaseUser(idToken);
  return user?.uid ?? null;
}

function createAiGuardMiddleware(
  verifyUserFn: (token: string) => Promise<VerifiedUser | null>,
  hasActiveSubFn: (user: VerifiedUser) => Promise<boolean>,
  limits: AiUsageLimits = DEFAULT_AI_LIMITS
) {
  return async function aiGuardMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Sign in with Google and subscribe to LinkGuard Pro to use AI features.',
      });
      return;
    }

    const verifiedUser = await verifyUserFn(authHeader.slice(7).trim());
    if (!verifiedUser) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Your session expired or your email is unverified. Please sign in again to use AI features.',
      });
      return;
    }

    const rl = checkRateLimit(`uid:${verifiedUser.uid}`, limits.perMinute);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `Too many AI requests right now (${limits.perMinute}/min limit). Try again in ${rl.retryAfterSec}s.`,
      });
      return;
    }

    const subscribed = await hasActiveSubFn(verifiedUser);
    if (!subscribed) {
      res.status(402).json({
        code: 'SUBSCRIPTION_REQUIRED',
        error: 'An active LinkGuard Pro subscription is required to use AI features.',
      });
      return;
    }

    const kind: AiEndpointKind = req.path.endsWith('/video-script') ? 'video_script' : 'general';
    const dayKey = getUtcDayKey();
    const globalUsed = globalAiDaily.dayKey === dayKey ? globalAiDaily.used : 0;
    const snapshot = getAiUsageSnapshot(verifiedUser.uid, limits);

    res.setHeader('X-LinkGuard-AI-Daily-Remaining', String(snapshot.dailyRemaining));
    res.setHeader('X-LinkGuard-AI-Monthly-Remaining', String(snapshot.monthlyRemaining));
    res.setHeader('X-LinkGuard-AI-Video-Remaining', String(snapshot.videoScriptsRemaining));

    if (globalUsed >= limits.globalDaily) {
      const retryAfterSec = secondsUntilNextUtcDay();
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        code: 'AI_GLOBAL_LIMIT_REACHED',
        error: 'AI service has reached its daily safety cap. Core URL, DOM, and download protection still works normally. Please try again tomorrow (UTC).',
        aiQuota: snapshot,
      });
      return;
    }

    if (snapshot.dailyUsed >= limits.daily) {
      const retryAfterSec = secondsUntilNextUtcDay();
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        code: 'AI_QUOTA_EXCEEDED',
        scope: 'daily',
        error: `Daily AI limit reached (${snapshot.dailyLimit}/${snapshot.dailyLimit} calls today). Resets at midnight UTC. Core protection stays active.`,
        aiQuota: snapshot,
      });
      return;
    }

    if (snapshot.monthlyUsed >= limits.monthly) {
      const retryAfterSec = secondsUntilNextUtcMonth();
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        code: 'AI_QUOTA_EXCEEDED',
        scope: 'monthly',
        error: `Monthly AI limit reached (${snapshot.monthlyLimit}/${snapshot.monthlyLimit} calls this month). Resets next month UTC. Core protection stays active.`,
        aiQuota: snapshot,
      });
      return;
    }

    if (kind === 'video_script' && snapshot.videoScriptsUsed >= limits.videoScriptsMonthly) {
      const retryAfterSec = secondsUntilNextUtcMonth();
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        code: 'AI_QUOTA_EXCEEDED',
        scope: 'video_script',
        error: `Monthly promo script limit reached (${snapshot.videoScriptsLimit}/${snapshot.videoScriptsLimit} scripts this month). Other AI checks still remain available until your daily/monthly cap.`,
        aiQuota: snapshot,
      });
      return;
    }

    const pending: PendingAiQuota = {
      committed: false,
      commit: () => {
        if (!pending.committed) {
          pending.committed = true;
          return incrementAiUsage(verifiedUser.uid, kind, limits);
        }
        return getAiUsageSnapshot(verifiedUser.uid, limits);
      },
    };
    res.locals.pendingAiQuota = pending;
    res.locals.verifiedUser = verifiedUser;
    next();
  };
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function hasApiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function extractErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err as { status?: number; statusCode?: number; message?: string; body?: string; name?: string };
  const rawStatus =
    typeof raw?.status === 'number'
      ? raw.status
      : typeof raw?.statusCode === 'number'
      ? raw.statusCode
      : 500;
  const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  const msg = raw?.message || 'AI analysis failed. Please try again.';
  const body = typeof raw?.body === 'string' ? raw.body : '';
  const combined = `${msg} ${body}`;

  if (
    status === 401 ||
    raw?.name === 'AuthenticationError' ||
    combined.includes('UNAUTHENTICATED') ||
    combined.includes('ACCOUNT_STATE_INVALID')
  ) {
    if (combined.includes('ACCOUNT_STATE_INVALID') || combined.includes('deleted or disabled')) {
      return {
        status: 401,
        message:
          'The Gemini API key’s service account is disabled or deleted. Select a new active key in Settings > Secrets.',
      };
    }
    return {
      status: 401,
      message: 'Authentication failed. Check or replace your Gemini API key in Settings > Secrets.',
    };
  }
  if (
    status === 403 ||
    combined.includes('PERMISSION_DENIED') ||
    combined.includes('API_KEY_INVALID')
  ) {
    return { status: 403, message: 'Check your Gemini API key in Settings > Secrets.' };
  }
  if (status === 429 || combined.includes('RESOURCE_EXHAUSTED')) {
    return { status: 429, message: 'AI rate limit reached. Wait a moment and try again.' };
  }
  if (msg.includes('httpMeta')) {
    return { status, message: 'AI request failed. Please try again or check Settings > Secrets.' };
  }
  return { status, message: msg.slice(0, 220) };
}

const GEMINI_USAGE_CONSOLE_URL = 'https://aistudio.google.com/usage';
const GEMINI_BILLING_NOTE =
  "Google's Gemini API does not expose dollar balance or prepaid credit totals to API keys. View live usage, quota tiers, and billing in Google AI Studio.";

function readHeaderValue(headers: unknown, key: string): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === 'function') {
    const val = (headers as Headers).get(key);
    return val ? val.slice(0, 80) : undefined;
  }
  if (typeof headers === 'object') {
    const lower = key.toLowerCase();
    for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
      if (k.toLowerCase() === lower && v !== undefined && v !== null) {
        const str = Array.isArray(v) ? String(v[0] ?? '') : String(v);
        if (str.trim()) return str.trim().slice(0, 80);
      }
    }
  }
  return undefined;
}

function extractRateLimitHeaders(source: unknown): Record<string, string> | null {
  const errObj = source as {
    headers?: unknown;
    httpMeta?: { response?: { headers?: unknown } };
    response?: { headers?: unknown };
  };
  const headers =
    errObj?.httpMeta?.response?.headers ?? errObj?.response?.headers ?? errObj?.headers;
  if (!headers) return null;

  const mapping: Array<[string, string]> = [
    ['limitRequests', 'x-ratelimit-limit-requests'],
    ['remainingRequests', 'x-ratelimit-remaining-requests'],
    ['resetRequests', 'x-ratelimit-reset-requests'],
    ['limitTokens', 'x-ratelimit-limit-tokens'],
    ['remainingTokens', 'x-ratelimit-remaining-tokens'],
    ['resetTokens', 'x-ratelimit-reset-tokens'],
    ['retryAfter', 'retry-after'],
  ];

  const found: Record<string, string> = {};
  for (const [field, headerName] of mapping) {
    const value = readHeaderValue(headers, headerName);
    if (value) found[field] = value;
  }
  return Object.keys(found).length > 0 ? found : null;
}

async function handleQuotaStatus(
  req: Request,
  res: Response,
  verifyTokenFn: (token: string) => Promise<string | null> = verifyFirebaseIdToken
): Promise<void> {
  const authHeader = req.headers.authorization;
  const uid =
    authHeader && authHeader.startsWith('Bearer ')
      ? await verifyTokenFn(authHeader.slice(7).trim())
      : null;
  if (uid) {
    res.json({ signedIn: true, limit: FREE_GUEST_LIMIT, used: 0, remaining: null });
    return;
  }
  const keys = resolveGuestKeys(req, res, true);
  const used = getGuestUsed(keys);
  // Propagate the highest observed count across all attached identifiers so clearing one store cannot reset quota
  if (used > 0) {
    recordGuestUsage(keys, used);
  }
  res.json({
    signedIn: false,
    limit: FREE_GUEST_LIMIT,
    used,
    remaining: Math.max(0, FREE_GUEST_LIMIT - used),
  });
}

export function createApiApp(options?: {
  aiClient?: Pick<GoogleGenAI, 'interactions'>;
  verifyToken?: (token: string) => Promise<string | null>;
  verifyUser?: (token: string) => Promise<VerifiedUser | null>;
  hasActiveSubscription?: (uid: string, email?: string) => Promise<boolean>;
  isAiConfigured?: () => boolean;
  aiLimits?: Partial<AiUsageLimits>;
}) {
  const aiClient = options?.aiClient ?? ai;
  const checkAiConfigured = options?.isAiConfigured ?? hasApiKey;
  const effectiveAiLimits: AiUsageLimits = {
    perMinute: options?.aiLimits?.perMinute ?? DEFAULT_AI_LIMITS.perMinute,
    daily: options?.aiLimits?.daily ?? DEFAULT_AI_LIMITS.daily,
    monthly: options?.aiLimits?.monthly ?? DEFAULT_AI_LIMITS.monthly,
    videoScriptsMonthly: options?.aiLimits?.videoScriptsMonthly ?? DEFAULT_AI_LIMITS.videoScriptsMonthly,
    globalDaily: options?.aiLimits?.globalDaily ?? DEFAULT_AI_LIMITS.globalDaily,
  };
  const app = express();

  // Dodo Payments webhook (Standard Webhooks) MUST receive raw unmodified bytes for HMAC-SHA256 verification
  app.post(
    '/api/billing/webhook',
    express.raw({ type: 'application/json', limit: '256kb' }),
    async (req: Request, res: Response) => {
      const cfg = getDodoConfig();
      const webhookId =
        typeof req.headers['webhook-id'] === 'string'
          ? req.headers['webhook-id'].trim().slice(0, 128)
          : '';
      const webhookTimestamp =
        typeof req.headers['webhook-timestamp'] === 'string'
          ? req.headers['webhook-timestamp']
          : undefined;
      const webhookSignature =
        typeof req.headers['webhook-signature'] === 'string'
          ? req.headers['webhook-signature']
          : undefined;

      if (!cfg.webhookKey) {
        recordWebhookEvent({
          webhookId: webhookId || 'unknown',
          source: 'webhook',
          eventType: 'webhook.unconfigured',
          outcome: 'unconfigured',
          httpStatus: 503,
          duplicate: false,
          signatureVerified: false,
          subscriptionId: null,
          customerId: null,
          paymentId: null,
          subscriptionStatus: null,
          interval: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: null,
          amountDisplay: null,
          currency: null,
          customerEmailMasked: null,
          summary: 'Delivery rejected because DODO_PAYMENTS_WEBHOOK_KEY is not configured.',
          errorReason: 'Dodo Payments webhook key is not configured.',
          targetUid: null,
          customerEmailHash: null,
        });
        res.status(503).json({ error: 'Dodo Payments webhook key is not configured.' });
        return;
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      if (
        !verifyDodoWebhookSignature(
          rawBody,
          { webhookId: webhookId || undefined, webhookTimestamp, webhookSignature },
          cfg.webhookKey
        )
      ) {
        recordWebhookEvent({
          webhookId: webhookId || 'unknown',
          source: 'webhook',
          eventType: 'signature.failed',
          outcome: 'invalid_signature',
          httpStatus: 400,
          duplicate: false,
          signatureVerified: false,
          subscriptionId: null,
          customerId: null,
          paymentId: null,
          subscriptionStatus: null,
          interval: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: null,
          amountDisplay: null,
          currency: null,
          customerEmailMasked: null,
          summary: 'Webhook rejected — HMAC-SHA256 signature verification failed.',
          errorReason: 'Invalid or expired Standard Webhooks signature.',
          targetUid: null,
          customerEmailHash: null,
        });
        res.status(400).json({ error: 'Invalid Dodo webhook signature.' });
        return;
      }

      let event: any;
      try {
        event = JSON.parse(rawBody.toString('utf8'));
      } catch {
        recordWebhookEvent({
          webhookId: webhookId || 'unknown',
          source: 'webhook',
          eventType: 'payload.malformed',
          outcome: 'malformed_payload',
          httpStatus: 400,
          duplicate: false,
          signatureVerified: true,
          subscriptionId: null,
          customerId: null,
          paymentId: null,
          subscriptionStatus: null,
          interval: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: null,
          amountDisplay: null,
          currency: null,
          customerEmailMasked: null,
          summary: 'Signed webhook body could not be parsed as JSON.',
          errorReason: 'Malformed webhook payload.',
          targetUid: null,
          customerEmailHash: null,
        });
        res.status(400).json({ error: 'Malformed webhook payload.' });
        return;
      }

      const rawType = typeof event?.type === 'string' ? event.type.trim().toLowerCase() : 'unknown';
      const obj = event?.data && typeof event.data === 'object' ? event.data : null;
      const objSubId =
        typeof obj?.subscription_id === 'string'
          ? obj.subscription_id
          : rawType.startsWith('subscription.') && typeof obj?.id === 'string'
          ? obj.id
          : null;
      const objPaymentId =
        typeof obj?.payment_id === 'string'
          ? obj.payment_id
          : rawType.startsWith('payment.') && typeof obj?.id === 'string'
          ? obj.id
          : null;
      const objCustomerId =
        typeof obj?.customer_id === 'string'
          ? obj.customer_id
          : typeof obj?.customer?.customer_id === 'string'
          ? obj.customer.customer_id
          : typeof obj?.customer?.id === 'string'
          ? obj.customer.id
          : null;
      const objEmail = typeof obj?.customer?.email === 'string' ? obj.customer.email : null;
      const objMetaUid =
        typeof obj?.metadata?.firebase_uid === 'string' ? obj.metadata.firebase_uid.trim() : null;
      const amountInfo = formatPaymentAmount(
        obj?.total_amount ?? obj?.amount,
        obj?.currency
      );

      if (webhookId && hasProcessedWebhookId(webhookId)) {
        const matchedUid =
          objMetaUid ||
          (objCustomerId ? findUidByCustomerId(objCustomerId) : null) ||
          (objEmail ? findUidByEmail(objEmail) : null);
        recordWebhookEvent({
          webhookId,
          source: 'webhook',
          eventType: rawType,
          outcome: 'duplicate',
          httpStatus: 200,
          duplicate: true,
          signatureVerified: true,
          subscriptionId: objSubId,
          customerId: objCustomerId,
          paymentId: objPaymentId,
          subscriptionStatus: obj?.status ? normalizeSubscriptionStatus(obj.status) : null,
          interval: resolveIntervalFromProductId(
            typeof obj?.product_id === 'string'
              ? obj.product_id
              : typeof obj?.product_cart?.[0]?.product_id === 'string'
              ? obj.product_cart[0].product_id
              : undefined
          ),
          currentPeriodEnd:
            parseDodoDateMs(obj?.next_billing_date) ?? parseDodoDateMs(obj?.expires_at),
          cancelAtPeriodEnd:
            typeof obj?.cancel_at_next_billing_date === 'boolean'
              ? obj.cancel_at_next_billing_date
              : null,
          amountDisplay: amountInfo.amountDisplay,
          currency: amountInfo.currency,
          customerEmailMasked: maskEmail(objEmail),
          summary: `Duplicate delivery skipped (${rawType} already processed).`,
          errorReason: null,
          targetUid: matchedUid || null,
          customerEmailHash: hashEmailForMatch(objEmail),
        });
        res.json({ received: true, duplicate: true });
        return;
      }

      try {
        let updatedRecord: StoredSubscription | null = null;
        let outcome: WebhookEventOutcome = 'ignored';
        let summary = `Verified ${rawType} event (no subscription state change).`;
        let targetUid: string | null =
          objMetaUid ||
          (objCustomerId ? findUidByCustomerId(objCustomerId) : null) ||
          (objEmail ? findUidByEmail(objEmail) : null);
        let customerEmail = objEmail;

        if (rawType.startsWith('subscription.') && obj) {
          updatedRecord = applyDodoSubscriptionObject(obj);
          if (updatedRecord) {
            outcome = 'processed';
            targetUid = updatedRecord.uid;
            customerEmail = updatedRecord.email || customerEmail;
            summary = `Subscription ${updatedRecord.status}${
              updatedRecord.interval ? ` (${updatedRecord.interval})` : ''
            }${updatedRecord.cancelAtPeriodEnd ? ' · cancels at period end' : ''}.`;
          } else {
            summary = `No matching LinkGuard account found for ${rawType}.`;
          }
        } else if (rawType === 'payment.succeeded' && typeof obj?.subscription_id === 'string' && cfg.apiKey) {
          const subRes = await dodoRequest(
            'GET',
            `/subscriptions/${encodeURIComponent(obj.subscription_id)}`
          );
          if (subRes.ok) {
            updatedRecord = applyDodoSubscriptionObject(subRes.data);
            if (updatedRecord) {
              outcome = 'processed';
              targetUid = updatedRecord.uid;
              customerEmail = updatedRecord.email || customerEmail;
              summary = `Payment succeeded${
                amountInfo.amountDisplay ? ` (${amountInfo.amountDisplay})` : ''
              } — synced subscription to ${updatedRecord.status}.`;
            } else {
              summary = `Payment succeeded${
                amountInfo.amountDisplay ? ` (${amountInfo.amountDisplay})` : ''
              }, but no matching account was linked.`;
            }
          } else {
            summary = `Payment succeeded, but Dodo subscription lookup returned HTTP ${subRes.status}.`;
          }
        } else if (rawType === 'payment.succeeded') {
          summary = `Payment succeeded${
            amountInfo.amountDisplay ? ` (${amountInfo.amountDisplay})` : ''
          } — no subscription sync needed.`;
        }

        recordWebhookEvent({
          webhookId: webhookId || 'unknown',
          source: 'webhook',
          eventType: rawType,
          outcome,
          httpStatus: 200,
          duplicate: false,
          signatureVerified: true,
          subscriptionId: updatedRecord?.subscriptionId || objSubId,
          customerId: updatedRecord?.customerId || objCustomerId,
          paymentId: objPaymentId,
          subscriptionStatus:
            updatedRecord?.status ?? (obj?.status ? normalizeSubscriptionStatus(obj.status) : null),
          interval:
            updatedRecord?.interval ??
            resolveIntervalFromProductId(
              typeof obj?.product_id === 'string'
                ? obj.product_id
                : typeof obj?.product_cart?.[0]?.product_id === 'string'
                ? obj.product_cart[0].product_id
                : undefined
            ),
          currentPeriodEnd:
            updatedRecord?.currentPeriodEnd ??
            parseDodoDateMs(obj?.next_billing_date) ??
            parseDodoDateMs(obj?.expires_at),
          cancelAtPeriodEnd:
            updatedRecord !== null
              ? updatedRecord.cancelAtPeriodEnd
              : typeof obj?.cancel_at_next_billing_date === 'boolean'
              ? obj.cancel_at_next_billing_date
              : null,
          amountDisplay: amountInfo.amountDisplay,
          currency: amountInfo.currency,
          customerEmailMasked: maskEmail(customerEmail),
          summary,
          errorReason: null,
          targetUid: targetUid || null,
          customerEmailHash: hashEmailForMatch(customerEmail),
        });
        res.json({ received: true });
      } catch (err: any) {
        recordWebhookEvent({
          webhookId: webhookId || 'unknown',
          source: 'webhook',
          eventType: rawType,
          outcome: 'error',
          httpStatus: 500,
          duplicate: false,
          signatureVerified: true,
          subscriptionId: objSubId,
          customerId: objCustomerId,
          paymentId: objPaymentId,
          subscriptionStatus: obj?.status ? normalizeSubscriptionStatus(obj.status) : null,
          interval: null,
          currentPeriodEnd: null,
          cancelAtPeriodEnd: null,
          amountDisplay: amountInfo.amountDisplay,
          currency: amountInfo.currency,
          customerEmailMasked: maskEmail(objEmail),
          summary: `Server error while processing ${rawType}.`,
          errorReason: typeof err?.message === 'string' ? err.message : 'Webhook processing failed.',
          targetUid:
            objMetaUid ||
            (objCustomerId ? findUidByCustomerId(objCustomerId) : null) ||
            (objEmail ? findUidByEmail(objEmail) : null) ||
            null,
          customerEmailHash: hashEmailForMatch(objEmail),
        });
        res.status(500).json({ error: 'Webhook processing failed.' });
      }
    }
  );

  app.use(express.json({ limit: '100kb' }));

  // Origin-checked CORS for cross-origin extension calls (never wildcard * with credentials)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin && isOriginAllowedForCors(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-LinkGuard-Device-Id, X-LinkGuard-Device-Fp, X-Requested-With'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Expose-Headers', 'X-LinkGuard-Guest-Remaining, Retry-After');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      aiConfigured: checkAiConfigured(),
      billingConfigured: getDodoConfig().configured,
      billingProvider: 'dodo',
    });
  });

  // Firebase-only verifier (used for issuing extension tokens & managing billing)
  const verifyFirebaseBearer: (token: string) => Promise<VerifiedUser | null> = options?.verifyUser
    ? async (token: string) => {
        if (token.startsWith(EXTENSION_TOKEN_PREFIX)) return null;
        return options.verifyUser!(token);
      }
    : options?.verifyToken
    ? async (token: string) => {
        if (token.startsWith(EXTENSION_TOKEN_PREFIX)) return null;
        const uid = await options.verifyToken!(token);
        return uid ? { uid, email: '' } : null;
      }
    : async (token: string) => {
        if (token.startsWith(EXTENSION_TOKEN_PREFIX)) return null;
        return verifyFirebaseUser(token);
      };

  // Accepts either a Firebase ID token or a valid short-lived lgext_ extension token
  // (subscription entitlement is still verified server-side on every AI request)
  const verifyUserBearer = async (token: string): Promise<VerifiedUser | null> => {
    if (!token) return null;
    if (token.startsWith(EXTENSION_TOKEN_PREFIX)) {
      return verifyExtensionToken(token);
    }
    return verifyFirebaseBearer(token);
  };

  const verifyBearer = async (token: string): Promise<string | null> => {
    const user = await verifyUserBearer(token);
    return user?.uid ?? null;
  };

  const hasActiveSubscriptionFn = async (user: VerifiedUser): Promise<boolean> => {
    if (options?.hasActiveSubscription) {
      return options.hasActiveSubscription(user.uid, user.email);
    }
    const existing = subscriptionByUid.get(user.uid);
    if (isSubscriptionRecordActive(existing)) return true;
    const synced = await syncSubscriptionFromDodo(user, false);
    return isSubscriptionRecordActive(synced);
  };

  const aiGuardMiddleware = createAiGuardMiddleware(
    verifyUserBearer,
    hasActiveSubscriptionFn,
    effectiveAiLimits
  );

  // Issue a short-lived signed extension session token (strictly requires a real Firebase ID token)
  app.post('/api/billing/extension-token', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Sign in with Google on the web app to connect your extension.',
      });
      return;
    }
    const rawToken = authHeader.slice(7).trim();
    if (!rawToken || rawToken.startsWith(EXTENSION_TOKEN_PREFIX)) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'A fresh web app sign-in is required to issue an extension session.',
      });
      return;
    }
    const verifiedUser = await verifyFirebaseBearer(rawToken);
    if (!verifiedUser) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Your session expired or your email is unverified. Please sign in again.',
      });
      return;
    }
    const rl = checkRateLimit(`exttok:${verifiedUser.uid}`, 15);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({ error: `Rate limit reached. Try again in ${rl.retryAfterSec}s.` });
      return;
    }
    const issued = signExtensionToken(verifiedUser);
    res.json({
      token: issued.token,
      expiresAt: issued.expiresAt,
    });
  });

  // Billing endpoints (Dodo Payments Checkout Sessions, Customer Portal, Return Verification, Status)
  app.get('/api/billing/status', async (req: Request, res: Response) => {
    const cfg = getDodoConfig();
    const authHeader = req.headers.authorization;
    const verifiedUser =
      authHeader && authHeader.startsWith('Bearer ')
        ? await verifyUserBearer(authHeader.slice(7).trim())
        : null;

    let record: StoredSubscription | null = null;
    if (verifiedUser) {
      record = await syncSubscriptionFromDodo(verifiedUser, false);
    }

    res.json({
      configured: cfg.configured,
      provider: 'dodo',
      signedIn: Boolean(verifiedUser),
      plans: {
        monthly: { available: Boolean(cfg.productMonthly), label: 'Monthly', interval: 'monthly' },
        yearly: { available: Boolean(cfg.productYearly), label: 'Yearly', interval: 'yearly' },
      },
      subscription: toSubscriptionSnapshot(record),
      aiLimits: {
        dailyLimit: effectiveAiLimits.daily,
        monthlyLimit: effectiveAiLimits.monthly,
        videoScriptsLimit: effectiveAiLimits.videoScriptsMonthly,
        perMinuteLimit: effectiveAiLimits.perMinute,
      },
      aiQuota: verifiedUser ? getAiUsageSnapshot(verifiedUser.uid, effectiveAiLimits) : null,
    });
  });

  app.post('/api/billing/create-checkout-session', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const verifiedUser =
      authHeader && authHeader.startsWith('Bearer ')
        ? await verifyFirebaseBearer(authHeader.slice(7).trim())
        : null;
    if (!verifiedUser) {
      res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in with Google before subscribing.' });
      return;
    }

    const cfg = getDodoConfig();
    const interval =
      req.body?.interval === 'yearly' ? 'yearly' : req.body?.interval === 'monthly' ? 'monthly' : '';
    if (!interval) {
      res.status(400).json({ error: 'Choose either the monthly or yearly plan.' });
      return;
    }

    const productId = interval === 'yearly' ? cfg.productYearly : cfg.productMonthly;
    if (!cfg.apiKey || !productId) {
      res.status(503).json({
        code: 'BILLING_NOT_CONFIGURED',
        error:
          'Dodo Payments is not configured yet. Add DODO_PAYMENTS_API_KEY and Dodo product IDs in Settings > Secrets.',
      });
      return;
    }

    const appOrigin = getTrustedAppOrigin(req);
    const existing = subscriptionByUid.get(verifiedUser.uid);
    const payload: Record<string, unknown> = {
      product_cart: [{ product_id: productId, quantity: 1 }],
      return_url: `${appOrigin}/?billing=return`,
      metadata: {
        firebase_uid: verifiedUser.uid,
        plan_interval: interval,
      },
    };
    if (existing?.customerId) {
      payload.customer = { customer_id: existing.customerId };
    } else if (verifiedUser.email) {
      payload.customer = { email: verifiedUser.email };
    }

    const dodoRes = await dodoRequest('POST', '/checkouts', payload);
    const checkoutUrl =
      typeof dodoRes.data?.checkout_url === 'string'
        ? dodoRes.data.checkout_url
        : typeof dodoRes.data?.payment_link === 'string'
        ? dodoRes.data.payment_link
        : '';
    if (!dodoRes.ok || !checkoutUrl) {
      const msg =
        dodoRes.data?.message ||
        dodoRes.data?.error?.message ||
        'Unable to create Dodo Payments checkout session.';
      res
        .status(dodoRes.status >= 400 && dodoRes.status < 600 ? dodoRes.status : 502)
        .json({ error: msg });
      return;
    }
    res.json({ url: checkoutUrl });
  });

  app.post('/api/billing/create-portal-session', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const verifiedUser =
      authHeader && authHeader.startsWith('Bearer ')
        ? await verifyFirebaseBearer(authHeader.slice(7).trim())
        : null;
    if (!verifiedUser) {
      res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in with Google to manage billing.' });
      return;
    }

    const cfg = getDodoConfig();
    if (!cfg.apiKey) {
      res.status(503).json({
        code: 'BILLING_NOT_CONFIGURED',
        error: 'Dodo Payments is not configured yet.',
      });
      return;
    }

    const record = await syncSubscriptionFromDodo(verifiedUser, false);
    if (!record?.customerId) {
      res.status(404).json({ error: 'No billing profile found for this account yet.' });
      return;
    }

    const appOrigin = getTrustedAppOrigin(req);
    const portalRes = await dodoRequest(
      'POST',
      `/customers/${encodeURIComponent(record.customerId)}/customer-portal/session?return_url=${encodeURIComponent(
        `${appOrigin}/`
      )}`
    );
    const portalUrl =
      typeof portalRes.data?.link === 'string'
        ? portalRes.data.link
        : typeof portalRes.data?.url === 'string'
        ? portalRes.data.url
        : '';
    if (!portalRes.ok || !portalUrl) {
      const msg =
        portalRes.data?.message ||
        portalRes.data?.error?.message ||
        'Unable to open Dodo customer portal.';
      res
        .status(portalRes.status >= 400 && portalRes.status < 600 ? portalRes.status : 502)
        .json({ error: msg });
      return;
    }
    res.json({ url: portalUrl });
  });

  app.post('/api/billing/verify-session', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const verifiedUser =
      authHeader && authHeader.startsWith('Bearer ')
        ? await verifyFirebaseBearer(authHeader.slice(7).trim())
        : null;
    if (!verifiedUser) {
      res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in with Google to verify your subscription.' });
      return;
    }

    const subscriptionId = clampString(req.body?.subscriptionId, 160);
    if (!DODO_SUBSCRIPTION_ID_RE.test(subscriptionId)) {
      res.status(400).json({ error: 'Invalid Dodo subscription ID.' });
      return;
    }

    const cfg = getDodoConfig();
    if (!cfg.apiKey) {
      res.status(503).json({ error: 'Dodo Payments is not configured on the server.' });
      return;
    }

    const subRes = await dodoRequest('GET', `/subscriptions/${encodeURIComponent(subscriptionId)}`);
    if (!subRes.ok || !subRes.data) {
      res.status(404).json({ error: 'Subscription could not be verified with Dodo Payments.' });
      return;
    }

    const sub = subRes.data;
    const metaUid =
      typeof sub?.metadata?.firebase_uid === 'string' ? sub.metadata.firebase_uid.trim() : '';
    const custEmail =
      typeof sub?.customer?.email === 'string' ? sub.customer.email.trim().toLowerCase() : '';
    const isOwner =
      (metaUid && metaUid === verifiedUser.uid) ||
      (!metaUid && custEmail && verifiedUser.email && custEmail === verifiedUser.email);
    if (!isOwner) {
      res.status(403).json({ error: 'This subscription belongs to a different account.' });
      return;
    }

    const record = applyDodoSubscriptionObject(sub, verifiedUser.uid, verifiedUser.email);
    if (record) {
      recordWebhookEvent({
        webhookId: `verify_${subscriptionId.slice(0, 48)}`,
        source: 'verify_return',
        eventType: 'subscription.verified',
        outcome: 'processed',
        httpStatus: 200,
        duplicate: false,
        signatureVerified: true,
        subscriptionId: record.subscriptionId || subscriptionId,
        customerId: record.customerId || null,
        paymentId: null,
        subscriptionStatus: record.status,
        interval: record.interval,
        currentPeriodEnd: record.currentPeriodEnd,
        cancelAtPeriodEnd: record.cancelAtPeriodEnd,
        amountDisplay: null,
        currency: null,
        customerEmailMasked: maskEmail(record.email || verifiedUser.email),
        summary: `Verified checkout return — subscription ${record.status}${
          record.interval ? ` (${record.interval})` : ''
        }.`,
        errorReason: null,
        targetUid: verifiedUser.uid,
        customerEmailHash: hashEmailForMatch(record.email || verifiedUser.email),
      });
    }
    res.json({ subscription: toSubscriptionSnapshot(record) });
  });

  // Dodo webhook event log & status viewer (requires auth; per-user isolated unless BILLING_ADMIN_EMAILS)
  app.get('/api/billing/webhooks', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const verifiedUser =
      authHeader && authHeader.startsWith('Bearer ')
        ? await verifyUserBearer(authHeader.slice(7).trim())
        : null;
    if (!verifiedUser) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Sign in with Google to inspect Dodo Payments webhook events.',
      });
      return;
    }

    const rl = checkRateLimit(`whlog:${verifiedUser.uid}`, 60);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({ error: `Rate limit reached. Try again in ${rl.retryAfterSec}s.` });
      return;
    }

    const rawOutcome = typeof req.query.outcome === 'string' ? req.query.outcome : undefined;
    const rawSearch = typeof req.query.search === 'string' ? req.query.search : undefined;
    const rawLimit =
      typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
    const limit = Number.isFinite(rawLimit) ? rawLimit : 50;

    res.setHeader('Cache-Control', 'no-store');
    res.json(buildWebhookLogResponse(verifiedUser, { outcome: rawOutcome, search: rawSearch, limit }));
  });

  // Real-time SSE stream for Dodo webhook events (uses Authorization Bearer header via fetch stream)
  app.get('/api/billing/webhooks/stream', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    const verifiedUser =
      authHeader && authHeader.startsWith('Bearer ')
        ? await verifyUserBearer(authHeader.slice(7).trim())
        : null;
    if (!verifiedUser) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Sign in with Google to stream live Dodo Payments webhook events.',
      });
      return;
    }

    let existingForUser = 0;
    for (const c of webhookStreamClients) {
      if (c.user.uid === verifiedUser.uid) existingForUser += 1;
    }
    if (existingForUser >= MAX_WEBHOOK_STREAMS_PER_USER) {
      res.status(429).json({
        error: 'Too many open webhook log streams for this account. Close another tab and retry.',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client: WebhookStreamClient = {
      id: `whsse_${crypto.randomBytes(6).toString('hex')}`,
      user: verifiedUser,
      isAdmin: isBillingAdmin(verifiedUser),
      res,
    };
    webhookStreamClients.add(client);

    const initial = buildWebhookLogResponse(verifiedUser, { limit: MAX_WEBHOOK_LOG_ENTRIES });
    res.write(`event: webhook_init\ndata: ${JSON.stringify(initial)}\n\n`);

    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(heartbeat);
        webhookStreamClients.delete(client);
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        webhookStreamClients.delete(client);
      }
    }, WEBHOOK_HEARTBEAT_MS);

    const cleanup = () => {
      clearInterval(heartbeat);
      webhookStreamClients.delete(client);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  });

  // Shared guest quota status endpoints (does not consume quota)
  app.get('/api/quota/status', (req: Request, res: Response) => handleQuotaStatus(req, res, verifyBearer));
  app.get('/api/ai/quota', (req: Request, res: Response) => handleQuotaStatus(req, res, verifyBearer));

  // Quick live validation for the server's configured Gemini API key (does not consume guest quota)
  app.post('/api/ai/validate-key', async (req: Request, res: Response) => {
    const ipKey = `kv:ip:${sha256(getClientIp(req)).slice(0, 24)}`;
    const rl = checkRateLimit(ipKey, KEY_VALIDATE_RATE_LIMIT);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({
        configured: checkAiConfigured(),
        ok: false,
        status: 'rate_limited',
        httpStatus: 429,
        model: MODEL,
        latencyMs: null,
        checkedAt: Date.now(),
        message: `Too many validation checks. Wait ${rl.retryAfterSec}s and try again.`,
        rateLimit: { retryAfter: `${rl.retryAfterSec}s` },
        billingNote: GEMINI_BILLING_NOTE,
        usageConsoleUrl: GEMINI_USAGE_CONSOLE_URL,
      });
      return;
    }

    const configured = checkAiConfigured();
    const checkedAt = Date.now();
    if (!configured) {
      res.status(200).json({
        configured: false,
        ok: false,
        status: 'missing',
        httpStatus: 503,
        model: MODEL,
        latencyMs: null,
        checkedAt,
        message: 'No GEMINI_API_KEY is configured on the server. Add one in Settings > Secrets.',
        rateLimit: null,
        billingNote: GEMINI_BILLING_NOTE,
        usageConsoleUrl: GEMINI_USAGE_CONSOLE_URL,
      });
      return;
    }

    const startedAt = Date.now();
    try {
      const response = await aiClient.interactions.create({
        model: MODEL,
        input: 'Reply with OK.',
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      const latencyMs = Math.max(1, Date.now() - startedAt);
      const rateLimit = extractRateLimitHeaders(response);
      res.status(200).json({
        configured: true,
        ok: true,
        status: 'active',
        httpStatus: 200,
        model: MODEL,
        latencyMs,
        checkedAt: Date.now(),
        message: 'Gemini API key is active and responding normally.',
        rateLimit,
        billingNote: GEMINI_BILLING_NOTE,
        usageConsoleUrl: GEMINI_USAGE_CONSOLE_URL,
      });
    } catch (err: unknown) {
      const latencyMs = Math.max(1, Date.now() - startedAt);
      const raw = err as {
        status?: number;
        statusCode?: number;
        message?: string;
        body?: string;
        name?: string;
      };
      const combined = `${raw?.message ?? ''} ${typeof raw?.body === 'string' ? raw.body : ''}`;
      const mapped = extractErrorMessage(err);
      const rateLimit = extractRateLimitHeaders(err);

      let status: string = 'error';
      if (combined.includes('ACCOUNT_STATE_INVALID') || combined.includes('deleted or disabled')) {
        status = 'account_disabled';
      } else if (
        mapped.status === 401 ||
        raw?.name === 'AuthenticationError' ||
        combined.includes('UNAUTHENTICATED')
      ) {
        status = 'auth_failed';
      } else if (
        mapped.status === 403 ||
        combined.includes('PERMISSION_DENIED') ||
        combined.includes('API_KEY_INVALID')
      ) {
        status = 'invalid_key';
      } else if (mapped.status === 429 || combined.includes('RESOURCE_EXHAUSTED')) {
        status = 'rate_limited';
      }

      res.status(200).json({
        configured: true,
        ok: false,
        status,
        httpStatus: mapped.status,
        model: MODEL,
        latencyMs,
        checkedAt: Date.now(),
        message: mapped.message,
        rateLimit,
        billingNote: GEMINI_BILLING_NOTE,
        usageConsoleUrl: GEMINI_USAGE_CONSOLE_URL,
      });
    }
  });

  // Atomically consume 1 free check across signed cookie, device ID, and browser fingerprint (IP is rate-limit only)
  app.post('/api/quota/consume', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const uid = await verifyBearer(authHeader.slice(7).trim());
      if (uid) {
        res.json({ allowed: true, signedIn: true, limit: FREE_GUEST_LIMIT, used: 0, remaining: null });
        return;
      }
      res.status(401).json({ error: 'Your session expired. Please sign in again.' });
      return;
    }

    const action = clampString(req.body?.action, 32);
    if (!ALLOWED_QUOTA_ACTIONS.has(action)) {
      res.status(400).json({ error: 'Unsupported check action.' });
      return;
    }

    const keys = resolveGuestKeys(req, res, true);
    const rl = checkRateLimit(`qc:${keys.ipKey}`, QUOTA_CONSUME_RATE_LIMIT);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({ error: `Too many requests. Wait ${rl.retryAfterSec}s and try again.` });
      return;
    }

    const used = getGuestUsed(keys);
    if (used >= FREE_GUEST_LIMIT) {
      recordGuestUsage(keys, used);
      res.setHeader('X-LinkGuard-Guest-Remaining', '0');
      res.status(402).json({
        allowed: false,
        signedIn: false,
        code: 'GUEST_QUOTA_EXCEEDED',
        error: `Free limit reached (${FREE_GUEST_LIMIT}/${FREE_GUEST_LIMIT}) on this device or browser. Sign in with Google for unlimited checks and cloud history.`,
        limit: FREE_GUEST_LIMIT,
        used,
        remaining: 0,
      });
      return;
    }

    const nextUsed = used + 1;
    recordGuestUsage(keys, nextUsed);
    const remaining = Math.max(0, FREE_GUEST_LIMIT - nextUsed);
    res.setHeader('X-LinkGuard-Guest-Remaining', String(remaining));
    res.json({
      allowed: true,
      signedIn: false,
      limit: FREE_GUEST_LIMIT,
      used: nextUsed,
      remaining,
    });
  });

  // 1. AI Site Security Brief (Structured JSON)
  app.post('/api/ai/explain-site', aiGuardMiddleware, async (req: Request, res: Response) => {
    if (!checkAiConfigured()) {
      res.status(503).json({ error: 'Gemini AI is not configured. Check Settings > Secrets.' });
      return;
    }

    const url = clampString(req.body?.url, 500);
    const rootDomain = clampString(req.body?.rootDomain, 200);
    const decodedHostname = clampString(req.body?.decodedHostname, 250);
    const score = Number.isFinite(Number(req.body?.score))
      ? Math.max(0, Math.min(100, Math.round(Number(req.body.score))))
      : 0;
    const rawSignals = Array.isArray(req.body?.signals) ? req.body.signals.slice(0, 10) : [];
    const signalsText = rawSignals
      .map((s: any) => `- [L${Number(s?.layer) || 1}] ${clampString(s?.title, 100)}: ${clampString(s?.detail, 220)}`)
      .join('\n');
    const rdapAgeDays =
      typeof req.body?.rdapAgeDays === 'number' && Number.isFinite(req.body.rdapAgeDays)
        ? Math.round(req.body.rdapAgeDays)
        : null;

    if (!rootDomain && !url) {
      res.status(400).json({ error: 'Provide a URL or domain to analyze.' });
      return;
    }

    try {
      const prompt = [
        `URL: ${url || 'unknown'}`,
        `Decoded hostname: ${decodedHostname || rootDomain}`,
        `True root domain: ${rootDomain}`,
        `Automated risk score: ${score}/100`,
        rdapAgeDays !== null ? `Domain age (RDAP): ${rdapAgeDays} days` : 'Domain age (RDAP): unavailable',
        signalsText ? `Detected signals:\n${signalsText}` : 'Detected signals: none',
      ].join('\n');

      const interaction = await aiClient.interactions.create({
        model: MODEL,
        system_instruction:
          'You are LinkGuard AI, a calm, friendly, expert cybersecurity advisor for everyday users. Analyze the provided link scan signals accurately without inventing facts not supported by the signals. Keep every field concise, plain-English, and immediately actionable.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'low', max_output_tokens: 450 },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              verdict: {
                type: 'string',
                enum: ['safe', 'caution', 'danger'],
              },
              headline: {
                type: 'string',
                description: 'Short 4-8 word plain-English verdict headline.',
              },
              plainExplanation: {
                type: 'string',
                description: 'Two short sentences explaining what this site appears to be and why.',
              },
              likelyImpersonation: {
                type: 'string',
                description: 'Brand being impersonated, or "None" if not impersonating a brand.',
              },
              recommendedAction: {
                type: 'string',
                description: 'Clear single action the user should take right now.',
              },
              confidence: {
                type: 'integer',
                description: 'Confidence percentage between 50 and 99.',
              },
              safetyTips: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly 3 crisp, tailored safety steps.',
              },
            },
            required: [
              'verdict',
              'headline',
              'plainExplanation',
              'likelyImpersonation',
              'recommendedAction',
              'confidence',
              'safetyTips',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Empty response from AI model.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      commitGuestQuota(res);
      commitAiUsage(res);
      res.json(parsed);
    } catch (err) {
      const { status, message } = extractErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. AI Scam / Phishing Message Scanner (Structured JSON)
  app.post('/api/ai/scan-message', aiGuardMiddleware, async (req: Request, res: Response) => {
    if (!checkAiConfigured()) {
      res.status(503).json({ error: 'Gemini AI is not configured. Check Settings > Secrets.' });
      return;
    }

    const message = clampString(req.body?.message, 3000);
    if (message.length < 6) {
      res.status(400).json({ error: 'Paste at least a short message or link snippet to inspect.' });
      return;
    }

    try {
      const interaction = await aiClient.interactions.create({
        model: MODEL,
        system_instruction:
          'You are LinkGuard AI, a scam and social-engineering detector protecting users from phishing SMS, WhatsApp texts, fake emails, delivery scams, KYC lures, crypto wallet swaps, and ClickFix prompts. Analyze the pasted message carefully. Flag exact deceptive phrases as redFlags. Be calm and practical.',
        input: `Analyze this suspicious message:\n"""\n${message}\n"""`,
        store: false,
        generation_config: { thinking_level: 'low', max_output_tokens: 550 },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              riskScore: { type: 'integer', description: '0 to 100 scam likelihood score.' },
              verdict: { type: 'string', enum: ['likely_safe', 'suspicious', 'likely_scam'] },
              headline: { type: 'string', description: 'Short 4-8 word verdict.' },
              summary: { type: 'string', description: 'Concise 2-sentence explanation.' },
              tacticsDetected: {
                type: 'array',
                items: { type: 'string' },
                description: 'Psychological tactics (e.g., Artificial Urgency, Brand Spoofing, Credential Lure).',
              },
              redFlags: {
                type: 'array',
                items: { type: 'string' },
                description: 'Short quoted phrases or links from the message that are suspicious.',
              },
              safeNextStep: {
                type: 'string',
                description: 'Exact practical step the user should take.',
              },
            },
            required: [
              'riskScore',
              'verdict',
              'headline',
              'summary',
              'tacticsDetected',
              'redFlags',
              'safeNextStep',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Empty response from AI model.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      commitGuestQuota(res);
      commitAiUsage(res);
      res.json(parsed);
    } catch (err) {
      const { status, message: errMsg } = extractErrorMessage(err);
      res.status(status).json({ error: errMsg });
    }
  });

  // 2b. AI 15-Second Promo Video Script Generator (TikTok & YouTube Shorts, Structured JSON)
  app.post('/api/ai/video-script', aiGuardMiddleware, async (req: Request, res: Response) => {
    if (!checkAiConfigured()) {
      res.status(503).json({ error: 'Gemini AI is not configured. Check Settings > Secrets.' });
      return;
    }

    const platformRaw = clampString(req.body?.platform, 24);
    const toneRaw = clampString(req.body?.tone, 24);
    const focusRaw = clampString(req.body?.focus, 32);
    const audience = clampString(req.body?.audience, 120);

    const platformLabel =
      platformRaw === 'tiktok'
        ? 'TikTok (9:16 vertical, fast scroll-stopper)'
        : platformRaw === 'youtube_shorts'
        ? 'YouTube Shorts (9:16 vertical, punchy clarity)'
        : platformRaw === 'instagram_reels'
        ? 'Instagram Reels (9:16 vertical, crisp visual pacing)'
        : 'TikTok & YouTube Shorts (9:16 vertical)';

    const toneLabel =
      toneRaw === 'story'
        ? 'Relatable everyday story'
        : toneRaw === 'warning'
        ? 'Urgent scam-warning alert'
        : toneRaw === 'builder'
        ? 'Authentic indie builder sharing what they built'
        : 'Punchy, fast-paced viral hook';

    const focusLabel =
      focusRaw === 'qr_plus_layers'
        ? 'QR Code Quishing Scanner with glowing radar + LinkGuard 3-layer protection'
        : focusRaw === 'custom_rules'
        ? 'Clean empty-start control (custom rules or 1-click Import Defaults) + LinkGuard 3-layer protection'
        : 'LinkGuard 3-layer protection: Layer 1 URL & lookalike/domain-age checks, Layer 2 DOM phishing form & clickjack defense, Layer 3 runtime download, clipboard & push-spam alerts';

    try {
      const prompt = [
        'Write a crisp, high-retention 15-second promo video kit for LinkGuard (a Manifest V3 Chrome extension + web workbench at https://link-guard-ten.vercel.app/).',
        `Target platform: ${platformLabel}`,
        `Tone/style: ${toneLabel}`,
        `Main angle: ${focusLabel}`,
        audience ? `Target viewer: ${audience}` : 'Target viewer: everyday internet users who want simple scam protection',
        '',
        'Real LinkGuard features you may accurately reference (do not invent fake stats or unbuilt features):',
        '- Layer 1 (URL & Domain): Detects Punycode/Unicode lookalike domains, @ URL tricks, subdomain spoofing, brand typosquatting, and newly registered domains via RDAP.',
        '- Layer 2 (Live Page DOM): Flags cross-domain credential/OTP/card forms, brand/title mismatches, scareware text, and neutralizes invisible clickjacking overlays.',
        '- Layer 3 (Runtime Defense): Warns on double-extension downloads (like .pdf.exe), silent clipboard hijacks (wallet swaps & ClickFix shell commands), and push notification spam.',
        '- Bonus tools: Local QR Code Scanner (never auto-opens decoded URLs), optional AI Scam Message Checker, quick Whitelist/Block button in the popup, and empty-start custom rules with Import Defaults.',
        '',
        'Keep the full voiceover under 42 words total so it fits comfortably inside 15 seconds when read aloud.',
        'Provide 3 distinct scroll-stopping opening hooks, exactly 4 timed storyboard beats covering 0-3s, 3-7s, 7-11s, and 11-15s (each with a copy-pasteable AI video generation prompt suitable for Google Vids / Veo / Flow), a ready-to-post caption, 5 concise hashtags, and a short CTA line.',
      ].join('\n');

      const interaction = await aiClient.interactions.create({
        model: MODEL,
        system_instruction:
          'You are an expert short-form video scriptwriter specializing in crisp 15-second TikTok and YouTube Shorts product demos. Use simple, everyday English with zero jargon, high curiosity hooks, and visual prompts ready for AI video tools like Google Vids and Veo.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'low', max_output_tokens: 1100 },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Short catchy concept title (4-8 words).' },
              durationSec: { type: 'integer', description: 'Always 15.' },
              hooks: {
                type: 'array',
                description: 'Exactly 3 scroll-stopping 15-second video hooks.',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string', description: 'Hook angle label (2-4 words).' },
                    hookLine: { type: 'string', description: 'Exact first spoken line (under 14 words).' },
                    whyItWorks: { type: 'string', description: 'One short sentence explaining why viewers stop scrolling.' },
                    platform: { type: 'string', description: 'Best platform fit, e.g. TikTok or YouTube Shorts.' },
                  },
                  required: ['title', 'hookLine', 'whyItWorks', 'platform'],
                },
              },
              beats: {
                type: 'array',
                description: 'Exactly 4 storyboard beats spanning 0-3s, 3-7s, 7-11s, and 11-15s.',
                items: {
                  type: 'object',
                  properties: {
                    timeRange: { type: 'string', description: 'e.g. 0-3s' },
                    layerLabel: { type: 'string', description: 'e.g. Hook, Layer 1 · URL, Layer 2 · Page, Layer 3 · Runtime + CTA' },
                    voiceover: { type: 'string', description: 'Short spoken line for this beat.' },
                    onScreenText: { type: 'string', description: 'Bold 2-6 word caption overlay.' },
                    videoPrompt: { type: 'string', description: 'Detailed visual prompt ready for Google Vids / Veo / Flow.' },
                  },
                  required: ['timeRange', 'layerLabel', 'voiceover', 'onScreenText', 'videoPrompt'],
                },
              },
              caption: { type: 'string', description: 'Ready-to-post short caption including https://link-guard-ten.vercel.app/' },
              hashtags: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly 5 relevant hashtags including #.',
              },
              ctaLine: { type: 'string', description: 'Short closing call-to-action line.' },
            },
            required: ['title', 'durationSec', 'hooks', 'beats', 'caption', 'hashtags', 'ctaLine'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Empty response from AI model.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      commitGuestQuota(res);
      commitAiUsage(res);
      res.json(parsed);
    } catch (err) {
      const { status, message: errMsg } = extractErrorMessage(err);
      res.status(status).json({ error: errMsg });
    }
  });

  // 3. Streaming AI Safety Advisor (SSE)
  app.post('/api/ai/ask', aiGuardMiddleware, async (req: Request, res: Response) => {
    if (!checkAiConfigured()) {
      res.status(503).json({ error: 'Gemini AI is not configured. Check Settings > Secrets.' });
      return;
    }

    const question = clampString(req.body?.question, 600);
    const context = clampString(req.body?.context, 1800);
    if (!question) {
      res.status(400).json({ error: 'Enter a question for LinkGuard AI.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const stream = await aiClient.interactions.create({
        model: MODEL,
        system_instruction:
          'You are LinkGuard AI, a calm, concise personal web-security copilot. Answer the user directly in 2 to 4 crisp sentences (or short bullets when helpful). Never use scary jargon. Ground your advice in the provided live scan context.',
        input: context ? `Current Tab Scan Context:\n${context}\n\nUser Question: ${question}` : question,
        generation_config: { thinking_level: 'low', max_output_tokens: 380 },
        stream: true,
        store: false,
      });

      let quotaCommittedForStream = false;
      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          if (!quotaCommittedForStream) {
            quotaCommittedForStream = true;
            const remaining = commitGuestQuota(res);
            if (remaining !== null) {
              writeEvent({ type: 'quota', remaining });
            }
            const aiQuota = commitAiUsage(res);
            if (aiQuota) {
              writeEvent({ type: 'ai_quota', aiQuota });
            }
          }
          writeEvent({ type: 'delta', text: event.delta.text });
        }
      }
      writeEvent({ type: 'done' });
      res.end();
    } catch (err) {
      const { message } = extractErrorMessage(err);
      writeEvent({ type: 'error', message });
      res.end();
    }
  });

  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.path}` });
  });

  return app;
}

export function resetQuotaStateForTests(): void {
  guestUsageByKey.clear();
  rateBuckets.clear();
  verifiedTokenCache.clear();
  subscriptionByUid.clear();
  dodoSyncThrottleByUid.clear();
  aiUsageByUid.clear();
  globalAiDaily = { dayKey: '', used: 0 };
  webhookEvents = [];
  for (const client of webhookStreamClients) {
    try {
      if (!client.res.writableEnded) client.res.end();
    } catch {
      // ignore teardown errors in tests
    }
  }
  webhookStreamClients.clear();
}

async function startServer() {
  const app = createApiApp();

  // Vite dev middleware or production static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(SERVER_DIR, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req: Request, res: Response, next) => {
        if (req.path.startsWith('/api/')) return next();
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LinkGuard server listening on http://localhost:${PORT}`);
  });
}

const isDirectRun =
  !process.env.VERCEL &&
  Boolean(SERVER_FILE) &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(SERVER_FILE);

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start LinkGuard server:', err);
    process.exit(1);
  });
}
