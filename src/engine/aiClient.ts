import { auth } from '../firebase/config';
import {
  AiKeyStatusResult,
  AiMessageScanResult,
  AiPromoScriptRequest,
  AiPromoScriptResult,
  AiSiteBrief,
} from '../types/ai';
import { RiskAssessment } from '../types/linkguard';
import { buildDeviceHeaders, emitQuotaUpdated } from './deviceId';
import { emitSubscriptionRequired } from './billingClient';
import { AI_QUOTA_UPDATED_EVENT, AiQuotaUpdatedDetail } from '../types/billing';
import { getStoredExtensionToken } from './extensionAuth';

export const API_BASE_STORAGE_KEY = 'lg_api_base_url';
export const API_BASE_CHANGED_EVENT = 'lg-api-base-changed';

let cachedServerApiBase = '';

export function isExtensionOrigin(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'chrome-extension:';
}

export function validateApiBaseUrl(raw: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, normalized: '' };
  try {
    const parsed = new URL(trimmed);
    const isLocalhost =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalhost)) {
      return {
        valid: false,
        normalized: '',
        error: 'Use an https:// URL (or http://localhost for local dev).',
      };
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      return {
        valid: false,
        normalized: '',
        error: 'Enter only the server origin (no query params or credentials).',
      };
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return { valid: true, normalized: `${parsed.origin}${cleanPath}` };
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'Enter a valid URL like https://your-server.com or http://localhost:3000.',
    };
  }
}

export function getStoredApiBaseSync(): string {
  return cachedServerApiBase;
}

export async function loadStoredApiBaseUrl(): Promise<string> {
  let raw = '';
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const data = await chrome.storage.local.get(API_BASE_STORAGE_KEY);
      raw = typeof data?.[API_BASE_STORAGE_KEY] === 'string' ? data[API_BASE_STORAGE_KEY] : '';
    } else if (typeof window !== 'undefined') {
      raw = window.localStorage.getItem(API_BASE_STORAGE_KEY) ?? '';
    }
  } catch {
    raw = '';
  }
  const check = validateApiBaseUrl(raw);
  cachedServerApiBase = check.valid ? check.normalized : '';
  return cachedServerApiBase;
}

export async function saveStoredApiBaseUrl(raw: string): Promise<{ ok: boolean; normalized: string; error?: string }> {
  const check = validateApiBaseUrl(raw);
  if (!check.valid) {
    return { ok: false, normalized: '', error: check.error };
  }
  cachedServerApiBase = check.normalized;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      if (check.normalized) {
        await chrome.storage.local.set({ [API_BASE_STORAGE_KEY]: check.normalized });
      } else {
        await chrome.storage.local.remove(API_BASE_STORAGE_KEY);
      }
    } else if (typeof window !== 'undefined') {
      if (check.normalized) {
        window.localStorage.setItem(API_BASE_STORAGE_KEY, check.normalized);
      } else {
        window.localStorage.removeItem(API_BASE_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage quota errors; in-memory override remains active
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(API_BASE_CHANGED_EVENT, { detail: check.normalized }));
  }
  return { ok: true, normalized: check.normalized };
}

export function getOptionalApiBase(): string | null {
  if (cachedServerApiBase) return cachedServerApiBase;

  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL).replace(/\/+$/, '')
      : '';
  if (configured) return configured;

  if (typeof window !== 'undefined') {
    if (window.location.protocol === 'chrome-extension:') {
      return null;
    }
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
      return '';
    }
  }
  return '';
}

export function getApiCredentialsMode(base: string): RequestCredentials {
  if (!base) return 'same-origin';
  if (typeof window === 'undefined') return 'same-origin';
  try {
    return new URL(base).origin === window.location.origin ? 'same-origin' : 'include';
  } catch {
    return 'same-origin';
  }
}

function getApiBase(): string {
  const base = getOptionalApiBase();
  if (base === null) {
    throw new Error(
      'AI analysis requires the LinkGuard web server. Open the LinkGuard web app or configure VITE_API_BASE_URL.'
    );
  }
  return base;
}

