import {
  CACHE_TTL_MS,
  CachedDomainEntry,
  DEFAULT_SETTINGS,
  LinkGuardSettings,
  RdapInfo,
  RiskAssessment,
  VirusTotalResult,
} from '../types/linkguard';
import { normalizeDomainEntry } from './riskEngine';

const SETTINGS_KEY = 'lg_settings';
const CACHE_KEY = 'lg_domain_cache_v1';
const VT_CACHE_KEY = 'lg_vt_cache_v1';

const hasChromeStorage = (): boolean =>
  typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);

async function storageGet<T>(key: string, fallback: T): Promise<T> {
  if (hasChromeStorage()) {
    const result = await chrome.storage.local.get(key);
    return (result[key] as T) ?? fallback;
  }
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function storageSet(key: string, value: unknown): Promise<void> {
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [key]: value });
    return;
  }
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export async function getSettings(): Promise<LinkGuardSettings> {
  const stored = await storageGet<Partial<LinkGuardSettings>>(SETTINGS_KEY, {});
  return { ...DEFAULT_SETTINGS, ...stored };
}

export async function saveSettings(partial: Partial<LinkGuardSettings>): Promise<LinkGuardSettings> {
  const current = await getSettings();
  const next: LinkGuardSettings = {
    ...current,
    ...partial,
    allowList: (partial.allowList ?? current.allowList)
      .map(normalizeDomainEntry)
      .filter(Boolean),
    blockList: (partial.blockList ?? current.blockList)
      .map(normalizeDomainEntry)
      .filter(Boolean),
  };
  await storageSet(SETTINGS_KEY, next);
  return next;
}

export async function getCachedAssessment(rootDomain: string): Promise<RiskAssessment | null> {
  const cache = await storageGet<Record<string, CachedDomainEntry>>(CACHE_KEY, {});
  const entry = cache[rootDomain.toLowerCase()];
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    delete cache[rootDomain.toLowerCase()];
    await storageSet(CACHE_KEY, cache);
    return null;
  }
  return entry.assessment;
}

export async function setCachedAssessment(
  rootDomain: string,
  assessment: RiskAssessment
): Promise<void> {
  const cache = await storageGet<Record<string, CachedDomainEntry>>(CACHE_KEY, {});
  const now = Date.now();
  // Prune expired entries keeping cache compact
  for (const k of Object.keys(cache)) {
    if (cache[k].expiresAt < now) delete cache[k];
  }
  cache[rootDomain.toLowerCase()] = {
    key: rootDomain.toLowerCase(),
    assessment,
    expiresAt: now + CACHE_TTL_MS,
  };
  await storageSet(CACHE_KEY, cache);
}

export async function clearAssessmentCache(): Promise<void> {
  await storageSet(CACHE_KEY, {});
}

export async function fetchRdapDomainAge(rootDomain: string): Promise<RdapInfo> {
  const cleanDomain = rootDomain.toLowerCase().trim();
  const now = Date.now();
  if (!cleanDomain || /^(\d{1,3}\.){3}\d{1,3}$/.test(cleanDomain) || cleanDomain === 'localhost') {
    return { domain: cleanDomain, checkedAt: now, status: 'unavailable' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(cleanDomain)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/rdap+json, application/json' },
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { domain: cleanDomain, checkedAt: now, status: 'unavailable' };
    }
    const data = await res.json();
    const events: Array<{ eventAction?: string; eventDate?: string }> = Array.isArray(data?.events)
      ? data.events
      : [];
    const regEvent = events.find((e) => e.eventAction === 'registration');
    const registeredAt = regEvent?.eventDate;
    let ageDays: number | undefined;
    if (registeredAt) {
      const regTime = Date.parse(registeredAt);
      if (!Number.isNaN(regTime)) {
        ageDays = Math.max(0, Math.floor((now - regTime) / (1000 * 60 * 60 * 24)));
      }
    }

    let registrar: string | undefined;
    const entities: Array<{ roles?: string[]; vcardArray?: any[] }> = Array.isArray(data?.entities)
      ? data.entities
      : [];
    const regEntity = entities.find((e) => Array.isArray(e.roles) && e.roles.includes('registrar'));
    if (regEntity?.vcardArray && Array.isArray(regEntity.vcardArray[1])) {
      const fnEntry = regEntity.vcardArray[1].find((item: any) => item?.[0] === 'fn');
      if (typeof fnEntry?.[3] === 'string') {
        registrar = fnEntry[3];
      }
    }

    return {
      domain: cleanDomain,
      registeredAt,
      ageDays,
      registrar,
      checkedAt: now,
      status: 'ok',
    };
  } catch {
    clearTimeout(timer);
    return { domain: cleanDomain, checkedAt: now, status: 'unavailable' };
  }
}

export async function scanWithVirusTotal(
  targetUrl: string,
  apiKey: string
): Promise<VirusTotalResult> {
  const trimmedKey = apiKey.trim();
  const now = Date.now();
  if (!trimmedKey) {
    return {
      domainOrUrl: targetUrl,
      malicious: 0,
      suspicious: 0,
      harmless: 0,
      undetected: 0,
      checkedAt: now,
      error: 'Add a VirusTotal API key in Settings to run a Deep Scan.',
    };
  }

  let domainKey = targetUrl;
  try {
    domainKey = new URL(targetUrl).hostname.toLowerCase();
  } catch {
    // keep raw key
  }

  const vtCache = await storageGet<Record<string, { result: VirusTotalResult; expiresAt: number }>>(
    VT_CACHE_KEY,
    {}
  );
  const cached = vtCache[domainKey];
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }

  try {
    const res = await fetch(
      `https://www.virustotal.com/api/v3/domains/${encodeURIComponent(domainKey)}`,
      {
        headers: {
          'x-apikey': trimmedKey,
          Accept: 'application/json',
        },
      }
    );

    if (res.status === 401 || res.status === 403) {
      return {
        domainOrUrl: domainKey,
        malicious: 0,
        suspicious: 0,
        harmless: 0,
        undetected: 0,
        checkedAt: now,
        error: 'Invalid VirusTotal API key or quota exceeded.',
      };
    }

    if (!res.ok) {
      return {
        domainOrUrl: domainKey,
        malicious: 0,
        suspicious: 0,
        harmless: 0,
        undetected: 0,
        checkedAt: now,
        error: `VirusTotal returned status ${res.status}.`,
      };
    }

    const data = await res.json();
    const stats = data?.data?.attributes?.last_analysis_stats ?? {};
    const result: VirusTotalResult = {
      domainOrUrl: domainKey,
      malicious: Number(stats.malicious ?? 0),
      suspicious: Number(stats.suspicious ?? 0),
      harmless: Number(stats.harmless ?? 0),
      undetected: Number(stats.undetected ?? 0),
      checkedAt: now,
      permalink: `https://www.virustotal.com/gui/domain/${encodeURIComponent(domainKey)}`,
    };

    vtCache[domainKey] = {
      result,
      expiresAt: now + CACHE_TTL_MS,
    };
    await storageSet(VT_CACHE_KEY, vtCache);
    return result;
  } catch {
    return {
      domainOrUrl: domainKey,
      malicious: 0,
      suspicious: 0,
      harmless: 0,
      undetected: 0,
      checkedAt: now,
      error: 'Network error reaching VirusTotal (check CORS or connection).',
    };
  }
}
