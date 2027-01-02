import { auth } from '../firebase/config';
import {
  BillingInterval,
  BillingStatusResponse,
  SUBSCRIPTION_REQUIRED_EVENT,
  SubscriptionRequiredDetail,
  SubscriptionSnapshot,
  WebhookLogEntry,
  WebhookLogResponse,
  WebhookLogStats,
} from '../types/billing';
import { getApiCredentialsMode, getOptionalApiBase, isExtensionOrigin } from './aiClient';
import { getStoredExtensionToken } from './extensionAuth';

export const EMPTY_SUBSCRIPTION: SubscriptionSnapshot = {
  status: 'none',
  active: false,
  interval: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  hasCustomerPortal: false,
};

export function emitSubscriptionRequired(detail: SubscriptionRequiredDetail): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<SubscriptionRequiredDetail>(SUBSCRIPTION_REQUIRED_EVENT, { detail })
    );
  } catch {
    // ignore environments without CustomEvent
  }
}

const TRUSTED_DODO_HOSTS = new Set([
  'checkout.dodopayments.com',
  'test.checkout.dodopayments.com',
  'customer.dodopayments.com',
  'test.customer.dodopayments.com',
]);

export function isTrustedDodoRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return TRUSTED_DODO_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function buildBillingHeaders(requireAuth = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const current = auth.currentUser;
  if (current) {
    try {
      const token = await current.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      if (requireAuth) {
        throw new Error('Could not verify your session. Please sign in again.');
      }
    }
  } else if (requireAuth) {
    throw new Error('Sign in with Google first to manage your LinkGuard Pro subscription.');
  } else if (isExtensionOrigin()) {
    const extToken = await getStoredExtensionToken();
    if (extToken) {
      headers.Authorization = `Bearer ${extToken}`;
    }
  }
  return headers;
}

