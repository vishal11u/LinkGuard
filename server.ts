import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL = 'gemini-helium';
const FREE_GUEST_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;
const GUEST_RATE_LIMIT = 20;
const QUOTA_CONSUME_RATE_LIMIT = 25;
const KEY_VALIDATE_RATE_LIMIT = 6;
const AUTH_RATE_LIMIT = 40;
const TOKEN_CACHE_TTL_MS = 5 * 60_000;
const GUEST_COOKIE_NAME = 'lg_gid';
const QUOTA_STORE_DIR = path.resolve(__dirname, '.runtime');
const QUOTA_STORE_PATH = path.join(QUOTA_STORE_DIR, 'guest-quota.json');
const GUEST_SECRET_PATH = path.join(QUOTA_STORE_DIR, 'guest-secret');
const MAX_QUOTA_KEYS = 10_000;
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
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '';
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

const rateBuckets = new Map<string, number[]>();
const guestUsageByKey = new Map<string, QuotaEntry>();
const verifiedTokenCache = new Map<string, { uid: string; expiresAt: number }>();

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

async function verifyFirebaseIdToken(idToken: string): Promise<string | null> {
  if (!FIREBASE_WEB_API_KEY || !idToken || idToken.length < 40) return null;
  const cacheKey = sha256(idToken);
  const cached = verifiedTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.uid;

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
    const data = (await res.json()) as { users?: Array<{ localId?: string; emailVerified?: boolean }> };
    const user = data?.users?.[0];
    // Match Firestore security rules: require verified email on server-side AI routes too
    if (!user?.localId || user.emailVerified !== true) return null;
    if (verifiedTokenCache.size > 2000) {
      verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(cacheKey, { uid: user.localId, expiresAt: Date.now() + TOKEN_CACHE_TTL_MS });
    return user.localId;
  } catch {
    return null;
  }
}

function createAiGuardMiddleware(
  verifyTokenFn: (token: string) => Promise<string | null>,
  checkAiConfiguredFn: () => boolean
) {
  return async function aiGuardMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const uid = await verifyTokenFn(authHeader.slice(7).trim());
      if (!uid) {
        res.status(401).json({ error: 'Your session expired or your email is unverified. Please sign in again to use AI tools.' });
        return;
      }
      const rl = checkRateLimit(`uid:${uid}`, AUTH_RATE_LIMIT);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec));
        res.status(429).json({ error: `Rate limit reached. Try again in ${rl.retryAfterSec}s.` });
        return;
      }
      next();
      return;
    }

    // Guest path: rate-limit by IP, enforce 5 free checks strictly by signed cookie + device ID + fingerprint
    const keys = resolveGuestKeys(req, res, true);
    const rl = checkRateLimit(keys.ipKey, GUEST_RATE_LIMIT);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({ error: `Too many requests. Please wait ${rl.retryAfterSec}s and try again.` });
      return;
    }

    const used = getGuestUsed(keys);
    if (used >= FREE_GUEST_LIMIT) {
      recordGuestUsage(keys, used);
      res.setHeader('X-LinkGuard-Guest-Remaining', '0');
      res.status(402).json({
        error: `Free limit reached (${FREE_GUEST_LIMIT}/${FREE_GUEST_LIMIT}) on this device or browser. Sign in with Google for unlimited checks and cloud history.`,
        code: 'GUEST_QUOTA_EXCEEDED',
        used,
        remaining: 0,
        limit: FREE_GUEST_LIMIT,
      });
      return;
    }

    if (!checkAiConfiguredFn()) {
      res.setHeader('X-LinkGuard-Guest-Remaining', String(Math.max(0, FREE_GUEST_LIMIT - used)));
      res.status(503).json({ error: 'Gemini AI is not configured. Check Settings > Secrets.' });
      return;
    }

    // Defer quota deduction until the AI call actually succeeds so failed requests never burn a guest check.
    res.setHeader('X-LinkGuard-Guest-Remaining', String(Math.max(0, FREE_GUEST_LIMIT - used)));
    const pending: PendingGuestQuota = {
      keys,
      usedBefore: used,
      committed: false,
      commit: () => {
        if (pending.committed) {
          return Math.max(0, FREE_GUEST_LIMIT - getGuestUsed(keys));
        }
        pending.committed = true;
        const latestUsed = getGuestUsed(keys);
        const nextUsed = Math.min(FREE_GUEST_LIMIT, Math.max(pending.usedBefore, latestUsed) + 1);
        recordGuestUsage(keys, nextUsed);
        return Math.max(0, FREE_GUEST_LIMIT - nextUsed);
      },
    };
    res.locals.pendingGuestQuota = pending;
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
  isAiConfigured?: () => boolean;
}) {
  const aiClient = options?.aiClient ?? ai;
  const checkAiConfigured = options?.isAiConfigured ?? hasApiKey;
  const app = express();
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
    res.json({ ok: true, aiConfigured: checkAiConfigured() });
  });

  const verifyBearer = options?.verifyToken ?? verifyFirebaseIdToken;
  const aiGuardMiddleware = createAiGuardMiddleware(verifyBearer, checkAiConfigured);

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
        generation_config: { thinking_level: 'low' },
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

    const message = clampString(req.body?.message, 4500);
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
        generation_config: { thinking_level: 'low' },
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
        generation_config: { thinking_level: 'low' },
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
    const context = clampString(req.body?.context, 2400);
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
        generation_config: { thinking_level: 'low' },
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

  return app;
}

export function resetQuotaStateForTests(): void {
  guestUsageByKey.clear();
  rateBuckets.clear();
  verifiedTokenCache.clear();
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
    const distDir = path.resolve(__dirname, 'dist');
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
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start LinkGuard server:', err);
    process.exit(1);
  });
}
