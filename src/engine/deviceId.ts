export type QuotaActionKind = 'url_scan' | 'deep_scan' | 'ai_brief' | 'ai_message' | 'ai_ask' | 'ai_video_script';

export interface DeviceIdentity {
  deviceId: string;
  fingerprint: string;
}

export interface QuotaUpdatedDetail {
  used?: number;
  remaining: number;
  limit?: number;
  exceeded?: boolean;
}

export const QUOTA_UPDATED_EVENT = 'lg:quota-updated';

const DEVICE_ID_STORAGE_KEY = 'lg_device_id_v1';
const IDB_NAME = 'linkguard_meta';
const IDB_STORE = 'identity';
const IDB_KEY = 'device_id';
const VALID_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;

let cachedIdentityPromise: Promise<DeviceIdentity> | null = null;

export function emitQuotaUpdated(detail: QuotaUpdatedDetail): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<QuotaUpdatedDetail>(QUOTA_UPDATED_EVENT, { detail }));
  } catch {
    // ignore environments without CustomEvent
  }
}

function generateDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `lg-${crypto.randomUUID()}`;
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `lg-${hex}`;
    }
  } catch {
    // fallback below
  }
  const fallback = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return `lg-${fallback}`.slice(0, 64);
}

function readLocalDeviceId(): string | null {
  try {
    const val = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)?.trim() ?? '';
    return VALID_ID_RE.test(val) ? val : null;
  } catch {
    return null;
  }
}

function writeLocalDeviceId(id: string): void {
  try {
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
  } catch {
    // ignore storage errors
  }
}

function openIdentityDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIndexedDbDeviceId(): Promise<string | null> {
  const db = await openIdentityDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result.trim() : '';
        db.close();
        resolve(VALID_ID_RE.test(val) ? val : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeIndexedDbDeviceId(id: string): Promise<void> {
  const db = await openIdentityDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(id, IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

function getCanvasSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 240;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.textBaseline = 'top';
    ctx.font = '14px Arial';
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 120, 24);
    ctx.fillStyle = '#4f46e5';
    ctx.fillText('LinkGuard-Device-FP', 4, 4);
    ctx.strokeStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(160, 24, 16, 0, Math.PI * 2);
    ctx.stroke();
    return canvas.toDataURL();
  } catch {
    return '';
  }
}

function getWebGlSignature(): string {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl') ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      const vendor = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) ?? '');
      const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
      return `${vendor}|${renderer}`;
    }
    return String(gl.getParameter(gl.RENDERER) ?? '');
  } catch {
    return '';
  }
}

function fallbackHexDigest(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  let h3 = 0x811c9dc5 ^ input.length;
  let h4 = 0x9e3779b9 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ ch, 2246822507);
    h4 = Math.imul(h4 ^ ch, 3266489909);
  }
  const part = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return `${part(h1)}${part(h2)}${part(h3)}${part(h4)}${part(h1 ^ h3)}${part(h2 ^ h4)}${part(h1 + h2)}${part(h3 + h4)}`;
}

async function sha256Hex(input: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const encoded = new TextEncoder().encode(input);
      const buf = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // fallback digest in non-secure contexts
  }
  return fallbackHexDigest(input);
}

async function computeFingerprint(): Promise<string> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return sha256Hex('non-browser');
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      return '';
    }
  })();

  const rawSignals = [
    nav.userAgent || '',
    nav.platform || '',
    nav.language || '',
    Array.isArray(nav.languages) ? nav.languages.join(',') : '',
    tz,
    String(window.screen?.width ?? 0),
    String(window.screen?.height ?? 0),
    String(window.screen?.colorDepth ?? 0),
    String(window.devicePixelRatio ?? 1),
    String(nav.hardwareConcurrency ?? 0),
    String(nav.deviceMemory ?? 0),
    String(nav.maxTouchPoints ?? 0),
    getCanvasSignature(),
    getWebGlSignature(),
  ].join('||');

  return sha256Hex(rawSignals);
}

async function resolveIdentity(): Promise<DeviceIdentity> {
  if (typeof window === 'undefined') {
    return { deviceId: 'lg-server-environment', fingerprint: await sha256Hex('server') };
  }

  const localId = readLocalDeviceId();
  const idbId = await readIndexedDbDeviceId();
  let deviceId = localId || idbId || generateDeviceId();

  // Cross-heal whichever store was cleared so clearing only one does not mint a new ID.
  if (localId !== deviceId) writeLocalDeviceId(deviceId);
  if (idbId !== deviceId) await writeIndexedDbDeviceId(deviceId);

  const fingerprint = await computeFingerprint();
  return { deviceId, fingerprint };
}

export function getDeviceIdentity(): Promise<DeviceIdentity> {
  if (!cachedIdentityPromise) {
    cachedIdentityPromise = resolveIdentity().catch(async () => ({
      deviceId: generateDeviceId(),
      fingerprint: await sha256Hex('fallback'),
    }));
  }
  return cachedIdentityPromise;
}

export async function buildDeviceHeaders(): Promise<Record<string, string>> {
  const { deviceId, fingerprint } = await getDeviceIdentity();
  return {
    'X-LinkGuard-Device-Id': deviceId,
    'X-LinkGuard-Device-Fp': fingerprint,
    'X-Requested-With': 'LinkGuard',
  };
}
