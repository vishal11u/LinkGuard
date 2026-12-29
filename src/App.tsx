import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  Bell,
  Check,
  Clipboard,
  Copy,
  Download,
  Globe,
  Keyboard,
  Lock,
  LogOut,
  Moon,
  MousePointerClick,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  LinkGuardSettings,
  PageScanReport,
  RdapInfo,
  RiskAssessment,
  RuntimeEvent,
} from './types/linkguard';
import { AiMessageScanResult, AiSiteBrief } from './types/ai';
import { evaluateRisk, inspectDownloadFilename, normalizeDomainEntry } from './engine/riskEngine';
import {
  LINKGUARD_SHORTCUTS,
  formatShortcutKeys,
  isEditableTarget,
  matchLinkGuardShortcut,
} from './engine/shortcuts';
import {
  clearAssessmentCache,
  fetchRdapDomainAge,
  getSettings,
  saveSettings,
  scanWithVirusTotal,
} from './engine/storage';
import { getRiskHeatmapData } from './engine/riskHistory';
import { EXTENSION_FILE_TREE, TEST_SCENARIOS, TestScenario } from './data/scenarios';
import { PixelAccentStrip, PixelScore, PixelShieldMark } from './components/PixelAssets';
import { PopupApp } from './popup/PopupApp';
import { WarningView } from './warning/WarningView';
import { MessageScanner } from './components/MessageScanner';
import { AuthGateModal } from './components/AuthGateModal';
import { HistoryLogsView } from './components/HistoryLogsView';
import { HowToUseView } from './components/HowToUseView';
import { DomainRulesManager } from './components/DomainRulesManager';
import { AboutUsView } from './components/AboutUsView';
import { PrivacyPolicyView } from './components/PrivacyPolicyView';
import { TermsView } from './components/TermsView';
import { NotFoundView } from './components/NotFoundView';
import { useAuth } from './context/AuthContext';
import {
  ActiveFilters,
  DEFAULT_ACTIVE_FILTERS,
  NewScanHistoryInput,
  NewUserLogInput,
  ScanHistoryRecord,
  UserLogRecord,
  clearUserSubcollection,
  deleteScanHistoryEntry,
  deleteUserLogEntry,
  fetchScanHistory,
  fetchUserLogs,
  loadOrCreateUserProfile,
  recordCloudLog,
  recordCloudScan,
  saveUserFilters,
  saveUserLists,
  saveUserPreferences,
  setTotalScanCount,
  upsertCloudHeatmapBucket,
} from './firebase/userStore';

type ActiveTab = 'popup' | 'scam' | 'rules' | 'history' | 'warning' | 'setup' | 'guide';

const TAB_ROUTES: Record<ActiveTab, string> = {
  popup: '/',
  scam: '/scam-check',
  rules: '/rules',
  history: '/history',
  warning: '/warning',
  setup: '/setup',
  guide: '/how-to-use',
};