async function buildAiHeaders(): Promise<Record<string, string>> {
  const deviceHeaders = await buildDeviceHeaders();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...deviceHeaders,
  };
  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    } else if (isExtensionOrigin()) {
      const extToken = await getStoredExtensionToken();
      if (extToken) {
        headers.Authorization = `Bearer ${extToken}`;
      }
    }
  } catch {
    if (isExtensionOrigin()) {
      const extToken = await getStoredExtensionToken();
      if (extToken) {
        headers.Authorization = `Bearer ${extToken}`;
      }
    }
  }
  return headers;
}

function emitAiQuotaUpdated(detail: AiQuotaUpdatedDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<AiQuotaUpdatedDetail>(AI_QUOTA_UPDATED_EVENT, { detail }));
}

function syncQuotaHeader(res: Response): void {
  const raw = res.headers.get('X-LinkGuard-Guest-Remaining');
  if (raw !== null && raw !== '') {
    const remaining = parseInt(raw, 10);
    if (Number.isFinite(remaining) && remaining >= 0) {
      emitQuotaUpdated({ remaining, exceeded: false });
    }
  }
  const dailyRaw = res.headers.get('X-LinkGuard-AI-Daily-Remaining');
  const monthlyRaw = res.headers.get('X-LinkGuard-AI-Monthly-Remaining');
  const videoRaw = res.headers.get('X-LinkGuard-AI-Video-Remaining');
  const dailyRemaining = dailyRaw !== null && dailyRaw !== '' ? parseInt(dailyRaw, 10) : NaN;
  const monthlyRemaining = monthlyRaw !== null && monthlyRaw !== '' ? parseInt(monthlyRaw, 10) : NaN;
  const videoScriptsRemaining = videoRaw !== null && videoRaw !== '' ? parseInt(videoRaw, 10) : NaN;
  if (
    Number.isFinite(dailyRemaining) ||
    Number.isFinite(monthlyRemaining) ||
    Number.isFinite(videoScriptsRemaining)
  ) {
    emitAiQuotaUpdated({
      dailyRemaining: Number.isFinite(dailyRemaining) ? Math.max(0, dailyRemaining) : undefined,
      monthlyRemaining: Number.isFinite(monthlyRemaining) ? Math.max(0, monthlyRemaining) : undefined,
      videoScriptsRemaining: Number.isFinite(videoScriptsRemaining)
        ? Math.max(0, videoScriptsRemaining)
        : undefined,
    });
  }
}

function handleQuotaError(res: Response, data: any): void {
  if (data?.aiQuota && typeof data.aiQuota === 'object') {
    emitAiQuotaUpdated({ aiQuota: data.aiQuota });
  }
  if (data?.code === 'SUBSCRIPTION_REQUIRED') {
    emitSubscriptionRequired({
      code: 'SUBSCRIPTION_REQUIRED',
      message:
        data?.error ||
        'An active LinkGuard Pro subscription is required to use AI features.',
    });
    return;
  }
  if (res.status === 401 && data?.code === 'AUTH_REQUIRED') {
    emitSubscriptionRequired({
      code: 'AUTH_REQUIRED',
      message:
        data?.error ||
        'Sign in with Google and subscribe to LinkGuard Pro to use AI features.',
    });
    return;
  }
  if (res.status === 402 || data?.code === 'GUEST_QUOTA_EXCEEDED') {
    emitQuotaUpdated({
      remaining: 0,
      used: typeof data?.used === 'number' ? data.used : undefined,
      limit: typeof data?.limit === 'number' ? data.limit : undefined,
      exceeded: true,
    });
  }
}

export function buildScanContextText(assessment: RiskAssessment): string {
  const signalLines = assessment.signals
    .slice(0, 6)
    .map((s) => `- [L${s.layer}] ${s.title} (+${s.scoreImpact}): ${s.detail}`)
    .join('\n');
  return [
    `URL: ${assessment.url}`,
    `Root domain: ${assessment.rootDomain}`,
    `Decoded hostname: ${assessment.domainInfo.decodedHostname}`,
    `Risk score: ${assessment.score}/100 (${assessment.label})`,
    assessment.rdap?.ageDays !== undefined ? `Domain age: ${assessment.rdap.ageDays} days` : 'Domain age: unknown',
    signalLines ? `Signals:\n${signalLines}` : 'Signals: none detected',
  ].join('\n');
}

