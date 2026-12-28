import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './config';
import { OperationType, handleFirestoreError } from './errors';
import { LinkGuardSettings, RiskLevel } from '../types/linkguard';
import { HeatmapBucket, SLOT_LABELS } from '../engine/riskHistory';

export interface ActiveFilters {
  heatmapRiskOnly: boolean;
  historyLevel: 'all' | 'safe' | 'caution' | 'high';
  historySource: 'all' | 'url' | 'ai_brief' | 'message' | 'deep_scan';
  logSeverity: 'all' | 'info' | 'warn' | 'high';
  scenarioId: string;
}

export const DEFAULT_ACTIVE_FILTERS: ActiveFilters = {
  heatmapRiskOnly: false,
  historyLevel: 'all',
  historySource: 'all',
  logSeverity: 'all',
  scenarioId: 'homograph',
};

export interface CloudUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  plan: 'member';
  totalScans: number;
  protectionEnabled: boolean;
  theme: 'light' | 'dark' | 'system';
  sensitivity: 'relaxed' | 'balanced' | 'strict';
  rdapLookupEnabled: boolean;
  neutralizeClickjack: boolean;
  notificationsEnabled: boolean;
  autoBlockHighRisk: boolean;
  allowList: string[];
  blockList: string[];
  activeFilters: ActiveFilters;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ScanHistoryRecord {
  id: string;
  ownerId: string;
  url: string;
  rootDomain: string;
  decodedHostname: string;
  score: number;
  level: RiskLevel;
  topCategory: 'URL' | 'DOM' | 'FILE' | 'SAFE' | 'AI';
  source: 'url' | 'ai_brief' | 'message' | 'deep_scan';
  summary: string;
  signalTitles: string[];
  createdAtMs: number;
}

export interface UserLogRecord {
  id: string;
  ownerId: string;
  type: string;
  title: string;
  detail: string;
  severity: 'info' | 'warn' | 'high';
  domain: string;
  evidence: string;
  createdAtMs: number;
}

export interface NewScanHistoryInput {
  url: string;
  rootDomain: string;
  decodedHostname: string;
  score: number;
  level: RiskLevel;
  topCategory: 'URL' | 'DOM' | 'FILE' | 'SAFE' | 'AI';
  source: 'url' | 'ai_brief' | 'message' | 'deep_scan';
  summary: string;
  signalTitles: string[];
}

export interface NewUserLogInput {
  type: string;
  title: string;
  detail: string;
  severity: 'info' | 'warn' | 'high';
  domain?: string;
  evidence?: string;
}

function clampStr(value: string | undefined | null, maxLen: number): string {
  return (value ?? '').slice(0, maxLen);
}

function clampStrList(list: string[], maxItems: number, maxItemLen: number): string[] {
  return list
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().slice(0, maxItemLen))
    .slice(0, maxItems);
}

function clampDomainRuleList(list: string[], maxItems = 50): string[] {
  const re = /^[a-z0-9.*-]{2,120}$/;
  return Array.from(
    new Set(
      list
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().toLowerCase())
        .filter((item) => re.test(item))
    )
  ).slice(0, maxItems);
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function toMillis(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number') return ts;
  return Date.now();
}