const WORKBENCH_PATHS = new Set(['/', '/scam-check', '/rules', '/history', '/warning']);

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    user,
    authReady,
    remainingFreeUses,
    freeLimit,
    openLoginModal,
    requireQuota,
    signOutUser,
  } = useAuth();

  const [settings, setSettings] = useState<LinkGuardSettings>(DEFAULT_SETTINGS);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [location.pathname]);

  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudScanHistory, setCloudScanHistory] = useState<ScanHistoryRecord[]>([]);
  const [cloudLogs, setCloudLogs] = useState<UserLogRecord[]>([]);
  const [cloudTotalScans, setCloudTotalScans] = useState(0);
  const [activeFilters, setActiveFilters] = useState<ActiveFilters>(DEFAULT_ACTIVE_FILTERS);

  const initialScenario = TEST_SCENARIOS[0];
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(initialScenario.id);
  const [urlInput, setUrlInput] = useState(initialScenario.url);
  const [rdap, setRdap] = useState<RdapInfo | undefined>(initialScenario.rdap);
  const [pageReport, setPageReport] = useState<PageScanReport | undefined>(initialScenario.pageReport);
  const [events, setEvents] = useState<RuntimeEvent[]>(initialScenario.runtimeEvents ?? []);
  const [downloadTestName, setDownloadTestName] = useState('movie.mp4.exe');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [rdapLoading, setRdapLoading] = useState(false);
  const [deepScanTrigger, setDeepScanTrigger] = useState(0);
  const [shortcutToast, setShortcutToast] = useState<string | null>(null);
  const [popupHighlight, setPopupHighlight] = useState(false);
  const [lastTrapId, setLastTrapId] = useState<string | null>(null);
  const popupContainerRef = useRef<HTMLDivElement | null>(null);
  const shortcutToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSpotlightMove = (event: React.PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    event.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
    event.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
  };

  const showShortcutToast = (message: string) => {
    setShortcutToast(message);
    if (shortcutToastTimerRef.current) clearTimeout(shortcutToastTimerRef.current);
    shortcutToastTimerRef.current = setTimeout(() => setShortcutToast(null), 2400);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const action = matchLinkGuardShortcut(event);
      if (!action) return;
      event.preventDefault();

      const meta = LINKGUARD_SHORTCUTS.find((s) => s.id === action);
      const keysLabel = meta ? formatShortcutKeys(meta) : '';

      if (action === 'open-popup') {
        navigate('/');
        setPopupHighlight(true);
        setTimeout(() => {
          popupContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 60);
        setTimeout(() => setPopupHighlight(false), 1100);
        showShortcutToast(`Popup focused (${keysLabel})`);
        return;
      }

      if (action === 'trigger-deep-scan') {
        navigate('/');
        setPopupHighlight(true);
        setTimeout(() => {
          popupContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 60);
        setTimeout(() => setPopupHighlight(false), 1100);
        setDeepScanTrigger((n) => n + 1);
        showShortcutToast(`Deep Scan triggered (${keysLabel})`);
        return;
      }

      if (action === 'open-rules') {
        navigate('/rules');
        showShortcutToast(`Opened Rules (${keysLabel})`);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (shortcutToastTimerRef.current) clearTimeout(shortcutToastTimerRef.current);
    };
  }, [navigate]);

  useEffect(() => {
    getSettings().then((s) => {
      setSettings(s);
      const isDark = s.theme === 'dark';
      setDarkMode(isDark);
      document.documentElement.classList.toggle('dark', isDark);
    });
  }, []);

  // Load user's cloud profile, preferences, filters, history & logs after Firebase Auth settles
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setCloudScanHistory([]);
      setCloudLogs([]);
      setCloudTotalScans(0);
      return;
    }

    let cancelled = false;
    setCloudLoading(true);

    (async () => {
      try {
        const local = await getSettings();
        const profile = await loadOrCreateUserProfile(user, local, activeFilters);
        if (cancelled) return;

        const mergedSettings: LinkGuardSettings = {
          ...local,
          enabled: profile.protectionEnabled,
          theme: profile.theme,
          sensitivity: profile.sensitivity,
          rdapLookupEnabled: profile.rdapLookupEnabled,
          neutralizeClickjack: profile.neutralizeClickjack,
          notificationsEnabled: profile.notificationsEnabled,
          autoBlockHighRisk: profile.autoBlockHighRisk,
          allowList: profile.allowList,
          blockList: profile.blockList,
        };
        setSettings(mergedSettings);
        await saveSettings(mergedSettings);
        const isDark = profile.theme === 'dark';
        setDarkMode(isDark);
        document.documentElement.classList.toggle('dark', isDark);
        setCloudTotalScans(profile.totalScans ?? 0);

        if (profile.activeFilters) {
          setActiveFilters(profile.activeFilters);
          const match = TEST_SCENARIOS.find((s) => s.id === profile.activeFilters.scenarioId);
          if (match) {
            setSelectedScenarioId(match.id);
            setUrlInput(match.url);
            setRdap(match.rdap);
            setPageReport(match.pageReport);
            setEvents(match.runtimeEvents ?? []);
          }
        }

        const [historyRows, logRows] = await Promise.all([
          fetchScanHistory(user.uid, 60),
          fetchUserLogs(user.uid, 80),
        ]);
        if (cancelled) return;
        setCloudScanHistory(historyRows);
        setCloudLogs(logRows);
      } catch (err) {
        console.error('Failed to sync cloud profile:', err);
      } finally {
        if (!cancelled) setCloudLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid]);

  const persistScan = async (entry: NewScanHistoryInput) => {
    if (!user) return;
    try {
      const saved = await recordCloudScan(user.uid, entry);
      setCloudScanHistory((prev) => [saved, ...prev].slice(0, 100));
      const nextCount = cloudTotalScans + 1;
      setCloudTotalScans(nextCount);
      await setTotalScanCount(user.uid, nextCount);
      const buckets = await getRiskHeatmapData();
      const current = buckets.find((b) => b.isCurrentSlot);
      if (current) {
        await upsertCloudHeatmapBucket(user.uid, current);
      }
    } catch (err) {
      console.error('Failed to save scan history:', err);
    }
  };

  const persistLog = async (entry: NewUserLogInput) => {
    if (!user) return;
    try {
      const saved = await recordCloudLog(user.uid, entry);
      setCloudLogs((prev) => [saved, ...prev].slice(0, 100));
    } catch (err) {
      console.error('Failed to save user log:', err);
    }
  };

  const handleFiltersChange = async (partial: Partial<ActiveFilters>) => {
    const next: ActiveFilters = { ...activeFilters, ...partial };
    setActiveFilters(next);
    if (user) {
      try {
        await saveUserFilters(user.uid, next);
      } catch (err) {
        console.error('Failed to save filters:', err);
      }
    }
  };

  const handleSettingsChange = async (partial: Partial<LinkGuardSettings>) => {
    const next = await saveSettings(partial);
    setSettings(next);
    if (partial.theme) {
      const isDark = partial.theme === 'dark';
      setDarkMode(isDark);
      document.documentElement.classList.toggle('dark', isDark);
    }
    if (user) {
      try {
        const listChanged = 'allowList' in partial || 'blockList' in partial;
        const prefChanged =
          'enabled' in partial ||
          'theme' in partial ||
          'sensitivity' in partial ||
          'rdapLookupEnabled' in partial ||
          'neutralizeClickjack' in partial ||
          'notificationsEnabled' in partial ||
          'autoBlockHighRisk' in partial;
        if (prefChanged) await saveUserPreferences(user.uid, next);
        if (listChanged) await saveUserLists(user.uid, next.allowList, next.blockList);
      } catch (err) {
        console.error('Failed to sync settings:', err);
      }
    }
  };

  const toggleTheme = () => {
    handleSettingsChange({ theme: darkMode ? 'light' : 'dark' });
  };

  const assessment = useMemo(
    () =>
      evaluateRisk({
        url: urlInput,
        settings,
        rdap,
        pageReport,
        runtimeEvents: events,
      }),
    [urlInput, settings, rdap, pageReport, events]
  );

  const downloadInspection = useMemo(
    () => inspectDownloadFilename(downloadTestName),
    [downloadTestName]
  );

  const applyScenario = (scenario: TestScenario) => {
    setSelectedScenarioId(scenario.id);
    setUrlInput(scenario.url);
    setRdap(scenario.rdap);
    setPageReport(scenario.pageReport);
    setEvents(scenario.runtimeEvents ?? []);
    if (user) {
      void handleFiltersChange({ scenarioId: scenario.id });
    }
  };

  const handleCustomUrlAnalyze = async (raw: string) => {
    if (!(await requireQuota('run unlimited URL scans', 'url_scan'))) return;
    setSelectedScenarioId('');
    setUrlInput(raw);
    setPageReport(undefined);
    setEvents([]);
    setRdap(undefined);

    const previewInfo = evaluateRisk({ url: raw, settings });
    let finalAssessment = previewInfo;

    if (settings.rdapLookupEnabled && !previewInfo.domainInfo.isIpAddress && previewInfo.rootDomain.includes('.')) {
      setRdapLoading(true);
      try {
        const result = await fetchRdapDomainAge(previewInfo.rootDomain);
        setRdap(result);
        finalAssessment = evaluateRisk({ url: raw, settings, rdap: result });
      } finally {
        setRdapLoading(false);
      }
    }

    const topSig = finalAssessment.signals[0];
    const topCategory: NewScanHistoryInput['topCategory'] =
      finalAssessment.score < 30
        ? 'SAFE'
        : topSig?.layer === 3
        ? 'FILE'
        : topSig?.layer === 2
        ? 'DOM'
        : 'URL';

    void persistScan({
      url: finalAssessment.url,
      rootDomain: finalAssessment.rootDomain,
      decodedHostname: finalAssessment.domainInfo.decodedHostname,
      score: finalAssessment.score,
      level: finalAssessment.level,
      topCategory,
      source: 'url',
      summary: finalAssessment.signals[0]?.title ?? 'No phishing or lookalike risks detected.',
      signalTitles: finalAssessment.signals.slice(0, 10).map((s) => s.title),
    });
    void persistLog({
      type: 'url_scan',
      title: `Scanned ${finalAssessment.rootDomain}`,
      detail: `Risk score ${finalAssessment.score}/100 (${finalAssessment.level}).`,
      severity:
        finalAssessment.level === 'high'
          ? 'high'
          : finalAssessment.level === 'caution'
          ? 'warn'
          : 'info',
      domain: finalAssessment.rootDomain,
      evidence: finalAssessment.url.slice(0, 280),
    });
  };

  const triggerEvent = (
    kind: 'clipboard' | 'notification' | 'clickjack' | 'double_ext' | 'password_form'
  ) => {
    const now = Date.now();
    if (kind === 'clipboard') {
      const ev: RuntimeEvent = {
        id: `ev-${now}`,
        type: 'clipboard_hijack',
        title: 'Clipboard hijack attempt caught',
        detail: 'Detected PowerShell command injection written to clipboard without user click.',
        severity: 'high',
        timestamp: now,
        evidence: 'powershell -w hidden -enc ...',
      };
      setEvents((prev) => [ev, ...prev]);
      void persistLog({
        type: ev.type,
        title: ev.title,
        detail: ev.detail,
        severity: ev.severity,
        domain: assessment.rootDomain,
        evidence: ev.evidence,
      });
      return;
    }
    if (kind === 'notification') {
      const ev: RuntimeEvent = {
        id: `ev-${now}`,
        type: 'notification_prompt',
        title: 'Suspicious notification prompt',
        detail: 'Site requested push notification permission immediately on page load.',
        severity: 'warn',
        timestamp: now,
        evidence: 'Notification.requestPermission()',
      };
      setEvents((prev) => [ev, ...prev]);
      void persistLog({
        type: ev.type,
        title: ev.title,
        detail: ev.detail,
        severity: ev.severity,
        domain: assessment.rootDomain,
        evidence: ev.evidence,
      });
      return;
    }
    if (kind === 'clickjack') {
      setPageReport((prev) => ({
        url: urlInput,
        title: prev?.title ?? 'Streaming Player',
        passwordFieldCount: prev?.passwordFieldCount ?? 0,
        otpFieldCount: prev?.otpFieldCount ?? 0,
        cardFieldCount: prev?.cardFieldCount ?? 0,
        crossDomainForms: prev?.crossDomainForms ?? [],
        titleBrandMismatch: prev?.titleBrandMismatch,
        scarewareMatches: prev?.scarewareMatches ?? [],
        clickjackOverlays: [
          {
            widthPct: 95,
            heightPct: 88,
            zIndex: 99999,
            opacity: 0,
            neutralized: settings.neutralizeClickjack,
          },
        ],
        scannedAt: now,
      }));
      const ev: RuntimeEvent = {
        id: `ev-${now}`,
        type: 'clickjack_neutralized',
        title: settings.neutralizeClickjack
          ? 'Clickjack overlay neutralized'
          : 'Clickjack overlay detected',
        detail: 'Invisible 95%×88% fixed div (z-index 99999) found covering page controls.',
        severity: 'high',
        timestamp: now,
      };
      setEvents((prev) => [ev, ...prev]);
      void persistLog({
        type: ev.type,
        title: ev.title,
        detail: ev.detail,
        severity: ev.severity,
        domain: assessment.rootDomain,
      });
      return;
    }
    if (kind === 'double_ext') {
      const check = inspectDownloadFilename(downloadTestName || 'movie.mp4.exe');
      const ev: RuntimeEvent = {
        id: `ev-${now}`,
        type: check.isDoubleExtension ? 'download_double_ext' : 'download_risky',
        title: check.isDoubleExtension
          ? 'Double-extension download paused'
          : 'Risky executable download flagged',
        detail: check.reason ?? `Inspected "${downloadTestName}".`,
        severity: check.isDoubleExtension ? 'high' : 'warn',
        timestamp: now,
        evidence: downloadTestName,
      };
      setEvents((prev) => [ev, ...prev]);
      void persistLog({
        type: ev.type,
        title: ev.title,
        detail: ev.detail,
        severity: ev.severity,
        domain: assessment.rootDomain,
        evidence: ev.evidence,
      });
      return;
    }
    if (kind === 'password_form') {
      setPageReport((prev) => ({
        url: urlInput,
        title: prev?.title ?? 'Verify Account',
        passwordFieldCount: (prev?.passwordFieldCount ?? 0) + 1,
        otpFieldCount: (prev?.otpFieldCount ?? 0) + 1,
        cardFieldCount: prev?.cardFieldCount ?? 0,
        crossDomainForms: [
          {
            action: 'https://harvest-endpoint.xyz/auth',
            actionRootDomain: 'harvest-endpoint.xyz',
            hasSensitiveInput: true,
          },
        ],
        titleBrandMismatch: prev?.titleBrandMismatch,
        scarewareMatches: prev?.scarewareMatches ?? [],
        clickjackOverlays: prev?.clickjackOverlays ?? [],
        scannedAt: now,
      }));
      void persistLog({
        type: 'form_hijack',
        title: 'Cross-domain credential form detected',
        detail: 'Sensitive password/OTP form submits data to harvest-endpoint.xyz.',
        severity: 'high',
        domain: assessment.rootDomain,
        evidence: 'https://harvest-endpoint.xyz/auth',
      });
    }
  };

  const handleTrust = (domain: string) => {
    const clean = normalizeDomainEntry(domain);
    const allowList = Array.from(new Set([...settings.allowList, clean]));
    const blockList = settings.blockList.filter((d) => d !== clean);
    handleSettingsChange({ allowList, blockList });
    const ev: RuntimeEvent = {
      id: `trust-${Date.now()}`,
      type: 'site_trusted',
      title: 'Domain added to Allow List',
      detail: `Alerts muted for ${clean}.`,
      severity: 'info',
      timestamp: Date.now(),
    };
    setEvents((prev) => [ev, ...prev]);
    void persistLog({
      type: ev.type,
      title: ev.title,
      detail: ev.detail,
      severity: ev.severity,
      domain: clean,
    });
  };

  const handleBlock = (domain: string) => {
    const clean = normalizeDomainEntry(domain);
    const blockList = Array.from(new Set([...settings.blockList, clean]));
    const allowList = settings.allowList.filter((d) => d !== clean);
    handleSettingsChange({ allowList, blockList });
    const ev: RuntimeEvent = {
      id: `block-${Date.now()}`,
      type: 'site_blocked',
      title: 'Domain added to Block List',
      detail: `${clean} will now redirect to the warning screen.`,
      severity: 'high',
      timestamp: Date.now(),
    };
    setEvents((prev) => [ev, ...prev]);
    void persistLog({
      type: ev.type,
      title: ev.title,
      detail: ev.detail,
      severity: ev.severity,
      domain: clean,
    });
  };

  const handleDeepScan = async (): Promise<string | null> => {
    const res = await scanWithVirusTotal(assessment.url, settings.virusTotalApiKey);
    if (res.error) return res.error;
    const ev: RuntimeEvent = {
      id: `vt-${Date.now()}`,
      type: 'virustotal_hit',
      title: res.malicious > 0 ? `VirusTotal flagged (${res.malicious})` : 'VirusTotal scan clean',
      detail: `${res.malicious} malicious · ${res.suspicious} suspicious · ${res.harmless} clean.`,
      severity: res.malicious > 0 ? 'high' : res.suspicious > 0 ? 'warn' : 'info',
      timestamp: Date.now(),
    };
    setEvents((prev) => [ev, ...prev]);
    void persistScan({
      url: assessment.url,
      rootDomain: assessment.rootDomain,
      decodedHostname: assessment.domainInfo.decodedHostname,
      score: assessment.score,
      level: assessment.level,
      topCategory: assessment.score < 30 ? 'SAFE' : 'URL',
      source: 'deep_scan',
      summary: ev.detail,
      signalTitles: assessment.signals.slice(0, 10).map((s) => s.title),
    });
    void persistLog({
      type: ev.type,
      title: ev.title,
      detail: ev.detail,
      severity: ev.severity,
      domain: assessment.rootDomain,
    });
    return 'VirusTotal Deep Scan updated';
  };

  const handleAiBriefSaved = (target: RiskAssessment, brief: AiSiteBrief) => {
    void persistScan({
      url: target.url,
      rootDomain: target.rootDomain,
      decodedHostname: target.domainInfo.decodedHostname,
      score: target.score,
      level: target.level,
      topCategory: 'AI',
      source: 'ai_brief',
      summary: `${brief.headline} — ${brief.recommendedAction}`.slice(0, 400),
      signalTitles: target.signals.slice(0, 10).map((s) => s.title),
    });
    void persistLog({
      type: 'ai_brief',
      title: `AI site brief: ${target.rootDomain}`,
      detail: brief.headline,
      severity: target.level === 'high' ? 'high' : target.level === 'caution' ? 'warn' : 'info',
      domain: target.rootDomain,
    });
  };

  const handleMessageScanSaved = (msgText: string, result: AiMessageScanResult) => {
    const level =
      result.verdict === 'likely_scam'
        ? 'high'
        : result.verdict === 'suspicious'
        ? 'caution'
        : 'safe';
    void persistScan({
      url: msgText.slice(0, 600),
      rootDomain: 'AI Message Check',
      decodedHostname: 'sms-email-inspector',
      score: result.riskScore,
      level,
      topCategory: 'AI',
      source: 'message',
      summary: `${result.headline} — ${result.safeNextStep}`.slice(0, 400),
      signalTitles: result.tacticsDetected.slice(0, 10),
    });
    void persistLog({
      type: 'ai_message_scan',
      title: `Message check: ${result.headline}`,
      detail: result.summary,
      severity: level === 'high' ? 'high' : level === 'caution' ? 'warn' : 'info',
      domain: 'message-scanner',
      evidence: msgText.slice(0, 280),
    });
  };

  const handleDeleteScan = async (scanId: string) => {
    if (!user) return;
    setCloudScanHistory((prev) => prev.filter((s) => s.id !== scanId));
    await deleteScanHistoryEntry(user.uid, scanId);
  };

  const handleDeleteLog = async (logId: string) => {
    if (!user) return;
    setCloudLogs((prev) => prev.filter((l) => l.id !== logId));
    await deleteUserLogEntry(user.uid, logId);
  };

  const handleClearScans = async () => {
    if (!user) return;
    setCloudScanHistory([]);
    await clearUserSubcollection(user.uid, 'scanHistory');
  };

  const handleClearLogs = async () => {
    if (!user) return;
    setCloudLogs([]);
    await clearUserSubcollection(user.uid, 'logs');
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedCmd(key);
    setTimeout(() => setCopiedCmd(null), 1600);
  };

  const navigateToTab = (tab: ActiveTab) => {
    navigate(TAB_ROUTES[tab]);
  };

  const showWorkbenchHero = WORKBENCH_PATHS.has(location.pathname);

  const badge = !settings.enabled
    ? { text: 'OFF', bg: 'bg-slate-200 text-slate-900 border-slate-400', pixel: '#64748B' }
    : assessment.score >= 70
    ? { text: '✕', bg: 'bg-rose-500 text-white border-rose-600', pixel: '#E11D48' }
    : assessment.score >= 30
    ? { text: '!', bg: 'bg-amber-400 text-slate-950 border-amber-500', pixel: '#D97706' }
    : { text: 'OK', bg: 'bg-emerald-500 text-slate-950 border-emerald-600', pixel: '#059669' };

  const riskBarColor = !settings.enabled
    ? 'bg-slate-400'
    : assessment.score >= 70
    ? 'bg-rose-500'
    : assessment.score >= 30
    ? 'bg-amber-400'
    : 'bg-emerald-500';

  const popupAura = !settings.enabled
    ? ''
    : assessment.score >= 70
    ? 'shadow-[0_0_48px_-14px_rgba(244,63,94,0.42)]'
    : assessment.score >= 30
    ? 'shadow-[0_0_48px_-14px_rgba(245,158,11,0.36)]'
    : 'shadow-[0_0_48px_-14px_rgba(16,185,129,0.32)]';

  return (
    <div className="min-h-screen lg-grid-bg text-slate-950 dark:text-slate-50 flex flex-col overflow-x-clip">
      {/* Subtle drifting ambient backdrop orbs (compositor-only, reduced-motion safe) */}
      <div
        aria-hidden="true"
        className="lg-ambient-orb -top-28 -left-24 h-[380px] w-[380px] bg-sky-400/20 dark:bg-sky-500/15"
      />
      <div
        aria-hidden="true"
        className="lg-ambient-orb lg-ambient-orb-2 top-[34%] -right-28 h-[420px] w-[420px] bg-indigo-400/20 dark:bg-indigo-500/18"
      />

      {/* Top Bar: 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-white/85 dark:bg-[#0B1120]/85 backdrop-blur-md border-b border-slate-950/15 dark:border-white/15 transition-colors duration-200">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0"
          >
            <PixelShieldMark size={22} />
            LinkGuard
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600 dark:text-slate-400">
            {(
              [
                { to: '/', label: 'Live Popup', end: true },
                { to: '/scam-check', label: 'Scam Check', end: false },
                {
                  to: '/rules',
                  label:
                    settings.blockList.length + settings.allowList.length > 0
                      ? `Rules (${settings.blockList.length + settings.allowList.length})`
                      : 'Rules',
                  end: false,
                },
                { to: '/history', label: user ? `History (${cloudScanHistory.length})` : 'History', end: false },
                { to: '/warning', label: 'Warning', end: false },
              ] as const
            ).map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    isActive
                      ? 'border-indigo-600 text-slate-950 dark:text-white dark:border-sky-400'
                      : 'border-transparent hover:text-slate-950 dark:hover:text-white'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={signOutUser}
                title={`Signed in as ${user.email}`}
                className="inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-[11px] font-bold uppercase text-slate-800 dark:text-slate-100 hover:border-rose-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    className="w-4 h-4 rounded-none object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : null}
                <span className="hidden sm:inline max-w-[100px] truncate">
                  {user.displayName?.split(' ')[0] || 'Account'}
                </span>
                <LogOut className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openLoginModal()}
                className="lg-pressable lg-btn-shine inline-flex items-center gap-1.5 border border-indigo-600 bg-indigo-600 hover:bg-indigo-500 px-3 py-2 font-mono text-[11px] font-bold uppercase text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="lg-pressable inline-flex items-center gap-1.5 border border-slate-950 dark:border-slate-600 bg-slate-950 dark:bg-sky-500 px-3 py-2 font-mono text-[11px] font-bold uppercase text-white dark:text-slate-950 hover:bg-indigo-600 dark:hover:bg-sky-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span
                key={darkMode ? 'sun' : 'moon'}
                className="inline-flex lg-pop"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </span>
              <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>

        {/* Mobile nav */}
        <div className="md:hidden grid grid-cols-5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120]">
          {(
            [
              { to: '/', label: 'Popup', end: true },
              { to: '/scam-check', label: 'AI', end: false },
              { to: '/rules', label: 'Rules', end: false },
              { to: '/history', label: 'Logs', end: false },
              { to: '/warning', label: 'Alert', end: false },
            ] as const
          ).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `py-2.5 text-center font-mono text-[10px] font-bold uppercase ${
                  isActive
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-[1200px] w-full mx-auto px-5 sm:px-6 py-7 space-y-6">
        {/* Fresh 2027 Hero Banner (shown on interactive workbench routes) */}
        {showWorkbenchHero && (
          <section
            onPointerMove={handleSpotlightMove}
            className="lg-spotlight lg-enter border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[6px_6px_0px_#0F172A] dark:shadow-[6px_6px_0px_#6366F1] flex flex-col overflow-hidden transition-shadow duration-300"
          >
            <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-6 bg-gradient-to-r from-white/95 via-sky-50/45 to-indigo-50/60 dark:from-[#0F172A]/95 dark:via-slate-900/90 dark:to-indigo-950/35">
              <div className="space-y-2 max-w-2xl">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400 flex-wrap">
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    AI-assisted threat protection
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Manifest V3</span>
                  <span aria-hidden="true">·</span>
                  {user ? (
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Unlimited · Synced ({cloudTotalScans} saved)
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openLoginModal()}
                      className="font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer tabular-nums"
                    >
                      {remainingFreeUses}/{freeLimit} free checks left
                    </button>
                  )}
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight text-slate-950 dark:text-white">
                  Smarter phishing, lookalike &amp; scam defense built for today&rsquo;s web
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Test live URLs, inspect suspicious SMS or ClickFix messages with AI, trigger DOM &amp; download traps, and preview the live extension popup.
                </p>
              </div>

              <div className="flex items-center gap-4 border border-slate-950 dark:border-slate-600 bg-white dark:bg-[#0B1120] px-4 py-3 shrink-0 self-start md:self-auto transition-colors duration-300">
                <PixelScore
                  value={assessment.score}
                  paused={!settings.enabled}
                  pixelSize={6}
                  color={badge.pixel}
                />
                <div className="space-y-1.5 min-w-[78px]">
                  <div className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Live Badge
                  </div>
                  <span
                    key={badge.text}
                    className={`lg-pop inline-block border px-2 py-0.5 font-mono text-xs font-extrabold ${badge.bg}`}
                  >
                    {badge.text}
                  </span>
                  <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-[width,background-color] duration-500 ease-out ${riskBarColor}`}
                      style={{ width: settings.enabled ? `${Math.max(4, assessment.score)}%` : '0%' }}
                    />
                  </div>
                </div>
              </div>
            </div>
            <PixelAccentStrip height={8} animated />
          </section>
        )}

        <div key={location.pathname} className="lg-page-enter">
        <Routes>
          {/* ── ROUTE 1: Live Popup & Interactive Simulator ── */}
          <Route
            path="/"
            element={
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-6 items-start">
            {/* Left Interactive Controls */}
            <div
              onPointerMove={handleSpotlightMove}
              className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#0EA5E9] divide-y divide-slate-200 dark:divide-slate-800"
            >
              {/* Custom URL Input */}
              <section className="p-5 space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-950 dark:text-white">
                    01 · Inspect any URL
                  </h2>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {rdapLoading ? 'Fetching RDAP...' : 'Live Layer 1 Engine'}
                  </span>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleCustomUrlAnalyze(urlInput);
                  }}
                  className="flex border border-slate-950 dark:border-slate-600"
                >
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={urlInput}
                      onChange={(e) => {
                        setSelectedScenarioId('');
                        setUrlInput(e.target.value);
                      }}
                      placeholder="https://xn--80ak6aa92e.com"
                      className="w-full bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 font-mono text-sm text-slate-950 dark:text-white placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="lg-btn-shine border-l border-slate-950 dark:border-slate-600 bg-sky-500 hover:bg-sky-400 active:scale-[0.98] px-4 py-2.5 font-mono text-xs font-bold uppercase text-slate-950 transition-all cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Scan URL
                  </button>
                </form>
              </section>

              {/* Preset Scenarios */}
              <section className="p-5 space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-950 dark:text-white">
                    02 · Interactive test scenarios
                  </h2>
                  <Link
                    to="/scam-check"
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    <Sparkles className="w-3 h-3" />
                    Try AI Message Scanner
                  </Link>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {TEST_SCENARIOS.map((sc, idx) => {
                    const active = selectedScenarioId === sc.id;
                    const isSafe = sc.id === 'safe';
                    const staggerClass = `lg-stagger-${Math.min(idx + 1, 6)}`;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => applyScenario(sc)}
                        className={`lg-pressable lg-enter ${staggerClass} text-left border p-3.5 cursor-pointer ${
                          active
                            ? isSafe
                              ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/35 dark:border-emerald-400 shadow-[3px_3px_0px_#10B981]'
                              : 'border-rose-500 bg-rose-50 dark:bg-rose-950/35 dark:border-rose-400 shadow-[3px_3px_0px_#F43F5E]'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-slate-950 dark:hover:border-sky-400 hover:bg-white dark:hover:bg-slate-900'
                        }`}
                      >
                        <div className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                          {sc.category}
                        </div>
                        <div className="text-sm font-extrabold mt-0.5 text-slate-950 dark:text-white">
                          {sc.label}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                          {sc.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Simulate Layer 2 & 3 Traps */}
              <section className="p-5 space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-950 dark:text-white">
                    03 · Trigger live Layer 2 &amp; 3 traps
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setEvents([]);
                      setPageReport(undefined);
                    }}
                    className="font-mono text-[11px] font-bold uppercase text-slate-500 hover:text-slate-950 dark:hover:text-white cursor-pointer"
                  >
                    Reset
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'password_form' as const, label: 'Form Hijack', icon: Lock, hover: 'hover:border-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40' },
                    { id: 'clickjack' as const, label: 'Clickjack Overlay', icon: MousePointerClick, hover: 'hover:border-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40' },
                    { id: 'double_ext' as const, label: 'Double-Ext File', icon: Download, hover: 'hover:border-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40' },
                    { id: 'clipboard' as const, label: 'Clipboard Hijack', icon: Clipboard, hover: 'hover:border-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40' },
                    { id: 'notification' as const, label: 'Push Spam', icon: Bell, hover: 'hover:border-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40' },
                  ].map((btn) => {
                    const Icon = btn.icon;
                    const justTriggered = lastTrapId === btn.id;
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => {
                          triggerEvent(btn.id);
                          setLastTrapId(btn.id);
                          setPopupHighlight(true);
                          setTimeout(() => setLastTrapId((curr) => (curr === btn.id ? null : curr)), 650);
                          setTimeout(() => setPopupHighlight(false), 650);
                        }}
                        className={`lg-pressable inline-flex items-center gap-1.5 border px-3 py-2 font-mono text-[11px] font-semibold cursor-pointer ${
                          justTriggered
                            ? 'lg-pop border-indigo-600 bg-indigo-50 text-indigo-800 dark:border-sky-400 dark:bg-indigo-950/50 dark:text-sky-200'
                            : `border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 ${btn.hover}`
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {btn.label}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <span className="font-mono text-[11px] font-bold uppercase text-slate-600 dark:text-slate-400 shrink-0">
                    Test filename:
                  </span>
                  <input
                    type="text"
                    value={downloadTestName}
                    onChange={(e) => setDownloadTestName(e.target.value)}
                    className="flex-1 min-w-0 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs focus:outline-none focus:border-sky-500"
                    placeholder="invoice.pdf.exe"
                  />
                  <span
                    className={`border px-2 py-1 font-mono text-[10px] font-bold uppercase whitespace-nowrap ${
                      downloadInspection.isDoubleExtension
                        ? 'border-rose-300 bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'
                        : downloadInspection.isRisky
                        ? 'border-amber-300 bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200'
                        : 'border-emerald-300 bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200'
                    }`}
                  >
                    {downloadInspection.isDoubleExtension
                      ? 'Double Ext Blocked'
                      : downloadInspection.isRisky
                      ? `Risky ${downloadInspection.matchedExtension}`
                      : 'Safe'}
                  </span>
                </div>
              </section>

              {/* Quick Interactive Shortcuts Strip */}
              <section className="px-5 py-3.5 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-2.5">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <Keyboard className="w-3.5 h-3.5 text-indigo-600 dark:text-sky-400" />
                  Quick actions
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {LINKGUARD_SHORTCUTS.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => {
                        const keysLabel = formatShortcutKeys(sc);
                        if (sc.id === 'open-popup') {
                          setPopupHighlight(true);
                          popupContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          setTimeout(() => setPopupHighlight(false), 900);
                          showShortcutToast(`Popup focused (${keysLabel})`);
                        } else if (sc.id === 'trigger-deep-scan') {
                          setDeepScanTrigger((n) => n + 1);
                          showShortcutToast(`Deep Scan triggered (${keysLabel})`);
                        } else {
                          navigate('/rules');
                          showShortcutToast(`Opened Rules (${keysLabel})`);
                        }
                      }}
                      className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-200 hover:border-indigo-500 dark:hover:border-sky-400 cursor-pointer"
                    >
                      <span>{sc.label}</span>
                      <kbd className="font-mono text-[9px] text-slate-500 dark:text-slate-400">
                        {formatShortcutKeys(sc)}
                      </kbd>
                    </button>
                  ))}
                </div>
              </section>
            </div>

            {/* Right Column: Extension Popup Preview */}
            <div
              ref={popupContainerRef}
              className={`flex flex-col items-center gap-3 w-full transition-all duration-300 ${popupAura} ${
                popupHighlight ? 'ring-2 ring-indigo-500 ring-offset-4 ring-offset-transparent' : ''
              }`}
            >
              <div className="w-[380px] max-w-full border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 font-mono text-xs text-slate-700 dark:text-slate-300 truncate">
                  <Globe className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span className="truncate font-semibold">{assessment.domainInfo.decodedHostname}</span>
                </div>
                <span key={badge.text} className={`lg-pop border px-1.5 py-0.5 font-mono text-[10px] font-bold shrink-0 ${badge.bg}`}>
                  {badge.text}
                </span>
              </div>

              <PopupApp
                previewAssessment={assessment}
                previewEvents={events}
                previewSettings={settings}
                darkMode={darkMode}
                heatmapFilterRiskOnly={activeFilters.heatmapRiskOnly}
                onHeatmapFilterChange={(riskOnly) => handleFiltersChange({ heatmapRiskOnly: riskOnly })}
                onRequireQuota={requireQuota}
                externalDeepScanTrigger={deepScanTrigger}
                onDeepScanTriggerConsumed={() => setDeepScanTrigger(0)}
                onAiBriefComplete={handleAiBriefSaved}
                onAiQuestionComplete={(q, target) => {
                  void persistLog({
                    type: 'ai_question',
                    title: 'Asked AI Advisor',
                    detail: q.slice(0, 480),
                    severity: 'info',
                    domain: target?.rootDomain ?? '',
                  });
                }}
                accountStatus={{
                  isSignedIn: Boolean(user),
                  remainingFreeUses,
                  freeLimit,
                  displayName: user?.displayName,
                  email: user?.email,
                  photoURL: user?.photoURL,
                  totalScans: cloudTotalScans,
                  rulesCount: settings.allowList.length + settings.blockList.length,
                  onSignInClick: () => openLoginModal(),
                  onSignOutClick: signOutUser,
                }}
                onPreviewSettingsChange={handleSettingsChange}
                onPreviewTrust={handleTrust}
                onPreviewBlock={handleBlock}
                onPreviewDeepScan={handleDeepScan}
                onPreviewClearCache={clearAssessmentCache}
                onOpenFullRules={() => navigateToTab('rules')}
              />

              {assessment.score >= 70 && (
                <Link
                  to="/warning"
                  className="w-[380px] max-w-full border border-rose-600 bg-rose-500 hover:bg-rose-600 py-2 font-mono text-xs font-bold uppercase text-white text-center transition-colors"
                >
                  Open Warning Interstitial →
                </Link>
              )}
            </div>
          </div>
            }
          />

          {/* ── ROUTE 2: AI Scam & Message Inspector ── */}
          <Route
            path="/scam-check"
            element={
              <MessageScanner
                onBeforeScan={() => requireQuota('run unlimited AI message checks', 'ai_message')}
                onScanComplete={handleMessageScanSaved}
              />
            }
          />

          {/* ── ROUTE 3: Custom Wildcard Domain Rules Manager ── */}
          <Route
            path="/rules"
            element={
              <DomainRulesManager
                settings={settings}
                isSignedIn={Boolean(user)}
                onUpdateLists={(allowList, blockList, logEntry) => {
                  void handleSettingsChange({ allowList, blockList });
                  if (logEntry) {
                    void persistLog(logEntry);
                  }
                }}
              />
            }
          />

          {/* ── ROUTE 4: Cloud History, Logs & Saved Filters ── */}
          <Route
            path="/history"
            element={
              <HistoryLogsView
                scans={cloudScanHistory}
                logs={cloudLogs}
                filters={activeFilters}
                loading={cloudLoading}
                onFiltersChange={handleFiltersChange}
                onDeleteScan={handleDeleteScan}
                onDeleteLog={handleDeleteLog}
                onClearScans={handleClearScans}
                onClearLogs={handleClearLogs}
                onReinspectUrl={(url) => {
                  navigate('/');
                  void handleCustomUrlAnalyze(url);
                }}
              />
            }
          />

          {/* ── ROUTE 5: Warning Interstitial ── */}
          <Route
            path="/warning"
            element={
              <WarningView
                compact
                assessment={
                  assessment.signals.length > 0
                    ? assessment
                    : evaluateRisk({
                        url: TEST_SCENARIOS[0].url,
                        settings,
                        rdap: TEST_SCENARIOS[0].rdap,
                        pageReport: TEST_SCENARIOS[0].pageReport,
                      })
                }
                onGoBack={() => navigate('/')}
                onTrustAnyway={() => {
                  handleTrust(assessment.rootDomain);
                  navigate('/');
                }}
              />
            }
          />

          {/* ── ROUTE 6: Setup Guide ── */}
          <Route
            path="/setup"
            element={
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <div
                  onPointerMove={handleSpotlightMove}
                  className="lg-spotlight lg-enter lg-stagger-1 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#10B981] divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden"
                >
                  <div className="p-5 space-y-3">
                    <h2 className="font-mono text-xs font-bold uppercase tracking-wider">
                      01 · Build &amp; load unpacked
                    </h2>
                    <div className="flex items-center justify-between border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-xs font-bold">
                      <code>npm install &amp;&amp; npm run build</code>
                      <button
                        type="button"
                        onClick={() => copyText('build', 'npm install && npm run build')}
                        className="lg-pressable border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 hover:bg-sky-500 hover:text-slate-950 cursor-pointer"
                      >
                        {copiedCmd === 'build' ? <Check className="lg-pop w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed list-decimal pl-4">
                      <li>Open <span className="font-mono font-bold text-slate-950 dark:text-white">chrome://extensions</span> and enable <strong>Developer mode</strong>.</li>
                      <li>Click <strong>Load unpacked</strong> and select the generated <span className="font-mono font-bold text-slate-950 dark:text-white">dist/</span> folder.</li>
                      <li>Pin <strong>LinkGuard</strong> to view the live risk badge while browsing.</li>
                    </ol>
                  </div>

                  <div className="p-5 space-y-2.5">
                    <h2 className="font-mono text-xs font-bold uppercase tracking-wider">
                      02 · Safe verification tests
                    </h2>
                    <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      <div className="p-2 -mx-2 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <span className="border border-rose-300 bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200 px-1 py-0.5 font-mono text-[10px] font-bold uppercase mr-1.5">
                          IDN
                        </span>
                        <span className="font-mono font-bold text-slate-950 dark:text-white">https://xn--80ak6aa92e.com</span> — flags 5 Cyrillic lookalike chars mimicking apple.com.
                      </div>
                      <div className="p-2 -mx-2 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <span className="border border-amber-300 bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200 px-1 py-0.5 font-mono text-[10px] font-bold uppercase mr-1.5">
                          URL
                        </span>
                        <span className="font-mono font-bold text-slate-950 dark:text-white">https://amazon.com.secure-login.xyz</span> — extracts true root <span className="font-mono">secure-login.xyz</span>.
                      </div>
                      <div className="p-2 -mx-2 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                        <span className="border border-rose-300 bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200 px-1 py-0.5 font-mono text-[10px] font-bold uppercase mr-1.5">
                          FILE
                        </span>
                        <span className="font-mono font-bold text-slate-950 dark:text-white">movie.mp4.exe</span> — double-extension download paused automatically.
                      </div>
                    </div>
                  </div>
                  <PixelAccentStrip height={8} animated />
                </div>

                <div
                  onPointerMove={handleSpotlightMove}
                  className="lg-spotlight lg-enter lg-stagger-2 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#0F172A] dark:shadow-[5px_5px_0px_#0EA5E9] flex flex-col overflow-hidden"
                >
                  <div className="border-b border-slate-950 dark:border-slate-700 bg-slate-950 text-[#BEF264] px-4 py-2 font-mono text-[11px] font-bold uppercase">
                    Extension File Tree
                  </div>
                  <pre className="p-4 font-mono text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 overflow-x-auto">
                    {EXTENSION_FILE_TREE}
                  </pre>
                  <PixelAccentStrip height={8} animated />
                </div>
              </div>
            }
          />

          {/* ── ROUTE 7: How to Use Guide ── */}
          <Route
            path="/how-to-use"
            element={
              <HowToUseView
                onNavigate={(tab) => navigateToTab(tab)}
                onOpenSignIn={() => openLoginModal()}
                isSignedIn={Boolean(user)}
                remainingFreeUses={remainingFreeUses}
                freeLimit={freeLimit}
              />
            }
          />

          {/* ── ROUTE 8: About Us ── */}
          <Route path="/about" element={<AboutUsView />} />

          {/* ── ROUTE 9: Privacy Policy ── */}
          <Route path="/privacy-policy" element={<PrivacyPolicyView />} />

          {/* ── ROUTE 10: Terms & Conditions ── */}
          <Route path="/terms-and-conditions" element={<TermsView />} />

          {/* 404 Not Found */}
          <Route path="*" element={<NotFoundView />} />
        </Routes>
        </div>
      </main>

      {/* Editorial Footer */}
      <footer className="relative z-10 mt-10 border-t border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0B1120]">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-6 py-10 grid grid-cols-1 md:grid-cols-12 gap-8">
          {/* Brand Column */}
          <div className="md:col-span-5 space-y-3">
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-950 dark:text-white"
            >
              <PixelShieldMark size={22} />
              LinkGuard
            </Link>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-md">
              Real-time Manifest V3 protection against phishing, Unicode homograph domains, clickjacking overlays, risky downloads, and social-engineering scams.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[10px] font-bold uppercase">
              <span className="border border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40 px-2 py-0.5">
                3 Defense Layers
              </span>
              <span className="border border-indigo-300 bg-indigo-50 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/40 px-2 py-0.5">
                Manifest V3
              </span>
              <a
                href="https://github.com/vishal11u/LinkGuard"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 border border-slate-950 dark:border-slate-500 bg-slate-950 dark:bg-white text-white dark:text-slate-950 hover:bg-indigo-600 dark:hover:bg-sky-400 px-2.5 py-0.5 transition-colors"
              >
                <svg
                  className="w-3.5 h-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
                </svg>
                Contribute on GitHub
              </a>
            </div>
          </div>

          {/* Resources Links */}
          <div className="md:col-span-2 space-y-2.5">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Documentation
            </h3>
            <ul className="space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              <li>
                <NavLink
                  to="/how-to-use"
                  className={({ isActive }) =>
                    isActive
                      ? 'font-bold text-indigo-600 dark:text-sky-400'
                      : 'hover:text-indigo-600 dark:hover:text-sky-400'
                  }
                >
                  How to Use
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/setup"
                  className={({ isActive }) =>
                    isActive
                      ? 'font-bold text-indigo-600 dark:text-sky-400'
                      : 'hover:text-indigo-600 dark:hover:text-sky-400'
                  }
                >
                  Setup
                </NavLink>
              </li>
            </ul>
          </div>

          {/* Company & Legal Links */}
          <div className="md:col-span-3 space-y-2.5">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Company &amp; Legal
            </h3>
            <ul className="space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              <li>
                <NavLink
                  to="/about"
                  className={({ isActive }) =>
                    isActive
                      ? 'font-bold text-indigo-600 dark:text-sky-400'
                      : 'hover:text-indigo-600 dark:hover:text-sky-400'
                  }
                >
                  About Us
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/privacy-policy"
                  className={({ isActive }) =>
                    isActive
                      ? 'font-bold text-indigo-600 dark:text-sky-400'
                      : 'hover:text-indigo-600 dark:hover:text-sky-400'
                  }
                >
                  Privacy Policy
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/terms-and-conditions"
                  className={({ isActive }) =>
                    isActive
                      ? 'font-bold text-indigo-600 dark:text-sky-400'
                      : 'hover:text-indigo-600 dark:hover:text-sky-400'
                  }
                >
                  Terms &amp; Conditions
                </NavLink>
              </li>
            </ul>
          </div>

          {/* Account Links */}
          <div className="md:col-span-2 space-y-2.5">
            <h3 className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Account
            </h3>
            <ul className="space-y-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              {user ? (
                <>
                  <li className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Cloud Sync Active
                  </li>
                  <li>
                    <button type="button" onClick={signOutUser} className="hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer">
                      Sign Out
                    </button>
                  </li>
                </>
              ) : (
                <>
                  <li className="text-slate-500 dark:text-slate-400 tabular-nums">
                    {remainingFreeUses}/{freeLimit} free checks left
                  </li>
                  <li>
                    <button type="button" onClick={() => openLoginModal()} className="font-bold text-indigo-700 dark:text-sky-400 hover:underline cursor-pointer">
                      Sign In with Google
                    </button>
                  </li>
                </>
              )}
            </ul>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
            <span>© {new Date().getFullYear()} LinkGuard. Built for safer browsing.</span>
            <span>Local-first MV3 engine · Private owner-scoped cloud sync</span>
          </div>
        </div>
        <PixelAccentStrip height={8} animated />
      </footer>

      <AuthGateModal />

      {shortcutToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 border border-slate-950 dark:border-sky-400 bg-slate-950 dark:bg-sky-500 px-3.5 py-2 font-mono text-[11px] font-bold uppercase text-white dark:text-slate-950 shadow-[4px_4px_0px_#6366F1] lg-enter"
        >
          <Keyboard className="w-3.5 h-3.5 shrink-0" />
          <span>{shortcutToast}</span>
        </div>
      )}
    </div>
  );
}
