import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  createApiApp,
  isOriginAllowedForCors,
  loadOrCreateGuestSecret,
  resetQuotaStateForTests,
  signExtensionToken,
  signGuestId,
  verifyDodoWebhookSignature,
  verifyExtensionToken,
  verifyGuestCookie,
} from '../server';

interface TestResponse {
  status: number;
  headers: Headers;
  text: string;
  json: any;
}

async function withServer(
  app: ReturnType<typeof createApiApp>,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function sendJson(
  url: string,
  opts: { method?: string; headers?: Record<string, string>; body?: unknown } = {}
): Promise<TestResponse> {
  const res = await fetch(url, {
    method: opts.method ?? 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers ?? {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON (e.g. SSE or 204)
  }
  return { status: res.status, headers: res.headers, text, json };
}

function fakeDeviceHeaders(idSuffix: string, fpChar: string): Record<string, string> {
  return {
    'X-LinkGuard-Device-Id': `lg-test-device-${idSuffix.padEnd(16, '0')}`,
    'X-LinkGuard-Device-Fp': fpChar.repeat(64),
  };
}

describe('Server Quota, AI Subscription Paywall & Dodo Webhook Safeguards', () => {
  afterEach(() => {
    resetQuotaStateForTests();
  });

  it('persists and reuses fallback signing secret across restarts', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-secret-'));
    const secretPath = path.join(tmpDir, 'guest-secret');
    const prev = process.env.GUEST_QUOTA_SECRET;
    delete process.env.GUEST_QUOTA_SECRET;
    try {
      const s1 = loadOrCreateGuestSecret(secretPath);
      const s2 = loadOrCreateGuestSecret(secretPath);
      assert.equal(s1.length, 64);
      assert.equal(s1, s2);
    } finally {
      if (prev !== undefined) process.env.GUEST_QUOTA_SECRET = prev;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects tampered signed guest cookies', () => {
    const secret = 'a'.repeat(64);
    const id = '1234567890abcdef1234567890abcdef';
    const signed = signGuestId(id, secret);
    assert.equal(verifyGuestCookie(signed, secret), id);
    assert.equal(verifyGuestCookie(`${id}.000000000000000000000000`, secret), null);
    assert.equal(verifyGuestCookie(signed, 'b'.repeat(64)), null);
  });

  it('blocks unauthenticated and unsubscribed AI calls, allows active Pro subscribers', async () => {
    const subscribedUids = new Set(['pro-user-1']);
    const app = createApiApp({
      isAiConfigured: () => true,
      verifyUser: async (token) => {
        if (token === 'valid-free-token') return { uid: 'free-user-1', email: 'free@example.com' };
        if (token === 'valid-pro-token') return { uid: 'pro-user-1', email: 'pro@example.com' };
        return null;
      },
      hasActiveSubscription: async (uid) => subscribedUids.has(uid),
      aiClient: {
        interactions: {
          create: async () => ({
            output_text: JSON.stringify({
              riskScore: 85,
              verdict: 'likely_scam',
              headline: 'Suspicious urgency',
              summary: 'Looks like a phishing text.',
              tacticsDetected: ['Urgency'],
              redFlags: ['verify now'],
              safeNextStep: 'Do not click the link.',
            }),
          }),
        },
      } as any,
    });

    await withServer(app, async (baseUrl) => {
      // 1. Guest without Authorization -> 401 AUTH_REQUIRED
      const guestRes = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: fakeDeviceHeaders('guest-ai', '1'),
        body: { message: 'Urgent verify your bank account now' },
      });
      assert.equal(guestRes.status, 401);
      assert.equal(guestRes.json.code, 'AUTH_REQUIRED');

      // 2. Signed-in user without Pro subscription -> 402 SUBSCRIPTION_REQUIRED
      const freeRes = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: { Authorization: 'Bearer valid-free-token' },
        body: { message: 'Urgent verify your bank account now' },
      });
      assert.equal(freeRes.status, 402);
      assert.equal(freeRes.json.code, 'SUBSCRIPTION_REQUIRED');

      // 3. Signed-in user with active Pro subscription -> 200 OK
      const proRes = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: { Authorization: 'Bearer valid-pro-token' },
        body: { message: 'Urgent verify your bank account now' },
      });
      assert.equal(proRes.status, 200);
      assert.equal(proRes.json.verdict, 'likely_scam');

      // 4. All other AI routes also enforce 401/402
      const explainGuest = await sendJson(`${baseUrl}/api/ai/explain-site`, {
        body: { rootDomain: 'example.com' },
      });
      assert.equal(explainGuest.status, 401);

      const scriptFree = await sendJson(`${baseUrl}/api/ai/video-script`, {
        headers: { Authorization: 'Bearer valid-free-token' },
        body: { platform: 'tiktok' },
      });
      assert.equal(scriptFree.status, 402);
      assert.equal(scriptFree.json.code, 'SUBSCRIPTION_REQUIRED');
    });
  });

  it('streams SSE AI Advisor only for verified Pro subscribers', async () => {
    const app = createApiApp({
      isAiConfigured: () => true,
      verifyUser: async (token) =>
        token === 'valid-pro-token'
          ? { uid: 'pro-sse', email: 'pro@example.com' }
          : token === 'valid-free-token'
          ? { uid: 'free-sse', email: 'free@example.com' }
          : null,
      hasActiveSubscription: async (uid) => uid === 'pro-sse',
      aiClient: {
        interactions: {
          create: async () =>
            (async function* () {
              yield { event_type: 'step.delta', delta: { type: 'text', text: 'Stay cautious.' } };
            })(),
        },
      } as any,
    });

    await withServer(app, async (baseUrl) => {
      const freeAsk = await sendJson(`${baseUrl}/api/ai/ask`, {
        headers: { Authorization: 'Bearer valid-free-token' },
        body: { question: 'Is this link safe?' },
      });
      assert.equal(freeAsk.status, 402);
      assert.equal(freeAsk.json.code, 'SUBSCRIPTION_REQUIRED');

      const proAsk = await sendJson(`${baseUrl}/api/ai/ask`, {
        headers: { Authorization: 'Bearer valid-pro-token' },
        body: { question: 'Is this link safe?' },
      });
      assert.equal(proAsk.status, 200);
      assert.match(proAsk.text, /"type":"delta","text":"Stay cautious\."/);
    });
  });

  it('verifies Dodo Standard Webhooks HMAC-SHA256 Base64 signatures and rejects tampering or replays', () => {
    const keyBytes = crypto.randomBytes(24);
    const secret = `whsec_${keyBytes.toString('base64')}`;
    const webhookId = 'msg_test_0123456789';
    const rawBody = Buffer.from(JSON.stringify({ type: 'subscription.active', data: { subscription_id: 'sub_123' } }), 'utf8');
    const nowSec = 1_700_000_000;
    const validSig = crypto
      .createHmac('sha256', keyBytes)
      .update(`${webhookId}.${nowSec}.${rawBody.toString('utf8')}`, 'utf8')
      .digest('base64');

    assert.equal(
      verifyDodoWebhookSignature(
        rawBody,
        { webhookId, webhookTimestamp: String(nowSec), webhookSignature: `v1,${validSig}` },
        secret,
        nowSec
      ),
      true
    );
    assert.equal(
      verifyDodoWebhookSignature(
        Buffer.from('{"tampered":true}', 'utf8'),
        { webhookId, webhookTimestamp: String(nowSec), webhookSignature: `v1,${validSig}` },
        secret,
        nowSec
      ),
      false
    );
    assert.equal(
      verifyDodoWebhookSignature(
        rawBody,
        { webhookId, webhookTimestamp: String(nowSec - 600), webhookSignature: `v1,${validSig}` },
        secret,
        nowSec
      ),
      false
    );
    assert.equal(
      verifyDodoWebhookSignature(
        rawBody,
        { webhookId, webhookTimestamp: String(nowSec), webhookSignature: `v1,${Buffer.alloc(32).toString('base64')}` },
        secret,
        nowSec
      ),
      false
    );
  });

  it('reports unconfigured Dodo billing status cleanly without leaking secrets', async () => {
    const prevKey = process.env.DODO_PAYMENTS_API_KEY;
    const prevMonthly = process.env.DODO_PRODUCT_MONTHLY;
    const prevYearly = process.env.DODO_PRODUCT_YEARLY;
    delete process.env.DODO_PAYMENTS_API_KEY;
    delete process.env.DODO_PRODUCT_MONTHLY;
    delete process.env.DODO_PRODUCT_YEARLY;
    try {
      const app = createApiApp({ isAiConfigured: () => false });
      await withServer(app, async (baseUrl) => {
        const res = await sendJson(`${baseUrl}/api/billing/status`, { method: 'GET' });
        assert.equal(res.status, 200);
        assert.equal(res.json.configured, false);
        assert.equal(res.json.provider, 'dodo');
        assert.equal(res.json.subscription.active, false);
        assert.equal('apiKey' in res.json, false);
      });
    } finally {
      if (prevKey !== undefined) process.env.DODO_PAYMENTS_API_KEY = prevKey;
      if (prevMonthly !== undefined) process.env.DODO_PRODUCT_MONTHLY = prevMonthly;
      if (prevYearly !== undefined) process.env.DODO_PRODUCT_YEARLY = prevYearly;
    }
  });

  it('keeps separate devices on the same shared IP independent (NAT fairness)', async () => {
    const app = createApiApp({ isAiConfigured: () => true });

    await withServer(app, async (baseUrl) => {
      const deviceA = { ...fakeDeviceHeaders('alice-wifi', 'a'), 'X-Forwarded-For': '203.0.113.7' };
      const deviceB = { ...fakeDeviceHeaders('bob-wifi', 'b'), 'X-Forwarded-For': '203.0.113.7' };

      // Alice exhausts all 5 free checks on shared IP
      for (let i = 0; i < 5; i++) {
        const res = await sendJson(`${baseUrl}/api/quota/consume`, {
          headers: deviceA,
          body: { action: 'url_scan' },
        });
        assert.equal(res.status, 200);
      }
      const aliceBlocked = await sendJson(`${baseUrl}/api/quota/consume`, {
        headers: deviceA,
        body: { action: 'url_scan' },
      });
      assert.equal(aliceBlocked.status, 402);

      // Bob on the exact same office/Wi-Fi IP still gets all 5 checks
      const bobStatus = await sendJson(`${baseUrl}/api/quota/status`, {
        method: 'GET',
        headers: deviceB,
      });
      assert.equal(bobStatus.json.used, 0);
      assert.equal(bobStatus.json.remaining, 5);

      const bobScan = await sendJson(`${baseUrl}/api/quota/consume`, {
        headers: deviceB,
        body: { action: 'url_scan' },
      });
      assert.equal(bobScan.status, 200);
      assert.equal(bobScan.json.remaining, 4);
    });
  });

  it('rejects unsupported quota actions and unverified bearer tokens', async () => {
    const app = createApiApp({
      verifyToken: async () => null,
    });

    await withServer(app, async (baseUrl) => {
      const badAction = await sendJson(`${baseUrl}/api/quota/consume`, {
        headers: fakeDeviceHeaders('bad-act', '3'),
        body: { action: 'drop_table' },
      });
      assert.equal(badAction.status, 400);

      const unverified = await sendJson(`${baseUrl}/api/quota/consume`, {
        headers: { Authorization: 'Bearer fake-unverified-token' },
        body: { action: 'url_scan' },
      });
      assert.equal(unverified.status, 401);
    });
  });

  it('allows same-host origins and rejects arbitrary cross-origin CORS requests', () => {
    const sameHostReq = { headers: { host: 'localhost:3000' } };
    assert.equal(isOriginAllowedForCors('http://localhost:3000', sameHostReq), true);
    assert.equal(isOriginAllowedForCors('https://evil.example', sameHostReq), false);
    assert.equal(isOriginAllowedForCors('chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', sameHostReq), false);
  });

  it('signs and verifies short-lived lgext_ extension tokens and rejects tampering or expiry', () => {
    const secret = 'c'.repeat(64);
    const nowMs = 1_700_000_000_000;
    const issued = signExtensionToken(
      { uid: 'ext-user-123', email: 'ext@example.com' },
      { secret, nowMs, ttlMs: 60_000 }
    );
    assert.equal(issued.token.startsWith('lgext_'), true);
    assert.deepEqual(verifyExtensionToken(issued.token, { secret, nowMs: nowMs + 10_000 }), {
      uid: 'ext-user-123',
      email: 'ext@example.com',
    });

    // Expired
    assert.equal(verifyExtensionToken(issued.token, { secret, nowMs: nowMs + 60_001 }), null);
    // Tampered signature
    assert.equal(verifyExtensionToken(`${issued.token}x`, { secret, nowMs }), null);
    // Wrong secret
    assert.equal(verifyExtensionToken(issued.token, { secret: 'd'.repeat(64), nowMs }), null);
    // Wrong prefix
    assert.equal(verifyExtensionToken(issued.token.replace('lgext_', 'bad_'), { secret, nowMs }), null);
  });

  it('issues lgext_ tokens only from Firebase sessions and still enforces Pro on AI routes', async () => {
    const app = createApiApp({
      isAiConfigured: () => true,
      verifyUser: async (token) => {
        if (token === 'firebase-free') return { uid: 'ext-free-uid', email: 'free@example.com' };
        if (token === 'firebase-pro') return { uid: 'ext-pro-uid', email: 'pro@example.com' };
        return null;
      },
      hasActiveSubscription: async (uid) => uid === 'ext-pro-uid',
      aiClient: {
        interactions: {
          create: async () => ({
            output_text: JSON.stringify({
              riskScore: 12,
              verdict: 'likely_safe',
              headline: 'Looks safe',
              summary: 'No phishing signals.',
              tacticsDetected: [],
              redFlags: [],
              safeNextStep: 'Normal caution.',
            }),
          }),
        },
      } as any,
    });

    await withServer(app, async (baseUrl) => {
      // Unauthenticated cannot mint extension token
      const unauth = await sendJson(`${baseUrl}/api/billing/extension-token`, { body: {} });
      assert.equal(unauth.status, 401);

      // Free user mints token, then AI call STILL returns 402 SUBSCRIPTION_REQUIRED
      const freeMint = await sendJson(`${baseUrl}/api/billing/extension-token`, {
        headers: { Authorization: 'Bearer firebase-free' },
        body: {},
      });
      assert.equal(freeMint.status, 200);
      assert.equal(typeof freeMint.json.token, 'string');
      assert.equal(freeMint.json.token.startsWith('lgext_'), true);

      const freeAi = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: { Authorization: `Bearer ${freeMint.json.token}` },
        body: { message: 'Hello, checking my delivery status.' },
      });
      assert.equal(freeAi.status, 402);
      assert.equal(freeAi.json.code, 'SUBSCRIPTION_REQUIRED');

      // Pro user mints token, AI call succeeds
      const proMint = await sendJson(`${baseUrl}/api/billing/extension-token`, {
        headers: { Authorization: 'Bearer firebase-pro' },
        body: {},
      });
      assert.equal(proMint.status, 200);
      const proToken = proMint.json.token as string;

      const proAi = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: { Authorization: `Bearer ${proToken}` },
        body: { message: 'Hello, checking my delivery status.' },
      });
      assert.equal(proAi.status, 200);
      assert.equal(proAi.json.verdict, 'likely_safe');

      // Extension token CANNOT self-renew at /api/billing/extension-token
      const renewAttempt = await sendJson(`${baseUrl}/api/billing/extension-token`, {
        headers: { Authorization: `Bearer ${proToken}` },
        body: {},
      });
      assert.equal(renewAttempt.status, 401);

      // Extension token CANNOT create checkout or portal sessions
      const checkoutAttempt = await sendJson(`${baseUrl}/api/billing/create-checkout-session`, {
        headers: { Authorization: `Bearer ${proToken}` },
        body: { interval: 'monthly' },
      });
      assert.equal(checkoutAttempt.status, 401);
    });
  });

  it('enforces daily, promo-script, and global AI usage limits, skips charging failures, and caps max_output_tokens', async () => {
    let shouldFail = false;
    const seenMaxOutputTokens: Array<number | undefined> = [];
    const app = createApiApp({
      isAiConfigured: () => true,
      verifyUser: async (token) => {
        if (token === 'pro-u1') return { uid: 'limit-u1', email: 'u1@example.com' };
        if (token === 'pro-u2') return { uid: 'limit-u2', email: 'u2@example.com' };
        return null;
      },
      hasActiveSubscription: async () => true,
      aiLimits: {
        perMinute: 20,
        daily: 2,
        monthly: 10,
        videoScriptsMonthly: 1,
        globalDaily: 3,
      },
      aiClient: {
        interactions: {
          create: async (params: any) => {
            seenMaxOutputTokens.push(params?.generation_config?.max_output_tokens);
            if (shouldFail) {
              throw new Error('Upstream transient failure');
            }
            return {
              output_text: JSON.stringify({
                riskScore: 10,
                verdict: 'likely_safe',
                headline: 'Looks safe',
                summary: 'No scam tactics found.',
                tacticsDetected: [],
                redFlags: [],
                safeNextStep: 'Proceed carefully.',
              }),
            };
          },
        },
      } as any,
    });

    await withServer(app, async (baseUrl) => {
      // Failed call must NOT burn user quota
      shouldFail = true;
      const failedRes = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: { Authorization: 'Bearer pro-u1' },
        body: { message: 'Testing failed AI call does not consume quota' },
      });
      assert.equal(failedRes.status, 500);
      assert.equal(seenMaxOutputTokens[0], 550);

      const statusAfterFail = await sendJson(`${baseUrl}/api/billing/status`, {
        method: 'GET',
        headers: { Authorization: 'Bearer pro-u1' },
      });
      assert.equal(statusAfterFail.status, 200);
      assert.equal(statusAfterFail.json.aiQuota.dailyUsed, 0);
      assert.equal(statusAfterFail.json.aiQuota.dailyRemaining, 2);

      // 1st successful call: promo script uses 1/1 video script quota and 1/2 daily quota
      shouldFail = false;
      const script1 = await sendJson(`${baseUrl}/api/ai/video-script`, {
        headers: { Authorization: 'Bearer pro-u1' },
        body: { platform: 'tiktok' },
      });
      assert.equal(script1.status, 200);
      assert.equal(script1.headers.get('x-linkguard-ai-daily-remaining'), '1');
      assert.equal(script1.headers.get('x-linkguard-ai-video-remaining'), '0');
      assert.equal(seenMaxOutputTokens[1], 1100);

      // 2nd promo script hits video_script sub-limit while daily quota still has 1 left
      const script2 = await sendJson(`${baseUrl}/api/ai/video-script`, {
        headers: { Authorization: 'Bearer pro-u1' },
        body: { platform: 'youtube_shorts' },
      });
      assert.equal(script2.status, 429);
      assert.equal(script2.json.code, 'AI_QUOTA_EXCEEDED');
      assert.equal(script2.json.scope, 'video_script');

      // Regular AI scan still succeeds using remaining 1/2 daily quota
      const scan2 = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: { Authorization: 'Bearer pro-u1' },
        body: { message: 'Second valid message scan for daily quota test' },
      });
      assert.equal(scan2.status, 200);
      assert.equal(scan2.headers.get('x-linkguard-ai-daily-remaining'), '0');

      // 3rd call for u1 hits daily cap
      const scan3 = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: { Authorization: 'Bearer pro-u1' },
        body: { message: 'Should be blocked by daily limit' },
      });
      assert.equal(scan3.status, 429);
      assert.equal(scan3.json.code, 'AI_QUOTA_EXCEEDED');
      assert.equal(scan3.json.scope, 'daily');

      // u2 gets 1 call (global total becomes 3/3), then next call hits global safety cap
      const u2Call1 = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: { Authorization: 'Bearer pro-u2' },
        body: { message: 'User two first scan uses last global slot' },
      });
      assert.equal(u2Call1.status, 200);

      const u2Call2 = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers: { Authorization: 'Bearer pro-u2' },
        body: { message: 'Should be blocked by global daily circuit breaker' },
      });
      assert.equal(u2Call2.status, 429);
      assert.equal(u2Call2.json.code, 'AI_GLOBAL_LIMIT_REACHED');
    });
  });

  it('logs Dodo webhook deliveries, isolates per-user logs, supports admin view, and streams SSE updates', async () => {
    const rawSecret = crypto.randomBytes(24).toString('base64');
    const prevWebhookKey = process.env.DODO_PAYMENTS_WEBHOOK_KEY;
    const prevAdmins = process.env.BILLING_ADMIN_EMAILS;
    const prevMonthly = process.env.DODO_PRODUCT_MONTHLY;
    process.env.DODO_PAYMENTS_WEBHOOK_KEY = `whsec_${rawSecret}`;
    process.env.BILLING_ADMIN_EMAILS = 'admin@example.com';
    process.env.DODO_PRODUCT_MONTHLY = 'pdt_monthly_test';

    const signPayload = (id: string, bodyObj: unknown) => {
      const rawBody = JSON.stringify(bodyObj);
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = crypto
        .createHmac('sha256', Buffer.from(rawSecret, 'base64'))
        .update(`${id}.${ts}.${rawBody}`, 'utf8')
        .digest('base64');
      return { rawBody, headers: { 'Content-Type': 'application/json', 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` } };
    };

    const app = createApiApp({
      verifyUser: async (token) => {
        if (token === 'alice-tok') return { uid: 'uid-alice', email: 'alice@example.com' };
        if (token === 'bob-tok') return { uid: 'uid-bob', email: 'bob@example.com' };
        if (token === 'admin-tok') return { uid: 'uid-admin', email: 'admin@example.com' };
        return null;
      },
    });

    try {
      await withServer(app, async (baseUrl) => {
        // 1. Unauthenticated access rejected
        const unauth = await fetch(`${baseUrl}/api/billing/webhooks`);
        assert.equal(unauth.status, 401);

        const unauthStream = await fetch(`${baseUrl}/api/billing/webhooks/stream`);
        assert.equal(unauthStream.status, 401);

        // 2. Open live SSE stream as Alice before webhook lands
        const sseAbort = new AbortController();
        const streamRes = await fetch(`${baseUrl}/api/billing/webhooks/stream`, {
          headers: { Authorization: 'Bearer alice-tok', Accept: 'text/event-stream' },
          signal: sseAbort.signal,
        });
        assert.equal(streamRes.status, 200);
        const reader = streamRes.body!.getReader();
        const decoder = new TextDecoder();

        const readUntil = async (needle: string, timeoutMs = 3000): Promise<string> => {
          let buf = '';
          const deadline = Date.now() + timeoutMs;
          while (Date.now() < deadline) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            if (buf.includes(needle)) return buf;
          }
          return buf;
        };

        const initChunk = await readUntil('event: webhook_init');
        assert.ok(initChunk.includes('event: webhook_init'));

        // 3. Deliver valid webhook for Alice -> SSE pushes live event
        const aliceEvent = signPayload('msg_alice_1', {
          type: 'subscription.active',
          data: {
            subscription_id: 'sub_alice_123456',
            customer_id: 'cus_alice_1',
            product_id: 'pdt_monthly_test',
            status: 'active',
            customer: { email: 'alice@example.com' },
            metadata: { firebase_uid: 'uid-alice' },
            next_billing_date: new Date(Date.now() + 86_400_000 * 30).toISOString(),
          },
        });
        const wh1 = await fetch(`${baseUrl}/api/billing/webhook`, {
          method: 'POST',
          headers: aliceEvent.headers,
          body: aliceEvent.rawBody,
        });
        assert.equal(wh1.status, 200);

        const liveChunk = await readUntil('sub_alice_123456');
        assert.ok(liveChunk.includes('event: webhook_event'));
        assert.ok(liveChunk.includes('al***@example.com'));
        assert.ok(!liveChunk.includes('"alice@example.com"'));

        sseAbort.abort();
        await reader.cancel().catch(() => undefined);

        // 4. Duplicate retry of same webhook-id flagged as duplicate
        const whDup = await fetch(`${baseUrl}/api/billing/webhook`, {
          method: 'POST',
          headers: aliceEvent.headers,
          body: aliceEvent.rawBody,
        });
        assert.equal(whDup.status, 200);
        assert.equal((await whDup.json()).duplicate, true);

        // 5. Invalid signature rejected and logged
        const badSig = await fetch(`${baseUrl}/api/billing/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'webhook-id': 'msg_bad_sig',
            'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
            'webhook-signature': 'v1,aW52YWxpZA==',
          },
          body: JSON.stringify({ type: 'subscription.active', data: {} }),
        });
        assert.equal(badSig.status, 400);

        // 6. Bob sees zero events (cannot inspect Alice's events or raw failures)
        const bobLogs = await sendJson(`${baseUrl}/api/billing/webhooks`, {
          method: 'GET',
          headers: { Authorization: 'Bearer bob-tok' },
        });
        assert.equal(bobLogs.status, 200);
        assert.equal(bobLogs.json.scope, 'account');
        assert.equal(bobLogs.json.events.length, 0);
        assert.equal(bobLogs.json.stats.invalidSignatureCount, 1);

        // 7. Alice sees her 2 events (processed + duplicate), masked email only
        const aliceLogs = await sendJson(`${baseUrl}/api/billing/webhooks`, {
          method: 'GET',
          headers: { Authorization: 'Bearer alice-tok' },
        });
        assert.equal(aliceLogs.status, 200);
        assert.equal(aliceLogs.json.scope, 'account');
        assert.equal(aliceLogs.json.events.length, 2);
        assert.equal(aliceLogs.json.events[0].outcome, 'duplicate');
        assert.equal(aliceLogs.json.events[1].outcome, 'processed');
        assert.equal(aliceLogs.json.events[1].customerEmailMasked, 'al***@example.com');

        // 8. Admin sees all 3 events (including invalid_signature)
        const adminLogs = await sendJson(`${baseUrl}/api/billing/webhooks`, {
          method: 'GET',
          headers: { Authorization: 'Bearer admin-tok' },
        });
        assert.equal(adminLogs.status, 200);
        assert.equal(adminLogs.json.scope, 'all');
        assert.equal(adminLogs.json.events.length, 3);
        assert.equal(adminLogs.json.events[0].outcome, 'invalid_signature');
      });
    } finally {
      if (prevWebhookKey === undefined) delete process.env.DODO_PAYMENTS_WEBHOOK_KEY;
      else process.env.DODO_PAYMENTS_WEBHOOK_KEY = prevWebhookKey;
      if (prevAdmins === undefined) delete process.env.BILLING_ADMIN_EMAILS;
      else process.env.BILLING_ADMIN_EMAILS = prevAdmins;
      if (prevMonthly === undefined) delete process.env.DODO_PRODUCT_MONTHLY;
      else process.env.DODO_PRODUCT_MONTHLY = prevMonthly;
    }
  });
});

