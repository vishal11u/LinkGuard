// Rolling 7-day × 6 time-block (4-hour slot) risk telemetry history.
// Works seamlessly inside Chrome Extension (chrome.storage.local) and web preview (localStorage).

export interface HeatmapBucket {
  dayKey: string; // YYYY-MM-DD
  dayLabel: string; // e.g., "Mon"
  dayIndex: number; // 0 (6 days ago) .. 6 (Today)
  slotIndex: number; // 0 (00-04) .. 5 (20-24)
  slotLabel: string; // e.g., "12–16h"
  scans: number;
  flagged: number;
  peakScore: number;
  avgScore: number;
  topCategory: 'URL' | 'DOM' | 'FILE' | 'SAFE';
  isCurrentSlot?: boolean;
}

const HISTORY_KEY = 'lg_risk_history_v1';
export const SLOT_LABELS = ['00–04h', '04–08h', '08–12h', '12–16h', '16–20h', '20–24h'];
export const SHORT_SLOT_LABELS = ['12a', '4a', '8a', '12p', '4p', '8p'];

const hasChromeStorage = (): boolean =>
  typeof chrome !== 'undefined' && Boolean(chrome.storage?.local);

function formatDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getSlotIndex(date: Date): number {
  return Math.floor(date.getHours() / 4);
}

interface StoredBucket {
  scans: number;
  flagged: number;
  scoreSum: number;
  peakScore: number;
  catCounts: Record<'URL' | 'DOM' | 'FILE' | 'SAFE', number>;
}

type HistoryMap = Record<string, StoredBucket>;

function makeBucketKey(dayKey: string, slotIndex: number): string {
  return `${dayKey}#${slotIndex}`;
}

function createEmptyBucket(): StoredBucket {
  return {
    scans: 0,
    flagged: 0,
    scoreSum: 0,
    peakScore: 0,
    catCounts: { URL: 0, DOM: 0, FILE: 0, SAFE: 0 },
  };
}

function seedBaselineHistory(): HistoryMap {
  const map: HistoryMap = {};
  const now = new Date();
  const currentSlot = getSlotIndex(now);

  // Realistic 7-day baseline browsing rhythm so the heatmap is immediately meaningful
  const pattern: Array<{ peak: number; scans: number; cat: 'URL' | 'DOM' | 'FILE' | 'SAFE' }> = [
    { peak: 12, scans: 4, cat: 'SAFE' },
    { peak: 8, scans: 2, cat: 'SAFE' },
    { peak: 42, scans: 9, cat: 'URL' },
    { peak: 18, scans: 11, cat: 'SAFE' },
    { peak: 76, scans: 7, cat: 'URL' },
    { peak: 22, scans: 5, cat: 'SAFE' },
  ];

  for (let d = 6; d >= 0; d--) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - d);
    const dayKey = formatDayKey(dt);

    for (let s = 0; s < 6; s++) {
      // Leave future slots on Today empty
      if (d === 0 && s > currentSlot) continue;
      // Add organic variation per day & slot
      const base = pattern[(s + d) % pattern.length];
      const seed = (d * 17 + s * 31) % 23;
      const peakScore =
        d === 2 && s === 3
          ? 88
          : d === 1 && s === 4
          ? 74
          : d === 4 && s === 2
          ? 56
          : d === 0 && s === currentSlot
          ? 76
          : Math.max(0, Math.min(96, base.peak + (seed - 11)));
      const scans = Math.max(1, base.scans + (seed % 5) - 2);
      const flagged = peakScore >= 70 ? Math.max(1, Math.floor(scans / 3)) : peakScore >= 30 ? 1 : 0;
      const topCat: 'URL' | 'DOM' | 'FILE' | 'SAFE' =
        peakScore < 30 ? 'SAFE' : (d + s) % 3 === 0 ? 'DOM' : (d + s) % 3 === 1 ? 'URL' : 'FILE';

      const avg = Math.round(Math.max(4, peakScore * 0.58));
      map[makeBucketKey(dayKey, s)] = {
        scans,
        flagged,
        scoreSum: avg * scans,
        peakScore,
        catCounts: {
          URL: topCat === 'URL' ? 2 : 0,
          DOM: topCat === 'DOM' ? 2 : 0,
          FILE: topCat === 'FILE' ? 2 : 0,
          SAFE: topCat === 'SAFE' ? scans : Math.max(0, scans - flagged),
        },
      };
    }
  }
  return map;
}

