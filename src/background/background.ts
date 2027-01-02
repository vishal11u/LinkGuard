// LinkGuard MV3 Service Worker
// Coordinates Layer 1 URL/RDAP checks, Layer 2 content reports, Layer 3 download/runtime alerts,
// badge updates, notifications, 24h TTL caching, and declarativeNetRequest block rules.

import {
  evaluateRisk,
  inspectDownloadFilename,
  normalizeDomainEntry,
  validateDomainPattern,
} from '../engine/riskEngine';
import {
  ExtensionAccountProfile,
  isTrustedWebAppOrigin,
  isValidExtensionToken,
  saveExtensionAccount,
  saveExtensionToken,
} from '../engine/extensionAuth';
import { compileBlockListDnrRules } from '../engine/dnrRules';
import {
  clearAssessmentCache,
  fetchRdapDomainAge,
  getCachedAssessment,
  getSettings,
  saveSettings,
  scanWithVirusTotal,
  setCachedAssessment,
} from '../engine/storage';
import { recordRiskSample } from '../engine/riskHistory';
import {
  LinkGuardSettings,
  PageScanReport,
  RdapInfo,
  RiskAssessment,
  RuntimeEvent,
  TabSecurityState,
} from '../types/linkguard';

const TAB_STATE_PREFIX = 'lg_tab_';
const TAB_EVENTS_PREFIX = 'lg_tab_ev_';
const TAB_PAGE_PREFIX = 'lg_tab_pg_';
const TAB_RDAP_PREFIX = 'lg_tab_rd_';
const PENDING_COMMAND_KEY = 'lg_pending_command';
const PENDING_LINK_SCAN_KEY = 'lg_pending_link_scan';
const CONTEXT_MENU_SCAN_LINK_ID = 'lg-scan-link';
const SOUND_COOLDOWN_MS = 4000;
const tabStates = new Map<number, TabSecurityState>();
const tabPageReports = new Map<number, PageScanReport>();
const tabRdap = new Map<number, RdapInfo>();
const tabEvents = new Map<number, RuntimeEvent[]>();
const lastSoundAtByTab = new Map<number, number>();
let offscreenCreatePromise: Promise<void> | null = null;

function getSessionStore(): chrome.storage.StorageArea | null {
  if (typeof chrome === 'undefined' || !chrome.storage) return null;
  return chrome.storage.session ?? chrome.storage.local ?? null;
}

async function readSessionValue<T>(key: string): Promise<T | undefined> {
  const store = getSessionStore();
  if (!store) return undefined;
  try {
    const res = await store.get(key);
    return res[key] as T | undefined;
  } catch {
    return undefined;
  }
}

async function writeSessionValue(key: string, value: unknown): Promise<void> {
  const store = getSessionStore();
  if (!store) return;
  try {
    await store.set({ [key]: value });
  } catch {
    // ignore storage quota errors
  }
}

async function removeSessionKeys(keys: string[]): Promise<void> {
  const store = getSessionStore();
  if (!store) return;
  try {
    await store.remove(keys);
  } catch {
    // ignore removal errors
  }
}

async function hydrateTabMemory(tabId: number): Promise<void> {
  if (!tabStates.has(tabId)) {
    const saved = await readSessionValue<TabSecurityState>(`${TAB_STATE_PREFIX}${tabId}`);
    if (saved) tabStates.set(tabId, saved);
  }
  if (!tabEvents.has(tabId)) {
    const saved = await readSessionValue<RuntimeEvent[]>(`${TAB_EVENTS_PREFIX}${tabId}`);
    if (saved) tabEvents.set(tabId, saved);
  }
  if (!tabPageReports.has(tabId)) {
    const saved = await readSessionValue<PageScanReport>(`${TAB_PAGE_PREFIX}${tabId}`);
    if (saved) tabPageReports.set(tabId, saved);
  }
  if (!tabRdap.has(tabId)) {
    const saved = await readSessionValue<RdapInfo>(`${TAB_RDAP_PREFIX}${tabId}`);
    if (saved) tabRdap.set(tabId, saved);
  }
}

function isWebUrl(url?: string): url is string {
  return Boolean(url && (url.startsWith('http://') || url.startsWith('https://')));
}

async function persistTabState(state: TabSecurityState): Promise<void> {
  tabStates.set(state.tabId, state);
  await writeSessionValue(`${TAB_STATE_PREFIX}${state.tabId}`, state);
}

