import assert from 'node:assert/strict';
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
  signGuestId,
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

describe('Server Guest Quota, Auth & Secret Safeguards', () => {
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

  it('does not burn a guest check when AI fails, returns empty, or rejects bad input', async () => {
    let mode: 'throw' | 'empty' | 'ok' = 'throw';
    const app = createApiApp({
      isAiConfigured: () => true,
      aiClient: {
        interactions: {
          create: async () => {
            if (mode === 'throw') {
              const err: any = new Error('UNAUTHENTICATED');
              err.status = 401;
              throw err;
            }
            if (mode === 'empty') return { output_text: '' };
            return {
              output_text: JSON.stringify({
                riskScore: 80,
                verdict: 'likely_scam',
                headline: 'Suspicious urgency',
                summary: 'Looks like a phishing text.',
                tacticsDetected: ['Urgency'],
                redFlags: ['verify now'],
                safeNextStep: 'Do not click the link.',
              }),
            };
          },
        },
      } as any,
    });

    await withServer(app, async (baseUrl) => {
      const headers = fakeDeviceHeaders('refund-case', '1');

      // 1. Validation 400 -> no charge
      const bad = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers,
        body: { message: 'hi' },
      });
      assert.equal(bad.status, 400);
      assert.equal(bad.headers.get('x-linkguard-guest-remaining'), '5');

      // 2. Upstream 401 error -> no charge
      const fail = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers,
        body: { message: 'Urgent verify your bank account now' },
      });
      assert.equal(fail.status, 401);
      assert.equal(fail.headers.get('x-linkguard-guest-remaining'), '5');

      // 3. Empty AI response (502) -> no charge
      mode = 'empty';
      const empty = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers,
        body: { message: 'Urgent verify your bank account now' },
      });
      assert.equal(empty.status, 502);
      assert.equal(empty.headers.get('x-linkguard-guest-remaining'), '5');

      // Confirm status is still 0 used / 5 remaining
      const statusBefore = await sendJson(`${baseUrl}/api/quota/status`, {
        method: 'GET',
        headers,
      });
      assert.equal(statusBefore.json.used, 0);
      assert.equal(statusBefore.json.remaining, 5);

      // 4. Successful AI response -> deducts exactly 1
      mode = 'ok';
      const ok = await sendJson(`${baseUrl}/api/ai/scan-message`, {
        headers,
        body: { message: 'Urgent verify your bank account now' },
      });
      assert.equal(ok.status, 200);
      assert.equal(ok.headers.get('x-linkguard-guest-remaining'), '4');

      const statusAfter = await sendJson(`${baseUrl}/api/quota/status`, {
        method: 'GET',
        headers,
      });
      assert.equal(statusAfter.json.used, 1);
      assert.equal(statusAfter.json.remaining, 4);
    });
  });

  it('commits SSE advisor quota only after the first text delta arrives', async () => {
    let failStream = true;
    const app = createApiApp({
      isAiConfigured: () => true,
      aiClient: {
        interactions: {
          create: async () => {
            if (failStream) {
              throw new Error('Upstream stream error');
            }
            return (async function* () {
              yield { event_type: 'step.delta', delta: { type: 'text', text: 'Stay cautious.' } };
            })();
          },
        },
      } as any,
    });

    await withServer(app, async (baseUrl) => {
      const headers = fakeDeviceHeaders('sse-case', '2');

      const errRes = await sendJson(`${baseUrl}/api/ai/ask`, {
        headers,
        body: { question: 'Is this link safe?' },
      });
      assert.equal(errRes.status, 200);
      assert.match(errRes.text, /"type":"error"/);
      assert.doesNotMatch(errRes.text, /"type":"quota"/);

      const status1 = await sendJson(`${baseUrl}/api/quota/status`, { method: 'GET', headers });
      assert.equal(status1.json.used, 0);

      failStream = false;
      const okRes = await sendJson(`${baseUrl}/api/ai/ask`, {
        headers,
        body: { question: 'Is this link safe?' },
      });
      assert.match(okRes.text, /"type":"quota","remaining":4/);
      assert.match(okRes.text, /"type":"delta","text":"Stay cautious\."/);

      const status2 = await sendJson(`${baseUrl}/api/quota/status`, { method: 'GET', headers });
      assert.equal(status2.json.used, 1);
      assert.equal(status2.json.remaining, 4);
    });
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
});