export async function requestExtensionToken(): Promise<{ token: string; expiresAt: number } | null> {
  const base = getOptionalApiBase();
  if (base === null) return null;
  const current = auth.currentUser;
  if (!current) return null;

  try {
    const headers = await buildBillingHeaders(true);
    const res = await fetch(`${base}/api/billing/extension-token`, {
      method: 'POST',
      headers,
      credentials: getApiCredentialsMode(base),
      body: JSON.stringify({}),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (
      data &&
      typeof data.token === 'string' &&
      data.token.startsWith('lgext_') &&
      typeof data.expiresAt === 'number'
    ) {
      return { token: data.token, expiresAt: data.expiresAt };
    }
  } catch {
    // non-fatal; web app continues working normally
  }
  return null;
}

export async function fetchBillingStatus(): Promise<BillingStatusResponse | null> {
  const base = getOptionalApiBase();
  if (base === null) return null;

  const headers = await buildBillingHeaders(false);
  const res = await fetch(`${base}/api/billing/status`, {
    method: 'GET',
    headers,
    credentials: getApiCredentialsMode(base),
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data || typeof data.configured !== 'boolean') return null;
  return data as BillingStatusResponse;
}

export async function createCheckoutSession(interval: BillingInterval): Promise<string> {
  const base = getOptionalApiBase();
  if (base === null) {
    throw new Error('Connect the LinkGuard server or open the web app to subscribe.');
  }
  const headers = await buildBillingHeaders(true);
  const res = await fetch(`${base}/api/billing/create-checkout-session`, {
    method: 'POST',
    headers,
    credentials: getApiCredentialsMode(base),
    body: JSON.stringify({ interval }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Could not start checkout (${res.status}).`);
  }
  const url = typeof data?.url === 'string' ? data.url : '';
  if (!isTrustedDodoRedirectUrl(url)) {
    throw new Error('Received an invalid Dodo checkout URL from the server.');
  }
  return url;
}

export async function createPortalSession(): Promise<string> {
  const base = getOptionalApiBase();
  if (base === null) {
    throw new Error('Connect the LinkGuard server or open the web app to manage billing.');
  }
  const headers = await buildBillingHeaders(true);
  const res = await fetch(`${base}/api/billing/create-portal-session`, {
    method: 'POST',
    headers,
    credentials: getApiCredentialsMode(base),
    body: JSON.stringify({}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Could not open billing portal (${res.status}).`);
  }
  const url = typeof data?.url === 'string' ? data.url : '';
  if (!isTrustedDodoRedirectUrl(url)) {
    throw new Error('Received an invalid Dodo portal URL from the server.');
  }
  return url;
}

export async function verifyCheckoutReturn(subscriptionId: string): Promise<SubscriptionSnapshot> {
  const base = getOptionalApiBase();
  if (base === null) {
    throw new Error('LinkGuard server is required to verify your subscription.');
  }
  const headers = await buildBillingHeaders(true);
  const res = await fetch(`${base}/api/billing/verify-session`, {
    method: 'POST',
    headers,
    credentials: getApiCredentialsMode(base),
    body: JSON.stringify({ subscriptionId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Could not verify subscription (${res.status}).`);
  }
  return (data?.subscription as SubscriptionSnapshot) ?? EMPTY_SUBSCRIPTION;
}

export async function fetchWebhookLogs(params?: {
  outcome?: string;
  search?: string;
  limit?: number;
}): Promise<WebhookLogResponse> {
  const base = getOptionalApiBase();
  if (base === null) {
    throw new Error('Connect the LinkGuard server to inspect Dodo webhook logs.');
  }
  const headers = await buildBillingHeaders(true);
  const query = new URLSearchParams();
  if (params?.outcome && params.outcome !== 'all') query.set('outcome', params.outcome);
  if (params?.search?.trim()) query.set('search', params.search.trim());
  if (params?.limit) query.set('limit', String(params.limit));
  const qs = query.toString();

  const res = await fetch(`${base}/api/billing/webhooks${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    headers,
    credentials: getApiCredentialsMode(base),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Could not load webhook logs (${res.status}).`);
  }
  return data as WebhookLogResponse;
}

export type WebhookStreamHandlers = {
  onInit: (snapshot: WebhookLogResponse) => void;
  onEvent: (event: WebhookLogEntry, stats: WebhookLogStats) => void;
  onStats?: (stats: WebhookLogStats) => void;
  onOpen?: () => void;
  signal: AbortSignal;
};

/**
 * Streams real-time Dodo webhook events over SSE using fetch + ReadableStream
 * so the Firebase ID token stays in the Authorization header (never in URL query strings).
 */
export async function streamWebhookLogs(handlers: WebhookStreamHandlers): Promise<void> {
  const base = getOptionalApiBase();
  if (base === null) {
    throw new Error('Connect the LinkGuard server to stream webhook events.');
  }
  const headers = await buildBillingHeaders(true);
  headers.Accept = 'text/event-stream';

  const res = await fetch(`${base}/api/billing/webhooks/stream`, {
    method: 'GET',
    headers,
    credentials: getApiCredentialsMode(base),
    cache: 'no-store',
    signal: handlers.signal,
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error || `Webhook stream failed (${res.status}).`);
  }
  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Streaming is not supported in this browser.');
  }

  handlers.onOpen?.();

  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchFrame = (rawFrame: string) => {
    const lines = rawFrame.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    let payload: any;
    try {
      payload = JSON.parse(dataLines.join('\n'));
    } catch {
      return;
    }
    if (eventName === 'webhook_init' && payload && Array.isArray(payload.events)) {
      handlers.onInit(payload as WebhookLogResponse);
    } else if (eventName === 'webhook_event' && payload?.event && payload?.stats) {
      handlers.onEvent(payload.event as WebhookLogEntry, payload.stats as WebhookLogStats);
    } else if (eventName === 'webhook_stats' && payload?.stats) {
      handlers.onStats?.(payload.stats as WebhookLogStats);
    }
  };

  try {
    while (!handlers.signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const frame = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        dispatchFrame(frame);
        sepIndex = buffer.indexOf('\n\n');
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore cancel errors on abort
    }
  }
}