async function updateBadge(tabId: number, assessment: RiskAssessment | null, enabled: boolean): Promise<void> {
  if (!enabled) {
    await chrome.action.setBadgeText({ tabId, text: 'OFF' });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#64748B' });
    await chrome.action.setBadgeTextColor({ tabId, color: '#FFFFFF' });
    await chrome.action.setTitle({ tabId, title: 'LinkGuard: Protection Paused' });
    return;
  }

  if (!assessment) {
    await chrome.action.setBadgeText({ tabId, text: '' });
    await chrome.action.setTitle({ tabId, title: 'LinkGuard: Monitoring Active' });
    return;
  }

  let text = 'OK';
  let color = '#16A34A';
  if (assessment.score >= 70) {
    text = '✕';
    color = '#DC2626';
  } else if (assessment.score >= 30) {
    text = '!';
    color = '#D97706';
  }

  await chrome.action.setBadgeText({ tabId, text });
  await chrome.action.setBadgeBackgroundColor({ tabId, color });
  await chrome.action.setBadgeTextColor({ tabId, color: '#FFFFFF' });
  await chrome.action.setTitle({
    tabId,
    title: `LinkGuard: ${assessment.score}/100 — ${assessment.label} (${assessment.rootDomain})`,
  });
}

async function syncBlockListRules(blockList: string[]): Promise<void> {
  if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
  try {
    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing.map((r) => r.id);
    const addRules = compileBlockListDnrRules(blockList, 1000);

    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
  } catch {
    // ignore rule sync issues on restricted platforms
  }
}