async function readMap(): Promise<HistoryMap> {
  let raw: HistoryMap | null = null;
  if (hasChromeStorage()) {
    const res = await chrome.storage.local.get(HISTORY_KEY);
    raw = (res[HISTORY_KEY] as HistoryMap) ?? null;
  } else {
    try {
      const str = window.localStorage.getItem(HISTORY_KEY);
      raw = str ? (JSON.parse(str) as HistoryMap) : null;
    } catch {
      raw = null;
    }
  }

  if (!raw || typeof raw !== 'object') {
    return {};
  }
  return raw;
}

async function writeMap(map: HistoryMap): Promise<void> {
  // Prune entries older than 8 days
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 8);
  const cutoffKey = formatDayKey(cutoff);
  for (const key of Object.keys(map)) {
    const day = key.split('#')[0];
    if (day < cutoffKey) delete map[key];
  }

  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [HISTORY_KEY]: map });
    return;
  }
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export async function recordRiskSample(
  score: number,
  category: 'URL' | 'DOM' | 'FILE' | 'SAFE'
): Promise<HeatmapBucket[]> {
  const map = await readMap();
  const now = new Date();
  const dayKey = formatDayKey(now);
  const slot = getSlotIndex(now);
  const key = makeBucketKey(dayKey, slot);

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const bucket = map[key] ? { ...map[key], catCounts: { ...map[key].catCounts } } : createEmptyBucket();

  bucket.scans += 1;
  bucket.scoreSum += clamped;
  bucket.peakScore = Math.max(bucket.peakScore, clamped);
  if (clamped >= 30) bucket.flagged += 1;
  const resolvedCat: 'URL' | 'DOM' | 'FILE' | 'SAFE' = clamped < 30 ? 'SAFE' : category;
  bucket.catCounts[resolvedCat] = (bucket.catCounts[resolvedCat] ?? 0) + 1;

  map[key] = bucket;
  await writeMap(map);
  return mapToBuckets(map);
}

function mapToBuckets(map: HistoryMap): HeatmapBucket[] {
  const now = new Date();
  const currentDayKey = formatDayKey(now);
  const currentSlot = getSlotIndex(now);
  const buckets: HeatmapBucket[] = [];

  for (let i = 0; i < 7; i++) {
    const offset = 6 - i;
    const dt = new Date(now);
    dt.setDate(now.getDate() - offset);
    const dayKey = formatDayKey(dt);
    const dayLabel =
      offset === 0 ? 'Today' : dt.toLocaleDateString([], { weekday: 'short' });

    for (let s = 0; s < 6; s++) {
      const entry = map[makeBucketKey(dayKey, s)];
      const scans = entry?.scans ?? 0;
      const avgScore = scans > 0 ? Math.round(entry.scoreSum / scans) : 0;
      const peakScore = entry?.peakScore ?? 0;
      let topCategory: HeatmapBucket['topCategory'] = 'SAFE';
      if (entry && peakScore >= 30) {
        const threatCats: Array<'URL' | 'DOM' | 'FILE'> = ['URL', 'DOM', 'FILE'];
        topCategory = threatCats.sort(
          (a, b) => (entry.catCounts[b] ?? 0) - (entry.catCounts[a] ?? 0)
        )[0];
      }

      buckets.push({
        dayKey,
        dayLabel,
        dayIndex: i,
        slotIndex: s,
        slotLabel: SLOT_LABELS[s],
        scans,
        flagged: entry?.flagged ?? 0,
        peakScore,
        avgScore,
        topCategory,
        isCurrentSlot: dayKey === currentDayKey && s === currentSlot,
      });
    }
  }
  return buckets;
}

export async function getRiskHeatmapData(): Promise<HeatmapBucket[]> {
  const map = await readMap();
  return mapToBuckets(map);
}

export async function resetRiskHeatmapData(): Promise<HeatmapBucket[]> {
  const empty: HistoryMap = {};
  await writeMap(empty);
  return mapToBuckets(empty);
}

export async function clearRiskHeatmapData(): Promise<HeatmapBucket[]> {
  return resetRiskHeatmapData();
}

export async function importDefaultHeatmapData(): Promise<HeatmapBucket[]> {
  const fresh = seedBaselineHistory();
  await writeMap(fresh);
  return mapToBuckets(fresh);
}