export async function loadOrCreateUserProfile(
  user: User,
  localSettings: LinkGuardSettings,
  localFilters: ActiveFilters = DEFAULT_ACTIVE_FILTERS
): Promise<CloudUserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (snap.exists()) {
    const data = snap.data() as CloudUserProfile;
    const nextName = clampStr(user.displayName || data.displayName, 100);
    const nextPhoto = clampStr(user.photoURL || data.photoURL, 500);
    if (nextName !== data.displayName || nextPhoto !== data.photoURL) {
      try {
        await updateDoc(ref, {
          displayName: nextName,
          photoURL: nextPhoto,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ...data, displayName: nextName, photoURL: nextPhoto };
    }
    return data;
  }

  const profilePayload = {
    uid: user.uid,
    email: clampStr(user.email, 160),
    displayName: clampStr(user.displayName || user.email?.split('@')[0] || 'LinkGuard User', 100),
    photoURL: clampStr(user.photoURL, 500),
    plan: 'member' as const,
    totalScans: 0,
    protectionEnabled: Boolean(localSettings.enabled),
    theme: localSettings.theme,
    sensitivity: localSettings.sensitivity,
    rdapLookupEnabled: Boolean(localSettings.rdapLookupEnabled),
    neutralizeClickjack: Boolean(localSettings.neutralizeClickjack),
    notificationsEnabled: Boolean(localSettings.notificationsEnabled),
    autoBlockHighRisk: Boolean(localSettings.autoBlockHighRisk),
    allowList: clampDomainRuleList(localSettings.allowList, 50),
    blockList: clampDomainRuleList(localSettings.blockList, 50),
    activeFilters: {
      heatmapRiskOnly: Boolean(localFilters.heatmapRiskOnly),
      historyLevel: localFilters.historyLevel,
      historySource: localFilters.historySource,
      logSeverity: localFilters.logSeverity,
      scenarioId: clampStr(localFilters.scenarioId, 40),
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, profilePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return profilePayload as unknown as CloudUserProfile;
}

export async function saveUserPreferences(
  uid: string,
  settings: LinkGuardSettings
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      protectionEnabled: Boolean(settings.enabled),
      theme: settings.theme,
      sensitivity: settings.sensitivity,
      rdapLookupEnabled: Boolean(settings.rdapLookupEnabled),
      neutralizeClickjack: Boolean(settings.neutralizeClickjack),
      notificationsEnabled: Boolean(settings.notificationsEnabled),
      autoBlockHighRisk: Boolean(settings.autoBlockHighRisk),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserLists(
  uid: string,
  allowList: string[],
  blockList: string[]
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      allowList: clampDomainRuleList(allowList, 50),
      blockList: clampDomainRuleList(blockList, 50),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveUserFilters(
  uid: string,
  filters: ActiveFilters
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeFilters: {
        heatmapRiskOnly: Boolean(filters.heatmapRiskOnly),
        historyLevel: filters.historyLevel,
        historySource: filters.historySource,
        logSeverity: filters.logSeverity,
        scenarioId: clampStr(filters.scenarioId, 40),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setTotalScanCount(uid: string, nextCount: number): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      totalScans: Math.max(0, Math.min(1000000, Math.floor(nextCount))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordCloudScan(
  uid: string,
  input: NewScanHistoryInput
): Promise<ScanHistoryRecord> {
  const id = makeDocId('scan');
  const path = `users/${uid}/scanHistory/${id}`;
  const cleanScore = Math.max(0, Math.min(100, Math.round(input.score)));
  const payload = {
    ownerId: uid,
    url: clampStr(input.url || 'unknown', 600) || 'unknown',
    rootDomain: clampStr(input.rootDomain || 'unknown', 200) || 'unknown',
    decodedHostname: clampStr(input.decodedHostname || input.rootDomain || 'unknown', 255) || 'unknown',
    score: cleanScore,
    level: input.level,
    topCategory: input.topCategory,
    source: input.source,
    summary: clampStr(input.summary, 400),
    signalTitles: clampStrList(input.signalTitles, 10, 120),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'scanHistory', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id,
    ownerId: uid,
    url: payload.url,
    rootDomain: payload.rootDomain,
    decodedHostname: payload.decodedHostname,
    score: payload.score,
    level: payload.level,
    topCategory: payload.topCategory,
    source: payload.source,
    summary: payload.summary,
    signalTitles: payload.signalTitles,
    createdAtMs: Date.now(),
  };
}

export async function recordCloudLog(
  uid: string,
  input: NewUserLogInput
): Promise<UserLogRecord> {
  const id = makeDocId('log');
  const path = `users/${uid}/logs/${id}`;
  const payload = {
    ownerId: uid,
    type: clampStr(input.type || 'event', 50) || 'event',
    title: clampStr(input.title || 'Security event', 140) || 'Security event',
    detail: clampStr(input.detail, 500),
    severity: input.severity,
    domain: clampStr(input.domain, 200),
    evidence: clampStr(input.evidence, 300),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'logs', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id,
    ownerId: uid,
    type: payload.type,
    title: payload.title,
    detail: payload.detail,
    severity: payload.severity,
    domain: payload.domain,
    evidence: payload.evidence,
    createdAtMs: Date.now(),
  };
}

export async function fetchScanHistory(uid: string, maxItems = 60): Promise<ScanHistoryRecord[]> {
  const path = `users/${uid}/scanHistory`;
  try {
    const q = query(
      collection(db, 'users', uid, 'scanHistory'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(Math.min(100, Math.max(1, maxItems)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        url: String(data.url ?? ''),
        rootDomain: String(data.rootDomain ?? ''),
        decodedHostname: String(data.decodedHostname ?? ''),
        score: Number(data.score ?? 0),
        level: (data.level as RiskLevel) ?? 'safe',
        topCategory: (data.topCategory as ScanHistoryRecord['topCategory']) ?? 'SAFE',
        source: (data.source as ScanHistoryRecord['source']) ?? 'url',
        summary: String(data.summary ?? ''),
        signalTitles: Array.isArray(data.signalTitles) ? data.signalTitles.map(String) : [],
        createdAtMs: toMillis(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserLogs(uid: string, maxItems = 80): Promise<UserLogRecord[]> {
  const path = `users/${uid}/logs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'logs'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(Math.min(100, Math.max(1, maxItems)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        type: String(data.type ?? 'event'),
        title: String(data.title ?? ''),
        detail: String(data.detail ?? ''),
        severity: (data.severity as UserLogRecord['severity']) ?? 'info',
        domain: String(data.domain ?? ''),
        evidence: String(data.evidence ?? ''),
        createdAtMs: toMillis(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteScanHistoryEntry(uid: string, scanId: string): Promise<void> {
  const path = `users/${uid}/scanHistory/${scanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'scanHistory', scanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteUserLogEntry(uid: string, logId: string): Promise<void> {
  const path = `users/${uid}/logs/${logId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'logs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearUserSubcollection(
  uid: string,
  sub: 'scanHistory' | 'logs'
): Promise<void> {
  const path = `users/${uid}/${sub}`;
  try {
    const q = query(
      collection(db, 'users', uid, sub),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudHeatmapBucket(
  uid: string,
  bucket: HeatmapBucket
): Promise<void> {
  const bucketId = `${bucket.dayKey}_${bucket.slotIndex}`;
  const path = `users/${uid}/heatmapBuckets/${bucketId}`;
  const ref = doc(db, 'users', uid, 'heatmapBuckets', bucketId);
  const clampedScore = Math.max(0, Math.min(100, Math.round(bucket.peakScore)));
  const clampedAvg = Math.max(0, Math.min(100, Math.round(bucket.avgScore)));
  const scans = Math.max(0, Math.min(100000, Math.round(bucket.scans)));
  const flagged = Math.max(0, Math.min(100000, Math.round(bucket.flagged)));
  const scoreSum = Math.max(0, Math.min(10000000, clampedAvg * scans));

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        scans,
        flagged,
        scoreSum,
        peakScore: clampedScore,
        topCategory: bucket.topCategory,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        dayKey: bucket.dayKey,
        slotIndex: bucket.slotIndex,
        scans,
        flagged,
        scoreSum,
        peakScore: clampedScore,
        topCategory: bucket.topCategory,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCloudHeatmapBuckets(uid: string): Promise<HeatmapBucket[]> {
  const path = `users/${uid}/heatmapBuckets`;
  try {
    const q = query(
      collection(db, 'users', uid, 'heatmapBuckets'),
      where('ownerId', '==', uid),
      limit(60)
    );
    const snap = await getDocs(q);
    if (snap.empty) return [];

    const byKey = new Map<string, any>();
    snap.docs.forEach((d) => {
      const data = d.data();
      byKey.set(`${data.dayKey}_${data.slotIndex}`, data);
    });

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const formatDay = (dt: Date) =>
      `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    const todayKey = formatDay(now);
    const curSlot = Math.floor(now.getHours() / 4);

    const out: HeatmapBucket[] = [];
    for (let i = 0; i < 7; i++) {
      const offset = 6 - i;
      const dt = new Date(now);
      dt.setDate(now.getDate() - offset);
      const dayKey = formatDay(dt);
      const dayLabel = offset === 0 ? 'Today' : dt.toLocaleDateString([], { weekday: 'short' });
      for (let s = 0; s < 6; s++) {
        const docData = byKey.get(`${dayKey}_${s}`);
        const scans = Number(docData?.scans ?? 0);
        const scoreSum = Number(docData?.scoreSum ?? 0);
        const peakScore = Number(docData?.peakScore ?? 0);
        out.push({
          dayKey,
          dayLabel,
          dayIndex: i,
          slotIndex: s,
          slotLabel: SLOT_LABELS[s],
          scans,
          flagged: Number(docData?.flagged ?? 0),
          peakScore,
          avgScore: scans > 0 ? Math.round(scoreSum / scans) : 0,
          topCategory: (docData?.topCategory as HeatmapBucket['topCategory']) ?? 'SAFE',
          isCurrentSlot: dayKey === todayKey && s === curSlot,
        });
      }
    }
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
