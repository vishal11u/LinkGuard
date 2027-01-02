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
  AlertCircle,
  Bell,
  Check,
  Clipboard,
  Copy,
  Download,
  FileJson,
  FileText,
  Globe,
  Keyboard,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MousePointerClick,
  Plus,
  Search,
  Sparkles,
  X,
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
import { WEB_APP_SYNC_CHANNEL, broadcastAccountToExtension } from './engine/extensionAuth';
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
import { applyDocumentTheme, subscribeSystemTheme } from './engine/theme';
import {
  clearRiskHeatmapData,
  getRiskHeatmapData,
  importDefaultHeatmapData,
} from './engine/riskHistory';
import {
  exportAssessmentAsJson,
  exportAssessmentAsPdf,
} from './engine/reportExporter';
import {
  getCustomMessageTemplates,
  getCustomScenarios,
  importDefaultCustomScenarios,
  importDefaultMessageTemplates,
  saveCustomMessageTemplates,
  saveCustomScenarios,
} from './engine/customLibrary';
import {
  DEFAULT_CUSTOM_BRANDS,
  DEFAULT_CUSTOM_EXTENSIONS,
  DEFAULT_CUSTOM_PHRASES,
  DEFAULT_CUSTOM_TLDS,
  DEFAULT_RECOMMENDED_SETTINGS,
  DEFAULT_RULE_PACK,
} from './data/defaults';
import { EXTENSION_FILE_TREE, TestScenario } from './data/scenarios';
import { PixelAccentStrip, PixelScore, PixelShieldMark } from './components/PixelAssets';
import { Navbar } from './components/Navbar';
import { PopupApp } from './popup/PopupApp';
import { WarningView } from './warning/WarningView';
import { MessageScanner } from './components/MessageScanner';
import { AuthGateModal } from './components/AuthGateModal';
import { SubscriptionModal } from './components/SubscriptionModal';
import { HistoryLogsView } from './components/HistoryLogsView';
import { HowToUseView } from './components/HowToUseView';
import { DomainRulesManager } from './components/DomainRulesManager';
import {
  ImportDefaultsModal,
  ImportDefaultsSelection,
} from './components/ImportDefaultsModal';
import { AboutUsView } from './components/AboutUsView';
import { PrivacyPolicyView } from './components/PrivacyPolicyView';
import { TermsView } from './components/TermsView';
import { NotFoundView } from './components/NotFoundView';
import { useAuth } from './context/AuthContext';
import {
  createPortalSession,
  requestExtensionToken,
  verifyCheckoutReturn,
} from './engine/billingClient';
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
    hasProAccess,
    aiQuota,
    openPaywall,
    refreshBillingStatus,
    openLoginModal,
    requireQuota,
    signingIn,
    signingOut,
    authNotice,
    dismissAuthNotice,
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

  const [customScenarios, setCustomScenarios] = useState<TestScenario[]>([]);
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>('');
  const [urlInput, setUrlInput] = useState('');
  const [newScenarioLabel, setNewScenarioLabel] = useState('');
  const [newScenarioUrl, setNewScenarioUrl] = useState('');
  const [showAddScenario, setShowAddScenario] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [templatesVersion, setTemplatesVersion] = useState(0);
  const [rdap, setRdap] = useState<RdapInfo | undefined>(undefined);
  const [pageReport, setPageReport] = useState<PageScanReport | undefined>(undefined);
  const [events, setEvents] = useState<RuntimeEvent[]>([]);
  const [downloadTestName, setDownloadTestName] = useState('');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [rdapLoading, setRdapLoading] = useState(false);
  const [savingScenario, setSavingScenario] = useState(false);
  const [deletingScenarioId, setDeletingScenarioId] = useState<string | null>(null);
  const [deepScanTrigger, setDeepScanTrigger] = useState(0);
  const [shortcutToast, setShortcutToast] = useState<string | null>(null);
  const [toastLoading, setToastLoading] = useState(false);
  const [toastTone, setToastTone] = useState<'default' | 'auth_in' | 'auth_out' | 'error'>('default');
  const [managingBilling, setManagingBilling] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'json' | 'pdf' | null>(null);
  const [popupHighlight, setPopupHighlight] = useState(false);
  const [lastTrapId, setLastTrapId] = useState<string | null>(null);
  const popupContainerRef = useRef<HTMLDivElement | null>(null);
  const shortcutToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastSourceRef = useRef<'general' | 'auth'>('general');
  const lastAuthNoticeIdRef = useRef<number>(0);
  const extTokenCacheRef = useRef<{ uid: string; token: string; expiresAt: number } | null>(null);

  const ensureExtensionToken = async (uid: string): Promise<string | null> => {
    const cached = extTokenCacheRef.current;
    if (cached && cached.uid === uid && cached.expiresAt - Date.now() > 60 * 60_000) {
      return cached.token;
    }
    const issued = await requestExtensionToken();
    if (issued) {
      extTokenCacheRef.current = { uid, token: issued.token, expiresAt: issued.expiresAt };
      return issued.token;
    }
    return null;
  };

  const handleSpotlightMove = (event: React.PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    event.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`);
    event.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`);
  };

  const showShortcutToast = (
    message: string,
    options?: {
      loading?: boolean;
      persist?: boolean;
      tone?: 'default' | 'auth_in' | 'auth_out' | 'error';
      durationMs?: number;
      source?: 'general' | 'auth';
    }
  ) => {
    setShortcutToast(message);
    setToastLoading(Boolean(options?.loading));
    setToastTone(options?.tone ?? 'default');
    toastSourceRef.current = options?.source ?? 'general';
    if (shortcutToastTimerRef.current) clearTimeout(shortcutToastTimerRef.current);
    if (!options?.persist) {
      shortcutToastTimerRef.current = setTimeout(() => {
        setShortcutToast(null);
        setToastLoading(false);
        setToastTone('default');
        toastSourceRef.current = 'general';
      }, options?.durationMs ?? 2800);
    }
  };

  const dismissToast = () => {
    if (shortcutToastTimerRef.current) {
      clearTimeout(shortcutToastTimerRef.current);
      shortcutToastTimerRef.current = null;
    }
    const wasAuth = toastSourceRef.current === 'auth';
    setShortcutToast(null);
    setToastLoading(false);
    setToastTone('default');
    toastSourceRef.current = 'general';
    if (wasAuth) dismissAuthNotice();
  };

  // Mirror instant auth sign-in / sign-out transitions into the toast notification
  useEffect(() => {
    if (!authNotice) {
      if (toastSourceRef.current === 'auth') {
        if (shortcutToastTimerRef.current) {
          clearTimeout(shortcutToastTimerRef.current);
          shortcutToastTimerRef.current = null;
        }
        setShortcutToast(null);
        setToastLoading(false);
        setToastTone('default');
        toastSourceRef.current = 'general';
      }
      return;
    }
    if (lastAuthNoticeIdRef.current === authNotice.id) return;
    lastAuthNoticeIdRef.current = authNotice.id;

    const tone =
      authNotice.type === 'error'
        ? 'error'
        : authNotice.type === 'signing_out' || authNotice.type === 'signed_out'
        ? 'auth_out'
        : 'auth_in';

    showShortcutToast(authNotice.message, {
      loading: Boolean(authNotice.loading),
      persist: Boolean(authNotice.loading),
      tone,
      durationMs: authNotice.type === 'error' ? 5600 : 4500,
      source: 'auth',
    });
  }, [authNotice]);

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
      setDarkMode(applyDocumentTheme(s.theme));
    });
    getCustomScenarios().then(setCustomScenarios);
  }, []);

  useEffect(() => {
    if (settings.theme !== 'system') return;
    return subscribeSystemTheme(() => {
      setDarkMode(applyDocumentTheme('system'));
    });
  }, [settings.theme]);

  // Auto-open sign-in modal when launched from the Chrome extension popup
  const extensionPromptedRef = useRef(false);
  useEffect(() => {
    if (!authReady || user || extensionPromptedRef.current) return;
    const params = new URLSearchParams(location.search);
    if (params.get('from') === 'extension') {
      extensionPromptedRef.current = true;
      openLoginModal('sign in and sync your LinkGuard Chrome extension');
    }
  }, [authReady, user, location.search, openLoginModal]);

  // Handle ?upgrade=pro and Dodo Payments return params (?billing=return&subscription_id=...&status=...)
  const billingParamHandledRef = useRef<string>('');
  useEffect(() => {
    if (!authReady) return;
    const params = new URLSearchParams(location.search);
    const upgradeParam = params.get('upgrade');
    const billingParam = params.get('billing');
    const subscriptionId = params.get('subscription_id');
    const statusParam = params.get('status');
    const signature = `${upgradeParam ?? ''}|${billingParam ?? ''}|${subscriptionId ?? ''}|${statusParam ?? ''}|${user?.uid ?? ''}`;

    if (!upgradeParam && !billingParam) return;
    if (billingParamHandledRef.current === signature) return;

    if (upgradeParam === 'pro') {
      billingParamHandledRef.current = signature;
      openPaywall('Upgrade to LinkGuard Pro to unlock AI threat briefs, scam message scans, and promo scripts.');
      params.delete('upgrade');
      const nextSearch = params.toString();
      navigate({ pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : '' }, { replace: true });
      return;
    }

    if (billingParam === 'canceled' || statusParam === 'cancelled' || statusParam === 'failed') {
      billingParamHandledRef.current = signature;
      showShortcutToast('Checkout was not completed — no charge was made.');
      params.delete('billing');
      params.delete('subscription_id');
      params.delete('payment_id');
      params.delete('status');
      const nextSearch = params.toString();
      navigate({ pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : '' }, { replace: true });
      return;
    }

    if (billingParam === 'return' || billingParam === 'success') {
      if (!user) return;
      billingParamHandledRef.current = signature;
      void (async () => {
        showShortcutToast('Confirming your LinkGuard Pro payment...', {
          loading: true,
          persist: true,
        });
        try {
          if (subscriptionId) {
            await verifyCheckoutReturn(subscriptionId);
          }
          const updated = await refreshBillingStatus();
          if (updated?.subscription?.active) {
            showShortcutToast('LinkGuard Pro activated! AI features are unlocked.');
          } else {
            showShortcutToast('Payment received — confirming Pro access...');
          }
        } catch (err: any) {
          showShortcutToast(err?.message || 'Could not confirm checkout yet.');
        } finally {
          params.delete('billing');
          params.delete('subscription_id');
          params.delete('payment_id');
          params.delete('status');
          const nextSearch = params.toString();
          navigate({ pathname: location.pathname, search: nextSearch ? `?${nextSearch}` : '' }, { replace: true });
        }
      })();
    }
  }, [authReady, user, location.pathname, location.search, navigate, openPaywall, refreshBillingStatus]);

  const handleManageBillingClick = async () => {
    if (managingBilling) return;
    setManagingBilling(true);
    showShortcutToast('Opening Dodo billing portal...', { loading: true, persist: true });
    try {
      const url = await createPortalSession();
      window.location.assign(url);
    } catch {
      setManagingBilling(false);
      showShortcutToast('Could not open portal — check billing details below.');
      openPaywall();
    }
  };

  const handleSignOutClick = async () => {
    if (signingOut) return;
    try {
      await signOutUser();
    } catch {
      // AuthContext emits instant error toast and banner
    }
  };

  // Load user's cloud profile, preferences, filters, history & logs after Firebase Auth settles
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setCloudScanHistory([]);
      setCloudLogs([]);
      setCloudTotalScans(0);
      extTokenCacheRef.current = null;
      broadcastAccountToExtension(null, undefined, null);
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
        setDarkMode(applyDocumentTheme(profile.theme));
        setCloudTotalScans(profile.totalScans ?? 0);

        if (profile.activeFilters) {
          setActiveFilters(profile.activeFilters);
          if (profile.activeFilters.scenarioId) {
            const localScenarios = await getCustomScenarios();
            const match = localScenarios.find((s) => s.id === profile.activeFilters.scenarioId);
            if (match) {
              setSelectedScenarioId(match.id);
              setUrlInput(match.url);
              setRdap(match.rdap);
              setPageReport(match.pageReport);
              setEvents(match.runtimeEvents ?? []);
            }
          }
        }

        const [historyRows, logRows] = await Promise.all([
          fetchScanHistory(user.uid, 60),
          fetchUserLogs(user.uid, 80),
        ]);
        if (cancelled) return;
        setCloudScanHistory(historyRows);
        setCloudLogs(logRows);

        // Sync profile display info, Pro status badge, rules, and short-lived extension token
        const extToken = await ensureExtensionToken(user.uid);
        if (cancelled) return;
        broadcastAccountToExtension(
          {
            displayName: user.displayName ?? null,
            email: user.email ?? null,
            photoURL: user.photoURL ?? null,
            totalScans: profile.totalScans ?? 0,
            rulesCount: mergedSettings.allowList.length + mergedSettings.blockList.length,
            hasProAccess,
            syncedAt: Date.now(),
          },
          {
            enabled: mergedSettings.enabled,
            sensitivity: mergedSettings.sensitivity,
            rdapLookupEnabled: mergedSettings.rdapLookupEnabled,
            neutralizeClickjack: mergedSettings.neutralizeClickjack,
            notificationsEnabled: mergedSettings.notificationsEnabled,
            autoBlockHighRisk: mergedSettings.autoBlockHighRisk,
            allowList: mergedSettings.allowList,
            blockList: mergedSettings.blockList,
            theme: mergedSettings.theme,
          },
          extToken ?? undefined
        );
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

  // Re-sync extension whenever Pro subscription status or signed-in profile settles
  useEffect(() => {
    if (!authReady || cloudLoading || !user) return;
    let cancelled = false;
    void (async () => {
      const extToken = await ensureExtensionToken(user.uid);
      if (cancelled) return;
      broadcastAccountToExtension(
        {
          displayName: user.displayName ?? null,
          email: user.email ?? null,
          photoURL: user.photoURL ?? null,
          totalScans: cloudTotalScans,
          rulesCount: settings.allowList.length + settings.blockList.length,
          hasProAccess,
          syncedAt: Date.now(),
        },
        undefined,
        extToken ?? undefined
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, cloudLoading, user?.uid, hasProAccess]);

  // Respond when the Chrome extension content script asks for current account state after load
  useEffect(() => {
    if (!authReady || cloudLoading) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.source !== WEB_APP_SYNC_CHANNEL || event.data?.type !== 'LG_REQUEST_SYNC') return;
      if (!user) {
        extTokenCacheRef.current = null;
        broadcastAccountToExtension(null, undefined, null);
        return;
      }
      void (async () => {
        const extToken = await ensureExtensionToken(user.uid);
        broadcastAccountToExtension(
          {
            displayName: user.displayName ?? null,
            email: user.email ?? null,
            photoURL: user.photoURL ?? null,
            totalScans: cloudTotalScans,
            rulesCount: settings.allowList.length + settings.blockList.length,
            hasProAccess,
            syncedAt: Date.now(),
          },
          {
            enabled: settings.enabled,
            sensitivity: settings.sensitivity,
            rdapLookupEnabled: settings.rdapLookupEnabled,
            neutralizeClickjack: settings.neutralizeClickjack,
            notificationsEnabled: settings.notificationsEnabled,
            autoBlockHighRisk: settings.autoBlockHighRisk,
            allowList: settings.allowList,
            blockList: settings.blockList,
            theme: settings.theme,
          },
          extToken ?? undefined
        );
      })();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [authReady, cloudLoading, user, cloudTotalScans, settings, hasProAccess]);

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
      setDarkMode(applyDocumentTheme(partial.theme));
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
        broadcastAccountToExtension(
          {
            displayName: user.displayName ?? null,
            email: user.email ?? null,
            photoURL: user.photoURL ?? null,
            totalScans: cloudTotalScans,
            rulesCount: next.allowList.length + next.blockList.length,
            hasProAccess,
            syncedAt: Date.now(),
          },
          {
            enabled: next.enabled,
            sensitivity: next.sensitivity,
            rdapLookupEnabled: next.rdapLookupEnabled,
            neutralizeClickjack: next.neutralizeClickjack,
            notificationsEnabled: next.notificationsEnabled,
            autoBlockHighRisk: next.autoBlockHighRisk,
            allowList: next.allowList,
            blockList: next.blockList,
            theme: next.theme,
          }
        );
      } catch (err) {
        console.error('Failed to sync settings:', err);
      }
    }
  };

  const toggleTheme = () => {
    handleSettingsChange({ theme: darkMode ? 'light' : 'dark' });
  };

  const hasUrlInput = urlInput.trim().length > 0;
  const assessment = useMemo(
    () =>
      evaluateRisk({
        url: hasUrlInput ? urlInput : 'https://example.local',
        settings,
        rdap,
        pageReport,
        runtimeEvents: events,
      }),
    [hasUrlInput, urlInput, settings, rdap, pageReport, events]
  );

  const downloadInspection = useMemo(
    () =>
      inspectDownloadFilename(
        downloadTestName,
        settings.customRiskyExtensions ?? [],
        settings.useBuiltInDetectors !== false
      ),
    [downloadTestName, settings.customRiskyExtensions, settings.useBuiltInDetectors]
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

  const handleSaveCurrentScenario = async () => {
    if (savingScenario) return;
    const rawUrl = (newScenarioUrl.trim() || urlInput.trim());
    if (!rawUrl) return;
    setSavingScenario(true);
    try {
      const cleanUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const previewRoot = evaluateRisk({ url: cleanUrl, settings }).rootDomain;
      const label = newScenarioLabel.trim() || previewRoot || cleanUrl.slice(0, 32);
      const created: TestScenario = {
        id: `custom-${Date.now()}`,
        label: label.slice(0, 48),
        category: 'Custom Saved',
        description: cleanUrl.slice(0, 120),
        url: cleanUrl,
        rdap: cleanUrl === urlInput.trim() ? rdap : undefined,
        pageReport: cleanUrl === urlInput.trim() ? pageReport : undefined,
        runtimeEvents: cleanUrl === urlInput.trim() && events.length > 0 ? events : undefined,
      };
      const next = await saveCustomScenarios([created, ...customScenarios]);
      setCustomScenarios(next);
      setSelectedScenarioId(created.id);
      setUrlInput(cleanUrl);
      setNewScenarioLabel('');
      setNewScenarioUrl('');
      setShowAddScenario(false);
      showShortcutToast(`Saved scenario "${created.label}"`);
    } finally {
      setSavingScenario(false);
    }
  };

  const handleDeleteScenario = async (id: string) => {
    if (deletingScenarioId) return;
    setDeletingScenarioId(id);
    try {
      const next = await saveCustomScenarios(customScenarios.filter((s) => s.id !== id));
      setCustomScenarios(next);
      if (selectedScenarioId === id) setSelectedScenarioId('');
    } finally {
      setDeletingScenarioId((prev) => (prev === id ? null : prev));
    }
  };

  const handleImportDefaults = async (selection: ImportDefaultsSelection) => {
    const partial: Partial<LinkGuardSettings> = {};
    if (selection.settings) {
      Object.assign(partial, DEFAULT_RECOMMENDED_SETTINGS);
    }
    if (selection.rules) {
      partial.blockList = Array.from(new Set([...settings.blockList, ...DEFAULT_RULE_PACK.blockList])).slice(0, 50);
      partial.allowList = Array.from(new Set([...settings.allowList, ...DEFAULT_RULE_PACK.allowList])).slice(0, 50);
    }
    if (selection.detectors) {
      partial.customRiskyTlds = Array.from(
        new Set([...(settings.customRiskyTlds ?? []), ...DEFAULT_CUSTOM_TLDS])
      );
      partial.customRiskyExtensions = Array.from(
        new Set([...(settings.customRiskyExtensions ?? []), ...DEFAULT_CUSTOM_EXTENSIONS])
      );
      partial.customScarewarePhrases = Array.from(
        new Set([...(settings.customScarewarePhrases ?? []), ...DEFAULT_CUSTOM_PHRASES])
      );
      const existingNames = new Set((settings.customBrands ?? []).map((b) => b.name.toLowerCase()));
      partial.customBrands = [
        ...(settings.customBrands ?? []),
        ...DEFAULT_CUSTOM_BRANDS.filter((b) => !existingNames.has(b.name.toLowerCase())),
      ];
    }
    if (Object.keys(partial).length > 0) {
      await handleSettingsChange(partial);
    }
    if (selection.scenarios) {
      const nextScenarios = await importDefaultCustomScenarios();
      setCustomScenarios(nextScenarios);
    }
    if (selection.messages) {
      await importDefaultMessageTemplates();
      setTemplatesVersion((v) => v + 1);
    }
    if (selection.heatmap) {
      await importDefaultHeatmapData();
    }
    showShortcutToast('Imported selected defaults');
  };

  const handleResetAllBlank = async () => {
    await handleSettingsChange({
      ...DEFAULT_SETTINGS,
      theme: settings.theme,
      virusTotalApiKey: settings.virusTotalApiKey,
      allowList: [],
      blockList: [],
      customRiskyTlds: [],
      customRiskyExtensions: [],
      customScarewarePhrases: [],
      customBrands: [],
    });
    await saveCustomScenarios([]);
    setCustomScenarios([]);
    await saveCustomMessageTemplates([]);
    setTemplatesVersion((v) => v + 1);
    await clearRiskHeatmapData();
    setSelectedScenarioId('');
    setUrlInput('');
    setRdap(undefined);
    setPageReport(undefined);
    setEvents([]);
    showShortcutToast('Reset app to clean blank state');
  };

  const handleExportFullConfig = async () => {
    const [scenarios, messages] = await Promise.all([
      getCustomScenarios(),
      getCustomMessageTemplates(),
    ]);
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: {
        ...settings,
        virusTotalApiKey: '',
      },
      customScenarios: scenarios,
      customMessageTemplates: messages,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = 'linkguard-custom-config.json';
    a.click();
    URL.revokeObjectURL(href);
  };

  const handleImportFullConfigJson = (rawJson: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, message: 'Invalid JSON configuration file.' };
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        const safeSettings = { ...parsed.settings };
        delete safeSettings.virusTotalApiKey;
        void handleSettingsChange(safeSettings);
      }
      if (Array.isArray(parsed.customScenarios)) {
        void saveCustomScenarios(parsed.customScenarios).then(setCustomScenarios);
      }
      if (Array.isArray(parsed.customMessageTemplates)) {
        void saveCustomMessageTemplates(parsed.customMessageTemplates).then(() =>
          setTemplatesVersion((v) => v + 1)
        );
      }
      return { ok: true, message: 'Custom configuration imported successfully.' };
    } catch {
      return { ok: false, message: 'Could not parse JSON file.' };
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
    : !hasUrlInput
    ? { text: 'IDLE', bg: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600', pixel: '#6366F1' }
    : assessment.level === 'high'
    ? { text: '✕', bg: 'bg-rose-500 text-white border-rose-600', pixel: '#E11D48' }
    : assessment.level === 'caution'
    ? { text: '!', bg: 'bg-amber-400 text-slate-950 border-amber-500', pixel: '#D97706' }
    : { text: 'OK', bg: 'bg-emerald-500 text-slate-950 border-emerald-600', pixel: '#059669' };

  const riskBarColor = !settings.enabled || !hasUrlInput
    ? 'bg-slate-400'
    : assessment.level === 'high'
    ? 'bg-rose-500'
    : assessment.level === 'caution'
    ? 'bg-amber-400'
    : 'bg-emerald-500';

  const popupAura = !settings.enabled || !hasUrlInput
    ? ''
    : assessment.level === 'high'
    ? 'shadow-[0_0_48px_-14px_rgba(244,63,94,0.42)]'
    : assessment.level === 'caution'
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

      {/* Modern Responsive Top Navbar */}
      <Navbar
        protectionEnabled={settings.enabled}
        darkMode={darkMode}
        rulesCount={settings.blockList.length + settings.allowList.length}
        historyCount={cloudScanHistory.length}
        user={user}
        hasProAccess={hasProAccess}
        managingBilling={managingBilling}
        signingIn={signingIn}
        signingOut={signingOut}
        cloudLoading={cloudLoading}
        onOpenUpgrade={() => openPaywall()}
        onManageBilling={handleManageBillingClick}
        onToggleTheme={toggleTheme}
        onSignIn={() => openLoginModal()}
        onSignOut={() => void handleSignOutClick()}
      />

      <main className="relative z-10 flex-1 max-w-[1200px] w-full mx-auto px-5 sm:px-6 py-7 space-y-6">
        {/* Instant Auth Status Banner (shown across all routes on sign-in / sign-out) */}
        {authNotice && (
          <div
            role="status"
            aria-live="polite"
            className={`lg-enter border px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
              authNotice.type === 'error'
                ? 'border-rose-600 bg-rose-50 dark:bg-rose-950/50 text-rose-950 dark:text-rose-100 shadow-[4px_4px_0px_#E11D48]'
                : authNotice.type === 'signed_in' || authNotice.type === 'signing_in'
                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/45 text-emerald-950 dark:text-emerald-100 shadow-[4px_4px_0px_#059669]'
                : 'border-amber-600 dark:border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100 shadow-[4px_4px_0px_#D97706]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-7 h-7 border flex items-center justify-center shrink-0 ${
                  authNotice.type === 'error'
                    ? 'border-rose-600 bg-rose-500 text-white'
                    : authNotice.type === 'signed_in' || authNotice.type === 'signing_in'
                    ? 'border-emerald-600 bg-emerald-500 text-slate-950'
                    : 'border-amber-600 bg-amber-400 text-slate-950'
                }`}
              >
                {authNotice.loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : authNotice.type === 'error' ? (
                  <AlertCircle className="w-4 h-4" />
                ) : authNotice.type === 'signed_in' ? (
                  <LogIn className="w-4 h-4" />
                ) : (
                  <LogOut className="w-4 h-4" />
                )}
              </span>
              <div className="min-w-0 leading-snug">
                <div className="font-mono text-xs font-extrabold uppercase tracking-wide">
                  {authNotice.message}
                </div>
                {authNotice.detail && (
                  <p className="text-xs opacity-85 truncate sm:whitespace-normal">
                    {authNotice.detail}
                  </p>
                )}
              </div>
            </div>
            {!authNotice.loading && (
              <button
                type="button"
                onClick={dismissAuthNotice}
                aria-label="Dismiss auth status banner"
                className="p-1 opacity-70 hover:opacity-100 cursor-pointer shrink-0 transition-opacity"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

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
                    hasProAccess ? (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        Pro Active · AI Unlocked ({cloudTotalScans} saved)
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openPaywall()}
                        className="font-semibold text-indigo-700 dark:text-sky-400 hover:underline cursor-pointer"
                      >
                        Free Core · AI Requires Pro ({cloudTotalScans} saved)
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => openLoginModal()}
                      className="font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer tabular-nums"
                    >
                      {remainingFreeUses}/{freeLimit} free core checks · AI Requires Pro
                    </button>
                  )}
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight text-slate-950 dark:text-white">
                  Smarter phishing, lookalike &amp; scam defense built for today&rsquo;s web
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Test live URLs, inspect suspicious SMS or ClickFix messages with AI, trigger DOM &amp; download traps, and preview the live extension popup.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="lg-pressable lg-btn-shine inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Import Defaults
                  </button>
                  <Link
                    to="/rules"
                    className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-800 dark:text-slate-200 hover:border-sky-500"
                  >
                    Custom Settings &amp; Rules
                  </Link>
                </div>
              </div>

              <div className="flex items-center gap-4 border border-slate-950 dark:border-slate-600 bg-white dark:bg-[#0B1120] px-4 py-3 shrink-0 self-start md:self-auto transition-colors duration-300">
                <PixelScore
                  value={hasUrlInput ? assessment.score : 0}
                  paused={!settings.enabled || !hasUrlInput}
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
                      style={{ width: settings.enabled && hasUrlInput ? `${Math.max(4, assessment.score)}%` : '0%' }}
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
                      placeholder="https://example.com"
                      className="w-full bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 font-mono text-sm text-slate-950 dark:text-white placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={rdapLoading}
                    className="lg-btn-shine inline-flex items-center gap-1.5 border-l border-slate-950 dark:border-slate-600 bg-sky-500 hover:bg-sky-400 active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed px-4 py-2.5 font-mono text-xs font-bold uppercase text-slate-950 transition-all cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {rdapLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {rdapLoading ? 'Scanning...' : 'Scan URL'}
                  </button>
                </form>

                {/* Scan Assessment & Risk Telemetry Export Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {hasUrlInput
                      ? `Export report (${assessment.signals.length} signals · ${assessment.score}/100)`
                      : 'Scan a URL to export assessment & risk telemetry'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!hasUrlInput || exportingFormat !== null}
                      onClick={async () => {
                        if (!hasUrlInput || exportingFormat) return;
                        setExportingFormat('json');
                        try {
                          const heatmapData = await getRiskHeatmapData();
                          const filename = exportAssessmentAsJson({
                            assessment,
                            settings,
                            runtimeEvents: events,
                            heatmapData,
                          });
                          showShortcutToast(`Exported ${filename}`);
                        } catch (err: any) {
                          showShortcutToast(err?.message || 'Could not export JSON report.');
                        } finally {
                          setExportingFormat(null);
                        }
                      }}
                      className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-500 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-slate-800 dark:text-slate-200 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {exportingFormat === 'json' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <FileJson className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                      )}
                      {exportingFormat === 'json' ? 'Exporting…' : 'Export JSON'}
                    </button>
                    <button
                      type="button"
                      disabled={!hasUrlInput || exportingFormat !== null}
                      onClick={async () => {
                        if (!hasUrlInput || exportingFormat) return;
                        setExportingFormat('pdf');
                        try {
                          const heatmapData = await getRiskHeatmapData();
                          const filename = await exportAssessmentAsPdf({
                            assessment,
                            settings,
                            runtimeEvents: events,
                            heatmapData,
                          });
                          showShortcutToast(`Exported ${filename}`);
                        } catch (err: any) {
                          showShortcutToast(err?.message || 'Could not export PDF report.');
                        } finally {
                          setExportingFormat(null);
                        }
                      }}
                      className="lg-pressable inline-flex items-center gap-1.5 border border-slate-950 dark:border-emerald-500 bg-slate-950 dark:bg-emerald-500 text-white dark:text-slate-950 hover:opacity-90 px-2.5 py-1 font-mono text-[10px] font-bold uppercase disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {exportingFormat === 'pdf' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <FileText className="w-3 h-3" />
                      )}
                      {exportingFormat === 'pdf' ? 'Building PDF…' : 'Export PDF'}
                    </button>
                  </div>
                </div>
              </section>

              {/* Custom Saved Scenarios (starts empty, opt-in Import Defaults) */}
              <section className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-950 dark:text-white">
                    02 · Saved URL scenarios ({customScenarios.length})
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddScenario((v) => {
                          const nextOpen = !v;
                          if (nextOpen && !newScenarioUrl && urlInput.trim()) {
                            setNewScenarioUrl(urlInput.trim());
                          }
                          return nextOpen;
                        });
                      }}
                      className="lg-pressable inline-flex items-center gap-1 border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 px-2 py-1 font-mono text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      {hasUrlInput ? 'Save / Add' : 'Add Scenario'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportModalOpen(true)}
                      className="lg-pressable inline-flex items-center gap-1 border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-1 font-mono text-[10px] font-bold uppercase text-indigo-700 dark:text-sky-300 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      Import Defaults
                    </button>
                  </div>
                </div>

                {showAddScenario && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={newScenarioLabel}
                      onChange={(e) => setNewScenarioLabel(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSaveCurrentScenario()}
                      placeholder="Label (e.g. Company Login)"
                      className="sm:w-48 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-xs focus:outline-none focus:border-emerald-500"
                    />
                    <input
                      type="text"
                      value={newScenarioUrl}
                      onChange={(e) => setNewScenarioUrl(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSaveCurrentScenario()}
                      placeholder="https://example.com"
                      className="flex-1 min-w-0 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-xs focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={savingScenario || !(newScenarioUrl.trim() || urlInput.trim())}
                      onClick={() => void handleSaveCurrentScenario()}
                      className="lg-pressable inline-flex items-center gap-1 bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 px-3 py-1.5 font-mono text-[10px] font-bold uppercase cursor-pointer shrink-0"
                    >
                      {savingScenario && <Loader2 className="w-3 h-3 animate-spin" />}
                      {savingScenario ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                )}

                {customScenarios.length === 0 ? (
                  <div className="border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 p-5 text-center space-y-2">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      No saved scenarios yet
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Enter any URL above to inspect and save it as your own scenario, or click <strong>Import Defaults</strong> to load starter examples.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {customScenarios.map((sc, idx) => {
                      const active = selectedScenarioId === sc.id;
                      const isSafe = sc.id === 'safe';
                      const staggerClass = `lg-stagger-${Math.min(idx + 1, 6)}`;
                      return (
                        <div
                          key={sc.id}
                          className={`lg-enter ${staggerClass} relative border p-3.5 transition-all ${
                            active
                              ? isSafe
                                ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/35 dark:border-emerald-400 shadow-[3px_3px_0px_#10B981]'
                                : 'border-rose-500 bg-rose-50 dark:bg-rose-950/35 dark:border-rose-400 shadow-[3px_3px_0px_#F43F5E]'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-slate-950 dark:hover:border-sky-400 hover:bg-white dark:hover:bg-slate-900'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={deletingScenarioId === sc.id}
                            onClick={() => void handleDeleteScenario(sc.id)}
                            aria-label={`Delete ${sc.label}`}
                            className="absolute top-2.5 right-2.5 p-0.5 text-slate-400 hover:text-rose-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                          >
                            {deletingScenarioId === sc.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                            ) : (
                              <X className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => applyScenario(sc)}
                            className="w-full text-left pr-5 cursor-pointer"
                          >
                            <div className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                              {sc.category}
                            </div>
                            <div className="text-sm font-extrabold mt-0.5 text-slate-950 dark:text-white">
                              {sc.label}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-snug break-all">
                              {sc.description}
                            </p>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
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
                    placeholder="filename.ext"
                  />
                  <span
                    className={`border px-2 py-1 font-mono text-[10px] font-bold uppercase whitespace-nowrap ${
                      !downloadTestName.trim()
                        ? 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        : downloadInspection.isDoubleExtension
                        ? 'border-rose-300 bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'
                        : downloadInspection.isRisky
                        ? 'border-amber-300 bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200'
                        : 'border-emerald-300 bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200'
                    }`}
                  >
                    {!downloadTestName.trim()
                      ? 'Ready'
                      : downloadInspection.isDoubleExtension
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
                  <span className="truncate font-semibold">
                    {hasUrlInput ? assessment.domainInfo.decodedHostname : 'No URL scanned yet'}
                  </span>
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
                  hasProAccess,
                  aiQuota,
                  onRefreshAiQuota: () => void refreshBillingStatus(),
                  signingIn,
                  signingOut,
                  syncing: cloudLoading,
                  displayName: user?.displayName,
                  email: user?.email,
                  photoURL: user?.photoURL,
                  totalScans: cloudTotalScans,
                  rulesCount: settings.allowList.length + settings.blockList.length,
                  onSignInClick: () => openLoginModal(),
                  onSignOutClick: () => void handleSignOutClick(),
                  onUpgradeClick: () => openPaywall(),
                  authNotice,
                  onDismissAuthNotice: dismissAuthNotice,
                }}
                onPreviewSettingsChange={handleSettingsChange}
                onPreviewTrust={handleTrust}
                onPreviewBlock={handleBlock}
                onPreviewDeepScan={handleDeepScan}
                onPreviewClearCache={clearAssessmentCache}
                onOpenFullRules={() => navigateToTab('rules')}
                onOpenImportDefaults={() => setImportModalOpen(true)}
                previewEmpty={!hasUrlInput}
              />

              {hasUrlInput && assessment.score >= 70 && (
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
                settings={settings}
                templatesVersion={templatesVersion}
                onBeforeScan={() => requireQuota('run AI message checks', 'ai_message')}
                onBeforePromoScript={() =>
                  requireQuota('generate AI promo scripts', 'ai_video_script')
                }
                onScanComplete={handleMessageScanSaved}
                onInspectUrl={(url) => {
                  navigate('/');
                  void handleCustomUrlAnalyze(url);
                }}
                onQrScanComplete={(payload, qrAssessment) => {
                  const topSig = qrAssessment.signals[0];
                  const topCategory: NewScanHistoryInput['topCategory'] =
                    qrAssessment.score < 30
                      ? 'SAFE'
                      : topSig?.layer === 3
                      ? 'FILE'
                      : topSig?.layer === 2
                      ? 'DOM'
                      : 'URL';
                  void persistScan({
                    url: qrAssessment.url.slice(0, 600),
                    rootDomain: qrAssessment.rootDomain,
                    decodedHostname: qrAssessment.domainInfo.decodedHostname,
                    score: qrAssessment.score,
                    level: qrAssessment.level,
                    topCategory,
                    source: 'url',
                    summary: `QR scan: ${qrAssessment.signals[0]?.title ?? 'No phishing or lookalike risks detected.'}`.slice(0, 400),
                    signalTitles: qrAssessment.signals.slice(0, 10).map((s) => s.title),
                  });
                  void persistLog({
                    type: 'qr_scan',
                    title: `QR scanned: ${qrAssessment.rootDomain}`,
                    detail: `Risk score ${qrAssessment.score}/100 (${qrAssessment.level}).`,
                    severity:
                      qrAssessment.level === 'high'
                        ? 'high'
                        : qrAssessment.level === 'caution'
                        ? 'warn'
                        : 'info',
                    domain: qrAssessment.rootDomain,
                    evidence: payload.slice(0, 280),
                  });
                }}
              />
            }
          />

          {/* ── ROUTE 3: Custom Wildcard Domain Rules & Custom Settings Manager ── */}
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
                onUpdateSettings={(partial) => void handleSettingsChange(partial)}
                onOpenImportDefaults={() => setImportModalOpen(true)}
                onResetAllBlank={handleResetAllBlank}
                onExportFullConfig={handleExportFullConfig}
                onImportFullConfigJson={handleImportFullConfigJson}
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
              hasUrlInput ? (
                <WarningView
                  compact
                  assessment={assessment}
                  onGoBack={() => navigate('/')}
                  onTrustAnyway={() => {
                    handleTrust(assessment.rootDomain);
                    navigate('/');
                  }}
                />
              ) : (
                <div className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#F43F5E] p-10 text-center space-y-4">
                  <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
                    No active warning yet
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                    Scan a URL on the Live Popup tab or import starter scenarios to preview how the blocked-site warning screen looks.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Link
                      to="/"
                      className="lg-pressable bg-slate-950 dark:bg-sky-500 text-white dark:text-slate-950 px-4 py-2 font-mono text-xs font-bold uppercase"
                    >
                      Go to Live Popup
                    </Link>
                    <button
                      type="button"
                      onClick={() => setImportModalOpen(true)}
                      className="lg-pressable bg-indigo-600 text-white px-4 py-2 font-mono text-xs font-bold uppercase cursor-pointer"
                    >
                      Import Defaults
                    </button>
                  </div>
                </div>
              )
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
                signingIn={signingIn}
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
                    {hasProAccess ? 'LinkGuard Pro Active' : 'Cloud Sync Active'}
                  </li>
                  <li>
                    <button
                      type="button"
                      disabled={hasProAccess && managingBilling}
                      onClick={() => (hasProAccess ? void handleManageBillingClick() : openPaywall())}
                      className="inline-flex items-center gap-1.5 font-bold text-indigo-700 dark:text-sky-400 hover:underline disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {hasProAccess && managingBilling && <Loader2 className="w-3 h-3 animate-spin" />}
                      {hasProAccess
                        ? managingBilling
                          ? 'Opening portal...'
                          : 'Manage Billing'
                        : 'Upgrade to Pro AI'}
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={() => void handleSignOutClick()}
                      className="inline-flex items-center gap-1.5 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {signingOut && <Loader2 className="w-3 h-3 animate-spin" />}
                      {signingOut ? 'Signing out...' : 'Sign Out'}
                    </button>
                  </li>
                </>
              ) : (
                <>
                  <li className="text-slate-500 dark:text-slate-400 tabular-nums">
                    {remainingFreeUses}/{freeLimit} free checks left
                  </li>
                  <li>
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={() => openLoginModal()}
                      className="inline-flex items-center gap-1.5 font-bold text-indigo-700 dark:text-sky-400 hover:underline disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {signingIn && <Loader2 className="w-3 h-3 animate-spin" />}
                      {signingIn ? 'Signing in...' : 'Sign In with Google'}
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
      <SubscriptionModal />
      <ImportDefaultsModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImport={handleImportDefaults}
      />

      {shortcutToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 border px-3.5 py-2 font-mono text-[11px] font-bold uppercase lg-enter max-w-[calc(100vw-2.5rem)] ${
            toastTone === 'error'
              ? 'border-rose-700 bg-rose-600 text-white shadow-[4px_4px_0px_#0F172A] dark:shadow-[4px_4px_0px_#FDA4AF]'
              : toastTone === 'auth_in'
              ? 'border-emerald-700 bg-emerald-500 text-slate-950 shadow-[4px_4px_0px_#0F172A] dark:shadow-[4px_4px_0px_#6EE7B7]'
              : toastTone === 'auth_out'
              ? 'border-amber-600 bg-amber-400 text-slate-950 shadow-[4px_4px_0px_#0F172A] dark:shadow-[4px_4px_0px_#FCD34D]'
              : 'border-slate-950 dark:border-sky-400 bg-slate-950 dark:bg-sky-500 text-white dark:text-slate-950 shadow-[4px_4px_0px_#6366F1]'
          }`}
        >
          {toastLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : toastTone === 'error' ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          ) : toastTone === 'auth_in' ? (
            <LogIn className="w-3.5 h-3.5 shrink-0" />
          ) : toastTone === 'auth_out' ? (
            <LogOut className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Keyboard className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="truncate">{shortcutToast}</span>
          {!toastLoading && (
            <button
              type="button"
              onClick={dismissToast}
              aria-label="Dismiss notification"
              className="ml-0.5 p-0.5 opacity-75 hover:opacity-100 cursor-pointer shrink-0 transition-opacity"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