export async function requestAiSiteBrief(assessment: RiskAssessment): Promise<AiSiteBrief> {
  const base = getApiBase();
  const headers = await buildAiHeaders();
  const res = await fetch(`${base}/api/ai/explain-site`, {
    method: 'POST',
    headers,
    credentials: getApiCredentialsMode(base),
    body: JSON.stringify({
      url: assessment.url,
      rootDomain: assessment.rootDomain,
      decodedHostname: assessment.domainInfo.decodedHostname,
      score: assessment.score,
      rdapAgeDays: assessment.rdap?.ageDays,
      signals: assessment.signals.map((s) => ({
        layer: s.layer,
        title: s.title,
        detail: s.detail,
      })),
    }),
  });

  syncQuotaHeader(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    handleQuotaError(res, data);
    throw new Error(data?.error || `AI analysis failed (${res.status}).`);
  }
  return data as AiSiteBrief;
}

export async function requestAiMessageScan(message: string): Promise<AiMessageScanResult> {
  const base = getApiBase();
  const headers = await buildAiHeaders();
  const res = await fetch(`${base}/api/ai/scan-message`, {
    method: 'POST',
    headers,
    credentials: getApiCredentialsMode(base),
    body: JSON.stringify({ message }),
  });

  syncQuotaHeader(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    handleQuotaError(res, data);
    throw new Error(data?.error || `Message scan failed (${res.status}).`);
  }
  return data as AiMessageScanResult;
}

export async function requestAiPromoScript(
  params: AiPromoScriptRequest
): Promise<AiPromoScriptResult> {
  const base = getApiBase();
  const headers = await buildAiHeaders();
  const res = await fetch(`${base}/api/ai/video-script`, {
    method: 'POST',
    headers,
    credentials: getApiCredentialsMode(base),
    body: JSON.stringify(params),
  });

  syncQuotaHeader(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    handleQuotaError(res, data);
    throw new Error(data?.error || `Script generator failed (${res.status}).`);
  }
  return data as AiPromoScriptResult;
}

export async function validateGeminiApiKey(): Promise<AiKeyStatusResult> {
  const base = getApiBase();
  const res = await fetch(`${base}/api/ai/validate-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: getApiCredentialsMode(base),
  });

  const data = await res.json().catch(() => null);
  if (data && typeof data.status === 'string' && typeof data.message === 'string') {
    return data as AiKeyStatusResult;
  }
  throw new Error(`Could not verify Gemini API key (${res.status}).`);
}

export async function streamAiAdvisorAnswer(
  question: string,
  assessment: RiskAssessment | null,
  onDelta: (chunk: string) => void
): Promise<void> {
  const base = getApiBase();
  const headers = await buildAiHeaders();
  const res = await fetch(`${base}/api/ai/ask`, {
    method: 'POST',
    headers,
    credentials: getApiCredentialsMode(base),
    body: JSON.stringify({
      question,
      context: assessment ? buildScanContextText(assessment) : '',
    }),
  });

  syncQuotaHeader(res);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    handleQuotaError(res, data);
    throw new Error(data?.error || `Advisor request failed (${res.status}).`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Streaming is not available in this browser.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n\n');
    buffer = lines.pop() ?? '';

    for (const block of lines) {
      const dataLine = block
        .split('\n')
        .find((line) => line.startsWith('data: '));
      if (!dataLine) continue;
      const jsonStr = dataLine.slice(6).trim();
      if (!jsonStr) continue;
      const event = JSON.parse(jsonStr);
      if (event.type === 'quota' && typeof event.remaining === 'number') {
        emitQuotaUpdated({ remaining: Math.max(0, event.remaining), exceeded: false });
      } else if (event.type === 'ai_quota' && event.aiQuota) {
        emitAiQuotaUpdated({ aiQuota: event.aiQuota });
      } else if (event.type === 'delta' && typeof event.text === 'string') {
        onDelta(event.text);
      } else if (event.type === 'error') {
        throw new Error(event.message || 'Streaming error.');
      }
    }
  }
}
