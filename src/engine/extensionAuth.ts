// Shared LinkGuard web-app URL & safe extension account sync helpers.
// Syncs profile display metadata and an optional short-lived lgext_ extension session token
// (never stores Firebase refresh tokens, API keys, or billing secrets).

import { LinkGuardSettings } from '../types/linkguard';

export const WEB_APP_SYNC_CHANNEL = '__LINKGUARD_WEBAPP__';
export const EXTENSION_ACCOUNT_STORAGE_KEY = 'lg_extension_account';
export const EXTENSION_TOKEN_STORAGE_KEY = 'lg_extension_auth_token';
const EXTENSION_TOKEN_SHAPE_RE = /^lgext_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function isValidExtensionToken(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 20 &&
    value.length <= 1024 &&
    EXTENSION_TOKEN_SHAPE_RE.test(value)
  );
}

const DEFAULT_PRODUCTION_WEB_APP_URL = 'https://link-guard-ten.vercel.app';

export function getWebAppBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_WEB_APP_URL
      ? String(import.meta.env.VITE_WEB_APP_URL).trim()
      : '';
  const base = configured || DEFAULT_PRODUCTION_WEB_APP_URL;
  return base.replace(/\/+$/, '');
}

const STATIC_TRUSTED_ORIGINS = [
  'https://link-guard-ten.vercel.app',
  'https://ais-dev-adqalz7av3hxsp4eaodnqj-962799791508.asia-southeast1.run.app',
  'https://ais-pre-adqalz7av3hxsp4eaodnqj-962799791508.asia-southeast1.run.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

export function isTrustedWebAppOrigin(originOrUrl?: string | null): boolean {
  if (!originOrUrl) return false;
  try {
    const parsedOrigin = new URL(originOrUrl).origin;
    const allowed = new Set(STATIC_TRUSTED_ORIGINS);
    try {
      allowed.add(new URL(getWebAppBaseUrl()).origin);
    } catch {
      // ignore invalid env URL
    }
    return allowed.has(parsedOrigin);
  } catch {
    return false;
  }
}

export interface ExtensionAccountProfile {
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  totalScans?: number;
  rulesCount?: number;
  hasProAccess?: boolean;
  syncedAt: number;
}

export type SyncableExtensionSettings = Partial<
  Pick<
    LinkGuardSettings,
    | 'enabled'
    | 'sensitivity'
    | 'rdapLookupEnabled'
    | 'neutralizeClickjack'
    | 'notificationsEnabled'
    | 'autoBlockHighRisk'
    | 'allowList'
    | 'blockList'
    | 'theme'
  >
>;

export async function getStoredExtensionAccount(): Promise<ExtensionAccountProfile | null> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const data = await chrome.storage.local.get(EXTENSION_ACCOUNT_STORAGE_KEY);
      const val = data?.[EXTENSION_ACCOUNT_STORAGE_KEY];
      return val && typeof val === 'object' ? (val as ExtensionAccountProfile) : null;
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(EXTENSION_ACCOUNT_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as ExtensionAccountProfile) : null;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export async function saveExtensionAccount(
  account: ExtensionAccountProfile | null
): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      if (account) {
        await chrome.storage.local.set({ [EXTENSION_ACCOUNT_STORAGE_KEY]: account });
      } else {
        await chrome.storage.local.remove(EXTENSION_ACCOUNT_STORAGE_KEY);
      }
      return;
    }
    if (typeof localStorage !== 'undefined') {
      if (account) {
        localStorage.setItem(EXTENSION_ACCOUNT_STORAGE_KEY, JSON.stringify(account));
      } else {
        localStorage.removeItem(EXTENSION_ACCOUNT_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export async function getStoredExtensionToken(): Promise<string | null> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const data = await chrome.storage.local.get(EXTENSION_TOKEN_STORAGE_KEY);
      const val = data?.[EXTENSION_TOKEN_STORAGE_KEY];
      return isValidExtensionToken(val) ? val : null;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export async function saveExtensionToken(token: string | null): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      if (token && isValidExtensionToken(token)) {
        await chrome.storage.local.set({ [EXTENSION_TOKEN_STORAGE_KEY]: token });
      } else {
        await chrome.storage.local.remove(EXTENSION_TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function openWebAppPage(path = '/'): void {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const targetUrl = `${getWebAppBaseUrl()}${cleanPath}`;
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    chrome.tabs.create({ url: targetUrl }).catch(() => {});
    return;
  }
  if (typeof window !== 'undefined') {
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }
}

export function broadcastAccountToExtension(
  account: ExtensionAccountProfile | null,
  settings?: SyncableExtensionSettings,
  extensionToken?: string | null
): void {
  if (typeof window === 'undefined') return;
  if (!isTrustedWebAppOrigin(window.location.origin)) return;
  window.postMessage(
    {
      source: WEB_APP_SYNC_CHANNEL,
      type: 'LG_SYNC_ACCOUNT',
      account,
      settings,
      ...(extensionToken !== undefined ? { extensionToken } : {}),
    },
    window.location.origin
  );
}