async function pushNotification(
  settings: LinkGuardSettings,
  id: string,
  title: string,
  message: string
): Promise<void> {
  if (!settings.enabled || !settings.notificationsEnabled) return;
  try {
    await chrome.notifications.create(`lg-${id}-${Date.now()}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title,
      message,
      priority: 1,
    });
  } catch {
    // ignore if notifications disabled at OS level
  }
}

async function notifyTabToast(
  tabId: number,
  title: string,
  detail: string,
  severity: 'info' | 'warn' | 'high'
): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'LG_SHOW_TOAST',
      toast: { title, detail, severity },
    });
  } catch {
    // tab may not have content script loaded yet
  }
}

async function ensureOffscreenAudioDocument(): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.offscreen?.createDocument) return false;
  try {
    if (typeof chrome.offscreen.hasDocument === 'function') {
      const exists = await chrome.offscreen.hasDocument();
      if (exists) return true;
    }
    if (!offscreenCreatePromise) {
      offscreenCreatePromise = chrome.offscreen
        .createDocument({
          url: 'offscreen.html',
          reasons: ['AUDIO_PLAYBACK'],
          justification: 'Play short synthesized threat alert chimes when LinkGuard catches high-risk threats.',
        })
        .catch(() => {})
        .finally(() => {
          offscreenCreatePromise = null;
        });
    }
    await offscreenCreatePromise;
    return true;
  } catch {
    return false;
  }
}

async function playThreatSound(
  settings: LinkGuardSettings,
  severity: 'high' | 'caution',
  tabId = -1
): Promise<void> {
  if (!settings.enabled || settings.soundAlertsEnabled === false) return;
  const now = Date.now();
  const prev = lastSoundAtByTab.get(tabId) ?? 0;
  if (now - prev < SOUND_COOLDOWN_MS) return;
  lastSoundAtByTab.set(tabId, now);

  const ready = await ensureOffscreenAudioDocument();
  if (!ready) return;
  try {
    await chrome.runtime.sendMessage({
      type: 'LG_OFFSCREEN_PLAY_SOUND',
      severity,
    });
  } catch {
    // offscreen document may be closing or unavailable
  }
}

function registerContextMenus(): void {
  if (typeof chrome === 'undefined' || !chrome.contextMenus?.create) return;
  try {
    chrome.contextMenus.removeAll(() => {
      try {
        chrome.contextMenus.create({
          id: CONTEXT_MENU_SCAN_LINK_ID,
          title: 'Scan Link with LinkGuard',
          contexts: ['link'],
        });
      } catch {
        // ignore duplicate id race
      }
    });
  } catch {
    // ignore contextMenus errors on restricted browsers
  }
}

function appendTabEvent(tabId: number, event: RuntimeEvent): RuntimeEvent[] {
  const current = tabEvents.get(tabId) ?? [];
  const next = [event, ...current].slice(0, 30);
  tabEvents.set(tabId, next);
  void writeSessionValue(`${TAB_EVENTS_PREFIX}${tabId}`, next);
  return next;
}

async function recomputeTab(
  tabId: number,
  url: string,
  options?: { triggerRdap?: boolean; triggerWarning?: boolean; forceRefresh?: boolean }
): Promise<TabSecurityState> {
  await hydrateTabMemory(tabId);
  const settings = await getSettings();
  const baseAssessment = evaluateRisk({
    url,
    settings,
    rdap: tabRdap.get(tabId),
    pageReport: tabPageReports.get(tabId),
    runtimeEvents: tabEvents.get(tabId),
  });

  // Fast path: check 24-hour cache for RDAP data if not loaded yet
  if (!tabRdap.has(tabId) && !options?.forceRefresh && baseAssessment.overrideStatus !== 'allowlisted') {
    const cached = await getCachedAssessment(baseAssessment.rootDomain);
    if (cached?.rdap) {
      tabRdap.set(tabId, cached.rdap);
    }
  }

  const assessment = evaluateRisk({
    url,
    settings,
    rdap: tabRdap.get(tabId),
    pageReport: tabPageReports.get(tabId),
    runtimeEvents: tabEvents.get(tabId),
  });

  const events = tabEvents.get(tabId) ?? [];
  const state: TabSecurityState = {
    tabId,
    url,
    assessment,
    events,
    updatedAt: Date.now(),
  };

  await persistTabState(state);
  await setCachedAssessment(assessment.rootDomain, assessment);
  await updateBadge(tabId, assessment, settings.enabled);

  // Record real-time score into 7-day heatmap history
  const topSignal = assessment.signals[0];
  const sampleCat: 'URL' | 'DOM' | 'FILE' | 'SAFE' =
    assessment.score < 30 ? 'SAFE' : topSignal?.layer === 3 ? 'FILE' : topSignal?.layer === 2 ? 'DOM' : 'URL';
  recordRiskSample(assessment.score, sampleCat).catch(() => {});

  // Enforce High Risk interstitial or modal
  if (
    settings.enabled &&
    options?.triggerWarning &&
    assessment.overrideStatus !== 'allowlisted' &&
    assessment.score >= 70
  ) {
    void playThreatSound(settings, 'high', tabId);
    if (settings.autoBlockHighRisk || assessment.overrideStatus === 'blocklisted') {
      const warningUrl = chrome.runtime.getURL(
        `src/warning/warning.html?url=${encodeURIComponent(url)}&domain=${encodeURIComponent(
          assessment.rootDomain
        )}&score=${assessment.score}&reason=${encodeURIComponent(
          assessment.signals.map((s) => s.title).slice(0, 3).join('|')
        )}`
      );
      chrome.tabs.update(tabId, { url: warningUrl }).catch(() => {});
    } else {
      chrome.tabs
        .sendMessage(tabId, { type: 'LG_SHOW_WARNING_MODAL', assessment })
        .catch(() => {});
    }
  }

  // Optional non-blocking RDAP lookup
  if (
    settings.enabled &&
    settings.rdapLookupEnabled &&
    options?.triggerRdap &&
    !tabRdap.has(tabId) &&
    assessment.overrideStatus !== 'allowlisted'
  ) {
    const rootDomain = assessment.rootDomain;
    fetchRdapDomainAge(rootDomain).then(async (rdap) => {
      tabRdap.set(tabId, rdap);
      await writeSessionValue(`${TAB_RDAP_PREFIX}${tabId}`, rdap);
      if (rdap.status === 'ok' && typeof rdap.ageDays === 'number' && rdap.ageDays < 30) {
        appendTabEvent(tabId, {
          id: `rdap-${Date.now()}`,
          type: 'rdap_checked',
          title: 'Newly registered domain flagged',
          detail: `${rootDomain} was registered ${rdap.ageDays} days ago.`,
          severity: 'high',
          timestamp: Date.now(),
        });
      }
      await recomputeTab(tabId, url, { triggerWarning: true });
    });
  }

  return state;
}

// ── Extension Lifecycle ────────────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(async () => {
  registerContextMenus();
  const settings = await getSettings();
  await syncBlockListRules(settings.blockList);
});

chrome.contextMenus?.onClicked?.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_SCAN_LINK_ID || !isWebUrl(info.linkUrl)) return;
  const targetUrl = info.linkUrl;
  const tabId = tab?.id;

  // Call sidePanel.open synchronously inside the click gesture before awaiting storage/network.
  if (tabId && typeof chrome.sidePanel?.open === 'function') {
    chrome.sidePanel.open({ tabId }).catch(() => {
      void openPopupOrFallbackTab();
    });
  } else {
    void openPopupOrFallbackTab();
  }

  (async () => {
    const settings = await getSettings();
    const initial = evaluateRisk({ url: targetUrl, settings });
    const cached = await getCachedAssessment(initial.rootDomain);
    const baseAssessment = cached?.rdap
      ? evaluateRisk({ url: targetUrl, settings, rdap: cached.rdap })
      : initial;

    const payload = { url: targetUrl, assessment: baseAssessment, scannedAt: Date.now() };
    await chrome.storage.local.set({ [PENDING_LINK_SCAN_KEY]: payload }).catch(() => {});
    chrome.runtime.sendMessage({ type: 'LG_PENDING_LINK_SCAN', payload }).catch(() => {});

    if (baseAssessment.score >= 70) {
      void playThreatSound(settings, 'high', tabId ?? -1);
    } else if (baseAssessment.score >= 30) {
      void playThreatSound(settings, 'caution', tabId ?? -1);
    }

    if (settings.rdapLookupEnabled && !cached?.rdap && baseAssessment.overrideStatus !== 'allowlisted') {
      const rdap = await fetchRdapDomainAge(baseAssessment.rootDomain);
      const refined = evaluateRisk({ url: targetUrl, settings, rdap });
      const refinedPayload = { url: targetUrl, assessment: refined, scannedAt: Date.now() };
      await chrome.storage.local.set({ [PENDING_LINK_SCAN_KEY]: refinedPayload }).catch(() => {});
      chrome.runtime.sendMessage({ type: 'LG_PENDING_LINK_SCAN', payload: refinedPayload }).catch(() => {});
    }
  })();
});

async function runDeepScanForActiveTab(): Promise<{
  state?: TabSecurityState;
  virusTotal?: Awaited<ReturnType<typeof scanWithVirusTotal>>;
  error?: string;
}> {
  const settings = await getSettings();
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs[0];
  if (!activeTab?.id || !isWebUrl(activeTab.url)) {
    return { error: 'Open a web page to run a Deep Scan.' };
  }
  await hydrateTabMemory(activeTab.id);
  const vt = await scanWithVirusTotal(activeTab.url, settings.virusTotalApiKey);
  if (!vt.error) {
    appendTabEvent(activeTab.id, {
      id: `vt-${Date.now()}`,
      type: 'virustotal_hit',
      title: vt.malicious > 0 ? `VirusTotal flagged (${vt.malicious})` : 'VirusTotal scan clean',
      detail: `${vt.malicious} malicious · ${vt.suspicious} suspicious · ${vt.harmless} clean.`,
      severity: vt.malicious > 0 ? 'high' : vt.suspicious > 0 ? 'warn' : 'info',
      timestamp: Date.now(),
    });
  }
  const updated = evaluateRisk({
    url: activeTab.url,
    settings,
    rdap: tabRdap.get(activeTab.id),
    pageReport: tabPageReports.get(activeTab.id),
    runtimeEvents: tabEvents.get(activeTab.id),
    virusTotal: vt,
  });
  const state: TabSecurityState = {
    tabId: activeTab.id,
    url: activeTab.url,
    assessment: updated,
    events: tabEvents.get(activeTab.id) ?? [],
    updatedAt: Date.now(),
  };
  await persistTabState(state);
  await updateBadge(activeTab.id, updated, settings.enabled);

  if (vt.error) {
    await notifyTabToast(activeTab.id, 'Deep Scan unavailable', vt.error, 'warn');
  } else {
    const title = vt.malicious > 0 ? `Deep Scan flagged (${vt.malicious})` : 'Deep Scan complete';
    const detail = `${vt.malicious} malicious · ${vt.suspicious} suspicious · ${vt.harmless} clean.`;
    await notifyTabToast(activeTab.id, title, detail, vt.malicious > 0 ? 'high' : vt.suspicious > 0 ? 'warn' : 'info');
    await pushNotification(settings, 'deepscan', `LinkGuard: ${title}`, detail);
  }

  return { state, virusTotal: vt };
}

async function openPopupOrFallbackTab(query?: string): Promise<boolean> {
  if (typeof chrome.action?.openPopup === 'function') {
    try {
      await chrome.action.openPopup();
      return true;
    } catch {
      // openPopup is unavailable on older Chrome or when no browser window is focused
    }
  }
  if (query) {
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL(`src/popup/popup.html${query}`) });
      return true;
    } catch {
      // ignore tab creation failures
    }
  }
  return false;
}

// ── Global Keyboard Shortcuts (chrome.commands) ───────────────────────────
chrome.commands?.onCommand?.addListener((command) => {
  (async () => {
    if (command === 'trigger-deep-scan') {
      await writeSessionValue(PENDING_COMMAND_KEY, { action: 'deep-scan', timestamp: Date.now() });
      // Invoke openPopup before awaiting the network scan so Chrome preserves the user gesture token.
      void openPopupOrFallbackTab();
      const result = await runDeepScanForActiveTab();
      await writeSessionValue(PENDING_COMMAND_KEY, {
        action: 'deep-scan-done',
        timestamp: Date.now(),
        notice: result.virusTotal?.error || result.error || 'VirusTotal Deep Scan updated',
      });
      chrome.runtime
        .sendMessage({
          type: 'LG_COMMAND_EVENT',
          action: 'deep-scan-done',
          state: result.state,
          virusTotal: result.virusTotal,
          error: result.error,
        })
        .catch(() => {});
      return;
    }

    if (command === 'open-rules') {
      await writeSessionValue(PENDING_COMMAND_KEY, { action: 'open-rules', timestamp: Date.now() });
      chrome.runtime
        .sendMessage({ type: 'LG_COMMAND_EVENT', action: 'open-rules' })
        .catch(() => {});
      await openPopupOrFallbackTab('?tab=rules');
    }
  })();
});

// ── Layer 1: Navigation Listeners ──────────────────────────────────────────
chrome.webNavigation.onBeforeNavigate.addListener(
  async (details) => {
    if (details.frameId !== 0 || !isWebUrl(details.url)) return;
    tabPageReports.delete(details.tabId);
    tabRdap.delete(details.tabId);
    tabEvents.set(details.tabId, []);
    await removeSessionKeys([
      `${TAB_PAGE_PREFIX}${details.tabId}`,
      `${TAB_RDAP_PREFIX}${details.tabId}`,
      `${TAB_EVENTS_PREFIX}${details.tabId}`,
    ]);
    await recomputeTab(details.tabId, details.url, { triggerRdap: true });
  },
  { url: [{ schemes: ['http', 'https'] }] }
);

chrome.webNavigation.onCommitted.addListener(
  async (details) => {
    if (details.frameId !== 0 || !isWebUrl(details.url)) return;
    const settings = await getSettings();
    await recomputeTab(details.tabId, details.url, {
      triggerRdap: true,
      triggerWarning: settings.enabled,
    });
    chrome.tabs
      .sendMessage(details.tabId, {
        type: 'LG_CONFIG',
        neutralizeClickjack: settings.neutralizeClickjack,
      })
      .catch(() => {});
  },
  { url: [{ schemes: ['http', 'https'] }] }
);

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStates.delete(tabId);
  tabPageReports.delete(tabId);
  tabRdap.delete(tabId);
  tabEvents.delete(tabId);
  lastSoundAtByTab.delete(tabId);
  void removeSessionKeys([
    `${TAB_STATE_PREFIX}${tabId}`,
    `${TAB_EVENTS_PREFIX}${tabId}`,
    `${TAB_PAGE_PREFIX}${tabId}`,
    `${TAB_RDAP_PREFIX}${tabId}`,
  ]);
  chrome.storage.local.remove(`${TAB_STATE_PREFIX}${tabId}`).catch(() => {});
});

// ── Layer 3: Download Guard ────────────────────────────────────────────────
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  suggest();
  (async () => {
    const settings = await getSettings();
    if (!settings.enabled) return;

    const inspection = inspectDownloadFilename(item.filename || item.url);
    if (!inspection.isRisky) return;

    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const targetTab = tabs[0];
    const eventType = inspection.isDoubleExtension ? 'download_double_ext' : 'download_risky';
    const title = inspection.isDoubleExtension
      ? 'Double-extension download paused'
      : 'Risky executable download flagged';
    const detail = inspection.reason ?? `File "${item.filename}" may be unsafe.`;

    if (inspection.isDoubleExtension) {
      chrome.downloads.pause(item.id).catch(() => {});
    }

    await pushNotification(settings, eventType, `LinkGuard: ${title}`, detail);
    void playThreatSound(
      settings,
      inspection.isDoubleExtension ? 'high' : 'caution',
      targetTab?.id ?? -1
    );

    if (targetTab?.id && isWebUrl(targetTab.url)) {
      appendTabEvent(targetTab.id, {
        id: `dl-${item.id}-${Date.now()}`,
        type: eventType,
        title,
        detail,
        severity: inspection.isDoubleExtension ? 'high' : 'warn',
        timestamp: Date.now(),
        evidence: item.filename.split(/[/\\]/).pop(),
      });
      await notifyTabToast(
        targetTab.id,
        title,
        detail,
        inspection.isDoubleExtension ? 'high' : 'warn'
      );
      await recomputeTab(targetTab.id, targetTab.url, { triggerWarning: inspection.isDoubleExtension });
    }
  })();
});

// ── Runtime Message Router ─────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  (async () => {
    switch (message.type) {
      case 'LG_GET_TAB_STATE': {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeTab = tabs[0];
        const settings = await getSettings();
        if (!activeTab?.id || !isWebUrl(activeTab.url)) {
          sendResponse({ state: null, settings, isInternalPage: true });
          return;
        }
        await hydrateTabMemory(activeTab.id);
        let state = tabStates.get(activeTab.id);
        if (!state || state.url !== activeTab.url) {
          state = await recomputeTab(activeTab.id, activeTab.url, { triggerRdap: true });
        }
        sendResponse({ state, settings, isInternalPage: false });
        return;
      }

      case 'LG_PAGE_SCAN': {
        const tabId = sender.tab?.id;
        const url = sender.tab?.url;
        if (!tabId || !isWebUrl(url) || !message.report) {
          sendResponse({ ok: false });
          return;
        }
        await hydrateTabMemory(tabId);
        const report = message.report as PageScanReport;
        const prev = tabPageReports.get(tabId);
        tabPageReports.set(tabId, report);
        void writeSessionValue(`${TAB_PAGE_PREFIX}${tabId}`, report);

        if (report.clickjackOverlays.length > 0 && (!prev || prev.clickjackOverlays.length === 0)) {
          const settings = await getSettings();
          const title = report.clickjackOverlays[0].neutralized
            ? 'Clickjack overlay neutralized'
            : 'Clickjack overlay detected';
          const detail = `Blocked ${report.clickjackOverlays.length} invisible overlay covering the page.`;
          appendTabEvent(tabId, {
            id: `cj-${Date.now()}`,
            type: 'clickjack_neutralized',
            title,
            detail,
            severity: 'high',
            timestamp: Date.now(),
          });
          await notifyTabToast(tabId, title, detail, 'high');
          await pushNotification(settings, 'clickjack', `LinkGuard: ${title}`, detail);
          void playThreatSound(settings, 'high', tabId);
        }

        const nextBitbCount = report.bitbAlerts?.length ?? 0;
        const prevBitbCount = prev?.bitbAlerts?.length ?? 0;
        if (nextBitbCount > 0 && prevBitbCount === 0) {
          const settings = await getSettings();
          const alert = report.bitbAlerts![0];
          const title = alert.claimedBrand
            ? `Fake ${alert.claimedBrand} popup caught (BitB)`
            : 'Fake browser popup caught (BitB)';
          appendTabEvent(tabId, {
            id: `bitb-${Date.now()}`,
            type: 'bitb_detected',
            title,
            detail: alert.reason,
            severity: 'high',
            timestamp: Date.now(),
            evidence: alert.fakeUrl,
          });
          await notifyTabToast(tabId, title, alert.reason, 'high');
          await pushNotification(settings, 'bitb', `LinkGuard: ${title}`, alert.reason);
          void playThreatSound(settings, 'high', tabId);
        }

        const state = await recomputeTab(tabId, url, { triggerWarning: true });
        sendResponse({ ok: true, score: state.assessment.score });
        return;
      }

      case 'LG_PAGEGUARD_EVENT': {
        const tabId = sender.tab?.id;
        const url = sender.tab?.url;
        if (!tabId || !isWebUrl(url) || !message.event) {
          sendResponse({ ok: false });
          return;
        }
        const settings = await getSettings();
        if (!settings.enabled) {
          sendResponse({ ok: false });
          return;
        }

        const isClipboard = message.event.kind === 'clipboard_hijack';
        const title = isClipboard
          ? 'Clipboard hijack attempt caught'
          : 'Suspicious notification prompt';
        const detail = String(message.event.detail || '');
        const severity = isClipboard ? 'high' : 'warn';

        appendTabEvent(tabId, {
          id: `pg-${Date.now()}`,
          type: isClipboard ? 'clipboard_hijack' : 'notification_prompt',
          title,
          detail,
          severity,
          timestamp: Date.now(),
          evidence: message.event.evidence,
        });

        await notifyTabToast(tabId, title, detail, severity);
        await pushNotification(settings, message.event.kind, `LinkGuard: ${title}`, detail);
        if (isClipboard) {
          void playThreatSound(settings, 'high', tabId);
        }
        await recomputeTab(tabId, url, { triggerWarning: isClipboard });
        sendResponse({ ok: true });
        return;
      }

      case 'LG_OPEN_SIDE_PANEL': {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tabId = message.tabId ?? sender.tab?.id ?? tabs[0]?.id;
        if (tabId && typeof chrome.sidePanel?.open === 'function') {
          try {
            await chrome.sidePanel.open({ tabId });
            sendResponse({ ok: true });
            return;
          } catch {
            sendResponse({ ok: false });
            return;
          }
        }
        sendResponse({ ok: false });
        return;
      }

      case 'LG_UPDATE_SETTINGS': {
        const next = await saveSettings(message.settings ?? {});
        await syncBlockListRules(next.blockList);
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeTab = tabs[0];
        let state: TabSecurityState | null = null;
        if (activeTab?.id && isWebUrl(activeTab.url)) {
          state = await recomputeTab(activeTab.id, activeTab.url, { forceRefresh: true });
        }
        sendResponse({ settings: next, state });
        return;
      }

      case 'LG_TRUST_DOMAIN': {
        const domain = normalizeDomainEntry(String(message.domain || ''));
        if (!domain) {
          sendResponse({ ok: false });
          return;
        }
        const current = await getSettings();
        const allowList = Array.from(new Set([...current.allowList, domain]));
        const blockList = current.blockList.filter((d) => normalizeDomainEntry(d) !== domain);
        const next = await saveSettings({ allowList, blockList });
        await syncBlockListRules(next.blockList);

        const tabId = sender.tab?.id ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
        const url = message.url ?? sender.tab?.url ?? (tabId ? (await chrome.tabs.get(tabId)).url : undefined);
        let state: TabSecurityState | null = null;
        if (tabId && isWebUrl(url)) {
          appendTabEvent(tabId, {
            id: `trust-${Date.now()}`,
            type: 'site_trusted',
            title: 'Domain added to Allow List',
            detail: `Alerts muted for ${domain}.`,
            severity: 'info',
            timestamp: Date.now(),
          });
          state = await recomputeTab(tabId, url);
          chrome.tabs.sendMessage(tabId, { type: 'LG_DISMISS_MODAL' }).catch(() => {});
        }
        sendResponse({ ok: true, settings: next, state });
        return;
      }

      case 'LG_BLOCK_DOMAIN': {
        const domain = normalizeDomainEntry(String(message.domain || ''));
        if (!domain) {
          sendResponse({ ok: false });
          return;
        }
        const current = await getSettings();
        const blockList = Array.from(new Set([...current.blockList, domain]));
        const allowList = current.allowList.filter((d) => normalizeDomainEntry(d) !== domain);
        const next = await saveSettings({ allowList, blockList });
        await syncBlockListRules(next.blockList);

        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeTab = tabs[0];
        let state: TabSecurityState | null = null;
        if (activeTab?.id && isWebUrl(activeTab.url)) {
          appendTabEvent(activeTab.id, {
            id: `block-${Date.now()}`,
            type: 'site_blocked',
            title: 'Domain added to Block List',
            detail: `${domain} will now be blocked automatically.`,
            severity: 'high',
            timestamp: Date.now(),
          });
          state = await recomputeTab(activeTab.id, activeTab.url, { triggerWarning: true });
        }
        sendResponse({ ok: true, settings: next, state });
        return;
      }

      case 'LG_RUN_DEEP_SCAN': {
        const result = await runDeepScanForActiveTab();
        sendResponse(result);
        return;
      }

      case 'LG_CLEAR_CACHE': {
        await clearAssessmentCache();
        sendResponse({ ok: true });
        return;
      }

      case 'LG_RESCAN_TAB': {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeTab = tabs[0];
        if (activeTab?.id && isWebUrl(activeTab.url)) {
          chrome.tabs.sendMessage(activeTab.id, { type: 'LG_REQUEST_RESCAN' }).catch(() => {});
          const state = await recomputeTab(activeTab.id, activeTab.url, { triggerRdap: true });
          sendResponse({ state });
          return;
        }
        sendResponse({ state: null });
        return;
      }

      case 'LG_SYNC_ACCOUNT': {
        const senderUrl =
          (sender as chrome.runtime.MessageSender & { origin?: string }).origin ||
          sender.tab?.url ||
          sender.url;
        if (!isTrustedWebAppOrigin(senderUrl)) {
          sendResponse({ ok: false });
          return;
        }

        if (!message.account || typeof message.account !== 'object') {
          await saveExtensionAccount(null);
          await saveExtensionToken(null);
          sendResponse({ ok: true, signedIn: false });
          return;
        }

        const raw = message.account as Record<string, unknown>;
        const sanitizedPhoto =
          typeof raw.photoURL === 'string' && /^https:\/\//i.test(raw.photoURL)
            ? raw.photoURL.slice(0, 512)
            : null;
        const account: ExtensionAccountProfile = {
          displayName: typeof raw.displayName === 'string' ? raw.displayName.slice(0, 80) : null,
          email: typeof raw.email === 'string' ? raw.email.slice(0, 160) : null,
          photoURL: sanitizedPhoto,
          totalScans:
            typeof raw.totalScans === 'number' && Number.isFinite(raw.totalScans)
              ? Math.max(0, Math.floor(raw.totalScans))
              : undefined,
          rulesCount:
            typeof raw.rulesCount === 'number' && Number.isFinite(raw.rulesCount)
              ? Math.max(0, Math.floor(raw.rulesCount))
              : undefined,
          hasProAccess: Boolean(raw.hasProAccess),
          syncedAt: Date.now(),
        };
        await saveExtensionAccount(account);
        if (message.extensionToken === null) {
          await saveExtensionToken(null);
        } else if (isValidExtensionToken(message.extensionToken)) {
          await saveExtensionToken(message.extensionToken);
        }

        if (message.settings && typeof message.settings === 'object') {
          const s = message.settings as Record<string, unknown>;
          const safePartial: Partial<LinkGuardSettings> = {};
          if (typeof s.enabled === 'boolean') safePartial.enabled = s.enabled;
          if (s.sensitivity === 'relaxed' || s.sensitivity === 'balanced' || s.sensitivity === 'strict') {
            safePartial.sensitivity = s.sensitivity;
          }
          if (typeof s.rdapLookupEnabled === 'boolean') safePartial.rdapLookupEnabled = s.rdapLookupEnabled;
          if (typeof s.neutralizeClickjack === 'boolean') safePartial.neutralizeClickjack = s.neutralizeClickjack;
          if (typeof s.notificationsEnabled === 'boolean') safePartial.notificationsEnabled = s.notificationsEnabled;
          if (typeof s.autoBlockHighRisk === 'boolean') safePartial.autoBlockHighRisk = s.autoBlockHighRisk;
          if (s.theme === 'light' || s.theme === 'dark' || s.theme === 'system') safePartial.theme = s.theme;

          const sanitizeList = (list: unknown): string[] | undefined => {
            if (!Array.isArray(list)) return undefined;
            const out: string[] = [];
            for (const item of list) {
              if (typeof item !== 'string') continue;
              const check = validateDomainPattern(item);
              if (check.valid && !out.includes(check.normalized)) {
                out.push(check.normalized);
              }
              if (out.length >= 50) break;
            }
            return out;
          };

          const allowList = sanitizeList(s.allowList);
          const blockList = sanitizeList(s.blockList);
          if (allowList) safePartial.allowList = allowList;
          if (blockList) safePartial.blockList = blockList;

          if (Object.keys(safePartial).length > 0) {
            const next = await saveSettings(safePartial);
            if (blockList) {
              await syncBlockListRules(next.blockList);
            }
          }
        }

        sendResponse({ ok: true, signedIn: true });
        return;
      }

      case 'LG_SIGN_OUT_ACCOUNT': {
        await saveExtensionAccount(null);
        await saveExtensionToken(null);
        sendResponse({ ok: true });
        return;
      }

      default:
        sendResponse({ ok: false });
    }
  })();

  return true; // keep message channel open for async response
});
