import { auth } from '../firebase/config';
import {
  AiMessageScanResult,
  AiPromoScriptRequest,
  AiPromoScriptResult,
  AiSiteBrief,
} from '../types/ai';
import { RiskAssessment } from '../types/linkguard';
import { buildDeviceHeaders, emitQuotaUpdated } from './deviceId';

export function getOptionalApiBase(): string | null {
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
    }
  } catch {
    // proceed as guest if token retrieval fails
  }
  return headers;
}

function syncQuotaHeader(res: Response): void {
  const raw = res.headers.get('X-LinkGuard-Guest-Remaining');
  if (raw === null || raw === '') return;
  const remaining = parseInt(raw, 10);
  if (Number.isFinite(remaining) && remaining >= 0) {
    emitQuotaUpdated({ remaining, exceeded: false });
  }
}

function handleQuotaError(res: Response, data: any): void {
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
      } else if (event.type === 'delta' && typeof event.text === 'string') {
        onDelta(event.text);
      } else if (event.type === 'error') {
        throw new Error(event.message || 'Streaming error.');
      }
    }
  }
}
