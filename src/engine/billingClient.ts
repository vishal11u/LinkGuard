import { auth } from '../firebase/config';
import {
  BillingInterval,
  BillingStatusResponse,
  SUBSCRIPTION_REQUIRED_EVENT,
  SubscriptionRequiredDetail,
  SubscriptionSnapshot,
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
