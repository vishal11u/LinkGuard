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
const FREE_GUEST_AI_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;
const GUEST_RATE_LIMIT = 15;
const AUTH_RATE_LIMIT = 40;
const TOKEN_CACHE_TTL_MS = 5 * 60_000;
const GUEST_COOKIE_NAME = 'lg_gid';
const GUEST_HMAC_SECRET = process.env.GUEST_QUOTA_SECRET || crypto.randomBytes(32).toString('hex');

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

const rateBuckets = new Map<string, number[]>();
const guestUsageByKey = new Map<string, number>();
const verifiedTokenCache = new Map<string, { uid: string; expiresAt: number }>();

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

function signGuestId(id: string): string {
  const sig = crypto.createHmac('sha256', GUEST_HMAC_SECRET).update(id).digest('hex').slice(0, 24);
  return `${id}.${sig}`;
}

function verifyGuestCookie(raw: string | null): string | null {
  if (!raw || !raw.includes('.')) return null;
  const [id, sig] = raw.split('.');
  if (!id || !sig || id.length < 16 || id.length > 64) return null;
  const expected = crypto.createHmac('sha256', GUEST_HMAC_SECRET).update(id).digest('hex').slice(0, 24);
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
  } catch {
    return null;
  }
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
    if (!user?.localId) return null;
    if (verifiedTokenCache.size > 2000) {
      verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(cacheKey, { uid: user.localId, expiresAt: Date.now() + TOKEN_CACHE_TTL_MS });
    return user.localId;
  } catch {
    return null;
  }
}

async function aiGuardMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const uid = await verifyFirebaseIdToken(token);
    if (!uid) {
      res.status(401).json({ error: 'Your session expired. Please sign in again to use AI tools.' });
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

  // Guest path: rate-limit + enforce 5 free server-side AI checks across IP and signed cookie
  const ipHash = sha256(getClientIp(req)).slice(0, 24);
  const rl = checkRateLimit(`ip:${ipHash}`, GUEST_RATE_LIMIT);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    res.status(429).json({ error: `Too many requests. Please wait ${rl.retryAfterSec}s and try again.` });
    return;
  }

  let guestId = verifyGuestCookie(parseCookie(req.headers.cookie, GUEST_COOKIE_NAME));
  if (!guestId) {
    guestId = crypto.randomBytes(16).toString('hex');
    const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader(
      'Set-Cookie',
      `${GUEST_COOKIE_NAME}=${encodeURIComponent(signGuestId(guestId))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${isSecure ? '; Secure' : ''}`
    );
  }

  const ipKey = `ip:${ipHash}`;
  const cookieKey = `ck:${guestId}`;
  const used = Math.max(guestUsageByKey.get(ipKey) ?? 0, guestUsageByKey.get(cookieKey) ?? 0);

  if (used >= FREE_GUEST_AI_LIMIT) {
    res.status(402).json({
      error: `Free guest limit reached (${FREE_GUEST_AI_LIMIT}/${FREE_GUEST_AI_LIMIT}). Sign in with Google for unlimited AI analysis.`,
      code: 'GUEST_QUOTA_EXCEEDED',
    });
    return;
  }

  const nextUsed = used + 1;
  guestUsageByKey.set(ipKey, nextUsed);
  guestUsageByKey.set(cookieKey, nextUsed);
  res.setHeader('X-LinkGuard-Guest-Remaining', String(Math.max(0, FREE_GUEST_AI_LIMIT - nextUsed)));
  next();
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, aiConfigured: hasApiKey() });
  });

  // Guest AI quota status endpoint (does not consume quota)
  app.get('/api/ai/quota', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const uid = await verifyFirebaseIdToken(authHeader.slice(7).trim());
      if (uid) {
        res.json({ signedIn: true, limit: FREE_GUEST_AI_LIMIT, used: 0, remaining: null });
        return;
      }
    }
    const ipHash = sha256(getClientIp(req)).slice(0, 24);
    const guestId = verifyGuestCookie(parseCookie(req.headers.cookie, GUEST_COOKIE_NAME));
    const used = Math.max(
      guestUsageByKey.get(`ip:${ipHash}`) ?? 0,
      guestId ? guestUsageByKey.get(`ck:${guestId}`) ?? 0 : 0
    );
    res.json({
      signedIn: false,
      limit: FREE_GUEST_AI_LIMIT,
      used,
      remaining: Math.max(0, FREE_GUEST_AI_LIMIT - used),
    });
  });

  // 1. AI Site Security Brief (Structured JSON)
  app.post('/api/ai/explain-site', aiGuardMiddleware, async (req: Request, res: Response) => {
    if (!hasApiKey()) {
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

      const interaction = await ai.interactions.create({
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
      res.json(parsed);
    } catch (err) {
      const { status, message } = extractErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. AI Scam / Phishing Message Scanner (Structured JSON)
  app.post('/api/ai/scan-message', aiGuardMiddleware, async (req: Request, res: Response) => {
    if (!hasApiKey()) {
      res.status(503).json({ error: 'Gemini AI is not configured. Check Settings > Secrets.' });
      return;
    }

    const message = clampString(req.body?.message, 4500);
    if (message.length < 6) {
      res.status(400).json({ error: 'Paste at least a short message or link snippet to inspect.' });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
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

      res.json(JSON.parse(rawText));
    } catch (err) {
      const { status, message: errMsg } = extractErrorMessage(err);
      res.status(status).json({ error: errMsg });
    }
  });

  // 3. Streaming AI Safety Advisor (SSE)
  app.post('/api/ai/ask', aiGuardMiddleware, async (req: Request, res: Response) => {
    if (!hasApiKey()) {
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
      const stream = await ai.interactions.create({
        model: MODEL,
        system_instruction:
          'You are LinkGuard AI, a calm, concise personal web-security copilot. Answer the user directly in 2 to 4 crisp sentences (or short bullets when helpful). Never use scary jargon. Ground your advice in the provided live scan context.',
        input: context ? `Current Tab Scan Context:\n${context}\n\nUser Question: ${question}` : question,
        generation_config: { thinking_level: 'low' },
        stream: true,
        store: false,
      });

      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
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

startServer().catch((err) => {
  console.error('Failed to start LinkGuard server:', err);
  process.exit(1);
});
