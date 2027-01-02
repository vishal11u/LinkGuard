import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Crown,
  FileJson,
  FileText,
  Loader2,
  LogIn,
  LogOut,
  Moon,
  PanelRightOpen,
  RefreshCw,
  Send,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CheckStatus,
  DEFAULT_SETTINGS,
  LinkGuardSettings,
  RiskAssessment,
  RuntimeEvent,
  TabSecurityState,
} from '../types/linkguard';
import { AiChatTurn, AiSiteBrief } from '../types/ai';
import { evaluateRisk, matchesDomainPattern, normalizeDomainEntry } from '../engine/riskEngine';
import { answerLocalQuestion, buildLocalSiteBrief } from '../engine/localExplainer';
import { getSettings, saveSettings, scanWithVirusTotal } from '../engine/storage';
import { exportAssessmentAsJson, exportAssessmentAsPdf } from '../engine/reportExporter';
import { applyDocumentTheme, resolveIsDarkTheme, subscribeSystemTheme } from '../engine/theme';
import {
  DEFAULT_CUSTOM_BRANDS,
  DEFAULT_CUSTOM_EXTENSIONS,
  DEFAULT_CUSTOM_PHRASES,
  DEFAULT_CUSTOM_TLDS,
  DEFAULT_RECOMMENDED_SETTINGS,
  DEFAULT_RULE_PACK,
} from '../data/defaults';
import {
  API_BASE_CHANGED_EVENT,
  API_BASE_STORAGE_KEY,
  getOptionalApiBase,
  isExtensionOrigin,
  loadStoredApiBaseUrl,
  requestAiSiteBrief,
  saveStoredApiBaseUrl,
  streamAiAdvisorAnswer,
} from '../engine/aiClient';
import {
  EXTENSION_ACCOUNT_STORAGE_KEY,
  EXTENSION_TOKEN_STORAGE_KEY,
  ExtensionAccountProfile,
  getStoredExtensionAccount,
  getStoredExtensionToken,
  openWebAppPage,
  saveExtensionAccount,
  saveExtensionToken,
} from '../engine/extensionAuth';
import { fetchBillingStatus } from '../engine/billingClient';
import { QuotaActionKind } from '../engine/deviceId';
import {
  AI_QUOTA_UPDATED_EVENT,
  AiQuotaSnapshot,
  AiQuotaUpdatedDetail,
  SUBSCRIPTION_REQUIRED_EVENT,
  SubscriptionRequiredDetail,
} from '../types/billing';
import {
  LINKGUARD_SHORTCUTS,
  formatShortcutKeys,
  isEditableTarget,
  matchLinkGuardShortcut,
} from '../engine/shortcuts';
import { getRiskHeatmapData, HeatmapBucket, recordRiskSample } from '../engine/riskHistory';
import { PixelAccentStrip, PixelScore, PixelShieldMark } from '../components/PixelAssets';
import { RiskHeatmap } from '../components/RiskHeatmap';
import { SettingsPanel } from './SettingsPanel';

type PopupTab = 'scan' | 'ai' | 'alerts' | 'rules';

export interface PopupAuthNotice {
  id: number;
  type: 'signing_in' | 'signed_in' | 'signing_out' | 'signed_out' | 'error';
  message: string;
  detail?: string;
  loading?: boolean;
}

type NoticeTone = 'default' | 'success' | 'info' | 'warn' | 'error';

interface PopupNotice {
  message: string;
  tone: NoticeTone;
  loading?: boolean;
}

interface PopupAppProps {
  previewAssessment?: RiskAssessment;
  previewEvents?: RuntimeEvent[];
  previewSettings?: LinkGuardSettings;
  onPreviewSettingsChange?: (partial: Partial<LinkGuardSettings>) => void;
  onPreviewTrust?: (domain: string) => void;
  onPreviewBlock?: (domain: string) => void;
  onPreviewDeepScan?: () => Promise<string | null>;
  onPreviewClearCache?: () => void;
  isStandaloneExtension?: boolean;
  mode?: 'popup' | 'sidepanel';
  darkMode?: boolean;
  heatmapFilterRiskOnly?: boolean;
  onHeatmapFilterChange?: (riskOnly: boolean) => void;
  onRequireQuota?: (actionLabel: string, kind?: QuotaActionKind) => boolean | Promise<boolean>;
  onAiBriefComplete?: (assessment: RiskAssessment, brief: AiSiteBrief) => void;
  onAiQuestionComplete?: (question: string, assessment: RiskAssessment | null) => void;
  accountStatus?: {
    isSignedIn: boolean;
    remainingFreeUses: number;
    freeLimit: number;
    hasProAccess?: boolean;
    aiQuota?: AiQuotaSnapshot | null;
    onRefreshAiQuota?: () => void;
    signingIn?: boolean;
    signingOut?: boolean;
    syncing?: boolean;
    displayName?: string | null;
    email?: string | null;
    photoURL?: string | null;
    totalScans?: number;
    rulesCount?: number;
    onSignInClick: () => void;
    onSignOutClick?: () => void;
    onUpgradeClick?: () => void;
    authNotice?: PopupAuthNotice | null;
    onDismissAuthNotice?: () => void;
  };
  onOpenFullRules?: () => void;
  onOpenImportDefaults?: () => void;
  previewEmpty?: boolean;
  externalDeepScanTrigger?: number;
  onDeepScanTriggerConsumed?: () => void;
}

const CHECK_CODES: Record<string, string> = {
  url: 'URL',
  rdap: 'AGE',
  form: 'DOM',
  trap: 'TRAP',
  runtime: 'FILE',
};

function getTagProps(status: CheckStatus): { label: string; className: string } {
  if (status === 'fail')
    return {
      label: 'High Risk',
      className: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/40',
    };
  if (status === 'warn')
    return {
      label: 'Caution',
      className: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40',
    };
  if (status === 'pass')
    return {
      label: 'Safe',
      className: 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-500/40',
    };
  if (status === 'pending')
    return {
      label: 'Checking',
      className: 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-500/40',
    };
  return {
    label: 'Info',
    className: 'bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-500/40',
  };
}

function getSeverityTag(severity: RuntimeEvent['severity']): { label: string; className: string } {
  if (severity === 'high')
    return {
      label: 'High Risk',
      className: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/40',
    };
  if (severity === 'warn')
    return {
      label: 'Caution',
      className: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40',
    };
  return {
    label: 'Verified',
    className: 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-500/40',
  };
}

function formatEventTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function getCheckMeta(checkId: string, assessment: RiskAssessment): string {
  if (checkId === 'url') {
    if (assessment.domainInfo.isPunycode) return 'Punycode';
    if (assessment.domainInfo.hasUserinfoAt) return '@ trick';
    if (assessment.domainInfo.brandMatchType === 'official') return 'Verified';
    return 'Layer 1';
  }
  if (checkId === 'rdap') {
    if (assessment.rdap?.status === 'ok' && typeof assessment.rdap.ageDays === 'number') {
      const days = assessment.rdap.ageDays;
      return days >= 365 ? `RDAP · ${Math.floor(days / 365)}y old` : `RDAP · ${days}d old`;
    }
    return 'RDAP';
  }
  if (checkId === 'form') {
    const count =
      (assessment.pageReport?.passwordFieldCount ?? 0) +
      (assessment.pageReport?.otpFieldCount ?? 0) +
      (assessment.pageReport?.cardFieldCount ?? 0);
    return count > 0 ? `${count} input${count === 1 ? '' : 's'}` : 'Layer 2';
  }
  if (checkId === 'trap') {
    const hits =
      (assessment.pageReport?.clickjackOverlays.length ?? 0) +
      (assessment.pageReport?.bitbAlerts?.length ?? 0) +
      (assessment.pageReport?.scarewareMatches.length ?? 0);
    return hits > 0 ? `${hits} flag${hits === 1 ? '' : 's'}` : 'Layer 2';
  }
  return 'Layer 3';
}

export function PopupApp({
  previewAssessment,
  previewEvents,
  previewSettings,
  onPreviewSettingsChange,
  onPreviewTrust,
  onPreviewBlock,
  onPreviewDeepScan,
  onPreviewClearCache,
  isStandaloneExtension = false,
  mode = 'popup',
  darkMode = false,
  heatmapFilterRiskOnly,
  onHeatmapFilterChange,
  onRequireQuota,
  onAiBriefComplete,
  onAiQuestionComplete,
  accountStatus,
  onOpenFullRules,
  onOpenImportDefaults,
  previewEmpty = false,
  externalDeepScanTrigger,
  onDeepScanTriggerConsumed,
}: PopupAppProps) {
  const isSidePanel = mode === 'sidepanel';
  const isControlled = Boolean(previewAssessment && previewSettings);

  const [activeTab, setActiveTab] = useState<PopupTab>(() => {
    if (typeof window === 'undefined') return 'scan';
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab === 'rules' || tab === 'alerts' || tab === 'ai' ? tab : 'scan';
  });
  const [settings, setSettings] = useState<LinkGuardSettings>(previewSettings ?? DEFAULT_SETTINGS);
  const [assessment, setAssessment] = useState<RiskAssessment | null>(previewAssessment ?? null);
  const [events, setEvents] = useState<RuntimeEvent[]>(previewEvents ?? []);
  const [heatmapData, setHeatmapData] = useState<HeatmapBucket[]>([]);
  const [loading, setLoading] = useState(!isControlled);
  const [isInternalPage, setIsInternalPage] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deepScanning, setDeepScanning] = useState(false);
  const [notice, setNotice] = useState<PopupNotice | null>(null);
  const [extAuthBanner, setExtAuthBanner] = useState<PopupAuthNotice | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const extBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const extBannerSeqRef = useRef(0);
  const extAccountInitRef = useRef(false);
  const prevExtSignedInRef = useRef(false);
  const localExtSignOutRef = useRef(false);
  const lastPropAuthNoticeIdRef = useRef<number>(0);

  // Live AI Copilot State
  const [aiBrief, setAiBrief] = useState<AiSiteBrief | null>(null);
  const [aiBriefLoading, setAiBriefLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiLockedMessage, setAiLockedMessage] = useState<string | null>(null);
  const [chatQuestion, setChatQuestion] = useState('');
  const [chatTurns, setChatTurns] = useState<AiChatTurn[]>([]);
  const [chatStreaming, setChatStreaming] = useState(false);
  const [extAccount, setExtAccount] = useState<ExtensionAccountProfile | null>(null);
  const [extHasToken, setExtHasToken] = useState(false);
  const [extProVerified, setExtProVerified] = useState<boolean | null>(null);
  const [extAiQuota, setExtAiQuota] = useState<AiQuotaSnapshot | null>(null);
  const [extProChecking, setExtProChecking] = useState(false);
  const [apiBase, setApiBase] = useState<string | null>(() => getOptionalApiBase());
  const [serverUrlDraft, setServerUrlDraft] = useState('');
  const [serverUrlError, setServerUrlError] = useState<string | null>(null);
  const [editingServerUrl, setEditingServerUrl] = useState(false);
  const [signingOutExt, setSigningOutExt] = useState(false);
  const [trustBusy, setTrustBusy] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [importingDefaults, setImportingDefaults] = useState(false);
  const [savingServerUrl, setSavingServerUrl] = useState(false);
  const [clearingServerUrl, setClearingServerUrl] = useState(false);
  const [toggleEnabledBusy, setToggleEnabledBusy] = useState(false);
  const [toggleSoundBusy, setToggleSoundBusy] = useState(false);
  const [exportingReport, setExportingReport] = useState<'json' | 'pdf' | null>(null);
  const [pendingLinkScanUrl, setPendingLinkScanUrl] = useState<string | null>(null);
  const activeTabBackupRef = useRef<{ assessment: RiskAssessment; events: RuntimeEvent[] } | null>(null);
  const eventsRef = useRef<RuntimeEvent[]>(events);
  eventsRef.current = events;
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    resolveIsDarkTheme('system')
  );

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (extBannerTimerRef.current) clearTimeout(extBannerTimerRef.current);
    };
  }, []);

  const dismissNotice = () => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNotice(null);
  };

  const dismissExtAuthBanner = () => {
    if (extBannerTimerRef.current) {
      clearTimeout(extBannerTimerRef.current);
      extBannerTimerRef.current = null;
    }
    setExtAuthBanner(null);
  };

  const showExtAuthBanner = (
    type: PopupAuthNotice['type'],
    message: string,
    detail?: string,
    loading = false
  ) => {
    if (extBannerTimerRef.current) {
      clearTimeout(extBannerTimerRef.current);
      extBannerTimerRef.current = null;
    }
    const next: PopupAuthNotice = {
      id: ++extBannerSeqRef.current,
      type,
      message,
      detail,
      loading,
    };
    setExtAuthBanner(next);
    if (!loading) {
      const delay = type === 'error' ? 5800 : 4500;
      extBannerTimerRef.current = setTimeout(() => {
        setExtAuthBanner((curr) => (curr?.id === next.id ? null : curr));
        extBannerTimerRef.current = null;
      }, delay);
    }
  };

  // Sync runtime-configured server URL inside the standalone Chrome extension
  useEffect(() => {
    void loadStoredApiBaseUrl().then((saved) => {
      setServerUrlDraft(saved);
      setApiBase(getOptionalApiBase());
    });
    const onApiBaseChange = () => setApiBase(getOptionalApiBase());
    const onSubRequired = (evt: Event) => {
      const detail = (evt as CustomEvent<SubscriptionRequiredDetail>).detail;
      setAiLockedMessage(
        detail?.message || 'An active LinkGuard Pro subscription is required for AI features.'
      );
      setAiError(null);
    };
    const onAiQuotaUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<AiQuotaUpdatedDetail>).detail;
      if (!detail) return;
      setExtAiQuota((prev) => {
        if (detail.aiQuota) return detail.aiQuota;
        if (!prev) return prev;
        const nextDailyRemaining =
          typeof detail.dailyRemaining === 'number' ? detail.dailyRemaining : prev.dailyRemaining;
        const nextMonthlyRemaining =
          typeof detail.monthlyRemaining === 'number' ? detail.monthlyRemaining : prev.monthlyRemaining;
        const nextVideoRemaining =
          typeof detail.videoScriptsRemaining === 'number'
            ? detail.videoScriptsRemaining
            : prev.videoScriptsRemaining;
        return {
          ...prev,
          dailyRemaining: nextDailyRemaining,
          dailyUsed: Math.max(0, prev.dailyLimit - nextDailyRemaining),
          monthlyRemaining: nextMonthlyRemaining,
          monthlyUsed: Math.max(0, prev.monthlyLimit - nextMonthlyRemaining),
          videoScriptsRemaining: nextVideoRemaining,
          videoScriptsUsed: Math.max(0, prev.videoScriptsLimit - nextVideoRemaining),
        };
      });
    };
    window.addEventListener(API_BASE_CHANGED_EVENT, onApiBaseChange);
    window.addEventListener(SUBSCRIPTION_REQUIRED_EVENT, onSubRequired);
    window.addEventListener(AI_QUOTA_UPDATED_EVENT, onAiQuotaUpdated);
    return () => {
      window.removeEventListener(API_BASE_CHANGED_EVENT, onApiBaseChange);
      window.removeEventListener(SUBSCRIPTION_REQUIRED_EVENT, onSubRequired);
      window.removeEventListener(AI_QUOTA_UPDATED_EVENT, onAiQuotaUpdated);
    };
  }, []);

  const effectiveDarkMode = isControlled
    ? darkMode
    : settings.theme === 'system'
    ? systemPrefersDark
    : settings.theme === 'dark';

  // Keep standalone extension popup theme synced with saved setting & OS preference
  useEffect(() => {
    if (isControlled) return;
    applyDocumentTheme(settings.theme);
  }, [isControlled, settings.theme, systemPrefersDark]);

  useEffect(() => {
    if (isControlled) return;
    return subscribeSystemTheme((prefersDark) => {
      setSystemPrefersDark(prefersDark);
    });
  }, [isControlled]);

  // Live-sync theme/settings changes written by the web app into chrome.storage.local
  useEffect(() => {
    if (isControlled) return;
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return;
    const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === 'local' && changes.lg_settings?.newValue) {
        const next = changes.lg_settings.newValue as Partial<LinkGuardSettings>;
        if (next && typeof next === 'object') {
          setSettings((prev) => ({ ...prev, ...next }));
        }
      }
      if (area === 'local' && changes[API_BASE_STORAGE_KEY]) {
        void loadStoredApiBaseUrl().then((saved) => {
          setServerUrlDraft(saved);
          setApiBase(getOptionalApiBase());
        });
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [isControlled]);

  // Load rolling 7-day heatmap data initially
  useEffect(() => {
    getRiskHeatmapData().then(setHeatmapData);
  }, []);

  const refreshExtensionProStatus = async (showFeedback = false) => {
    if (!isStandaloneExtension || accountStatus) return;
    setExtProChecking(true);
    try {
      const [acct, token] = await Promise.all([
        getStoredExtensionAccount(),
        getStoredExtensionToken(),
      ]);
      if (!extAccountInitRef.current) {
        extAccountInitRef.current = true;
        prevExtSignedInRef.current = Boolean(acct);
      }
      setExtAccount(acct);
      setExtHasToken(Boolean(token));
      if (!token) {
        setExtProVerified(false);
        if (showFeedback) showNotice('Sign in on web app to connect AI');
        return;
      }
      if (getOptionalApiBase() === null) {
        setExtProVerified(null);
        if (showFeedback) showNotice('Connect AI server URL first');
        return;
      }
      const status = await fetchBillingStatus();
      const active = Boolean(status?.subscription?.active);
      setExtProVerified(active);
      if (status?.aiQuota) {
        setExtAiQuota(status.aiQuota);
      } else if (!active) {
        setExtAiQuota(null);
      }
      if (active) {
        setAiLockedMessage(null);
        setAiError(null);
      }
      if (showFeedback) {
        showNotice(active ? 'Pro Active — AI unlocked' : 'LinkGuard Pro required for AI');
      }
    } finally {
      setExtProChecking(false);
    }
  };

  // Load & subscribe to synced web-app account profile + extension AI session token
  useEffect(() => {
    if (!isStandaloneExtension || accountStatus) return;
    void refreshExtensionProStatus(false);
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
        if (area === 'local' && changes[EXTENSION_ACCOUNT_STORAGE_KEY]) {
          const next = changes[EXTENSION_ACCOUNT_STORAGE_KEY].newValue;
          const profile = next && typeof next === 'object' ? (next as ExtensionAccountProfile) : null;
          setExtAccount(profile);
          if (extAccountInitRef.current) {
            const wasSignedIn = prevExtSignedInRef.current;
            const nowSignedIn = Boolean(profile);
            prevExtSignedInRef.current = nowSignedIn;
            if (!wasSignedIn && nowSignedIn && profile) {
              const label = profile.displayName || profile.email || 'your account';
              showExtAuthBanner('signed_in', `Signed in as ${label}`, 'Account & rules synced from web app.');
              showNotice(`Signed in as ${label}`, { tone: 'success', durationMs: 4200 });
            } else if (wasSignedIn && !nowSignedIn && !localExtSignOutRef.current) {
              showExtAuthBanner('signed_out', 'Signed out of LinkGuard', 'Local protection stays active.');
              showNotice('Signed out from LinkGuard', { tone: 'warn', durationMs: 4200 });
            }
          }
        }
        if (area === 'local' && changes[EXTENSION_TOKEN_STORAGE_KEY]) {
          void refreshExtensionProStatus(false);
        }
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    }
  }, [isStandaloneExtension, accountStatus, apiBase]);

  const effectiveHasPro = accountStatus
    ? Boolean(accountStatus.hasProAccess)
    : Boolean(extProVerified ?? (extHasToken && extAccount?.hasProAccess));
  const activeAiQuota = effectiveHasPro ? (accountStatus?.aiQuota ?? extAiQuota) : null;
  const aiQuotaExhausted = Boolean(
    activeAiQuota && (activeAiQuota.dailyRemaining <= 0 || activeAiQuota.monthlyRemaining <= 0)
  );

  useEffect(() => {
    if (effectiveHasPro && aiLockedMessage) {
      setAiLockedMessage(null);
    }
  }, [effectiveHasPro, aiLockedMessage]);

  const effectiveAccountStatus: PopupAppProps['accountStatus'] =
    accountStatus ??
    (isStandaloneExtension
      ? {
          isSignedIn: Boolean(extAccount),
          remainingFreeUses: 0,
          freeLimit: 0,
          hasProAccess: effectiveHasPro,
          displayName: extAccount?.displayName,
          email: extAccount?.email,
          photoURL: extAccount?.photoURL,
          totalScans: extAccount?.totalScans,
          rulesCount: extAccount?.rulesCount ?? settings.allowList.length + settings.blockList.length,
          onSignInClick: () => {
            showNotice('Opening web app to sign in...', { tone: 'info', durationMs: 3600 });
            openWebAppPage('/?from=extension');
          },
          onUpgradeClick: () => openWebAppPage('/?upgrade=pro'),
          signingOut: signingOutExt,
          onSignOutClick: () => {
            if (signingOutExt) return;
            setSigningOutExt(true);
            localExtSignOutRef.current = true;
            showExtAuthBanner('signing_out', 'Signing out...', 'Clearing extension session.', true);
            showNotice('Signing out...', { tone: 'info', loading: true, persist: true });
            void (async () => {
              try {
                if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
                  await chrome.runtime.sendMessage({ type: 'LG_SIGN_OUT_ACCOUNT' }).catch(() => {});
                } else {
                  await Promise.all([saveExtensionAccount(null), saveExtensionToken(null)]);
                }
                prevExtSignedInRef.current = false;
                setExtAccount(null);
                setExtHasToken(false);
                setExtProVerified(false);
                showExtAuthBanner('signed_out', 'Signed out of LinkGuard', 'Local protection stays active.');
                showNotice('Signed out — local protection active', { tone: 'warn', durationMs: 4200 });
              } catch {
                showExtAuthBanner('error', 'Could not sign out', 'Please try again.');
                showNotice('Sign-out failed', { tone: 'error', durationMs: 4500 });
              } finally {
                setSigningOutExt(false);
                localExtSignOutRef.current = false;
              }
            })();
          },
        }
      : undefined);

  // Mirror workbench AuthNotice into the popup toast strip instantaneously
  useEffect(() => {
    const incoming = accountStatus?.authNotice;
    if (!incoming) return;
    if (lastPropAuthNoticeIdRef.current === incoming.id) return;
    lastPropAuthNoticeIdRef.current = incoming.id;
    const tone: NoticeTone =
      incoming.type === 'error'
        ? 'error'
        : incoming.type === 'signing_out' || incoming.type === 'signed_out'
        ? 'warn'
        : incoming.type === 'signing_in'
        ? 'info'
        : 'success';
    showNotice(incoming.message, {
      tone,
      loading: Boolean(incoming.loading),
      persist: Boolean(incoming.loading),
      durationMs: incoming.type === 'error' ? 5200 : 4200,
    });
  }, [accountStatus?.authNotice]);

  const activeAuthBanner = accountStatus?.authNotice ?? extAuthBanner;
  const handleDismissAuthBanner = accountStatus?.authNotice
    ? accountStatus.onDismissAuthNotice
    : dismissExtAuthBanner;

  // Update real-time heatmap whenever the inspected URL or risk score changes
  useEffect(() => {
    if (previewAssessment) {
      setAssessment(previewAssessment);
      setAiBrief(null);
      setAiError(null);
      setChatTurns([]);
      const topSig = previewAssessment.signals[0];
      const cat: 'URL' | 'DOM' | 'FILE' | 'SAFE' =
        previewAssessment.score < 30
          ? 'SAFE'
          : topSig?.layer === 3
          ? 'FILE'
          : topSig?.layer === 2
          ? 'DOM'
          : 'URL';
      if (previewAssessment.rootDomain && previewAssessment.rootDomain !== 'example.local') {
        recordRiskSample(previewAssessment.score, cat).then(setHeatmapData);
      }
    }
  }, [previewAssessment?.url, previewAssessment?.score]);

  useEffect(() => {
    if (previewEvents) setEvents(previewEvents);
  }, [previewEvents]);

  useEffect(() => {
    if (previewSettings) setSettings(previewSettings);
  }, [previewSettings]);

  // Load real tab state in extension mode
  useEffect(() => {
    if (isControlled) return;
    const hasRuntime = typeof chrome !== 'undefined' && Boolean(chrome.runtime?.sendMessage);
    if (!hasRuntime) {
      getSettings().then((s) => {
        setSettings(s);
        setAssessment(evaluateRisk({ url: window.location.href, settings: s }));
        setLoading(false);
      });
      return;
    }

    chrome.runtime
      .sendMessage({ type: 'LG_GET_TAB_STATE' })
      .then((res: any) => {
        if (res?.settings) setSettings(res.settings);
        if (res?.isInternalPage) {
          setIsInternalPage(true);
          setAssessment(null);
        } else if (res?.state) {
          const tabState = res.state as TabSecurityState;
          setAssessment(tabState.assessment);
          setEvents(tabState.events ?? []);
          const firstFlagged = tabState.assessment.checks.find(
            (c) => c.status === 'fail' || c.status === 'warn'
          );
          if (firstFlagged) setExpandedId(firstFlagged.id);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [isControlled]);

  // Consume pending shortcut commands & listen for live chrome.commands updates
  useEffect(() => {
    if (isControlled) return;
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;

    const sessionStore = chrome.storage?.session ?? chrome.storage?.local;
    if (sessionStore) {
      sessionStore
        .get('lg_pending_command')
        .then((data) => {
          const pending = data?.lg_pending_command as
            | { action?: string; timestamp?: number; notice?: string }
            | undefined;
          if (!pending?.action || !pending.timestamp) return;
          if (Date.now() - pending.timestamp > 15_000) return;
          sessionStore.remove('lg_pending_command').catch(() => {});
          if (pending.action === 'open-rules') {
            setActiveTab('rules');
            showNotice('Opened Rules via shortcut');
          } else if (pending.action === 'deep-scan') {
            setActiveTab('scan');
            setDeepScanning(true);
            showNotice('Running Deep Scan…');
          } else if (pending.action === 'deep-scan-done') {
            setActiveTab('scan');
            setDeepScanning(false);
            if (pending.notice) showNotice(pending.notice);
          }
        })
        .catch(() => {});
    }

    const onCommandMessage = (message: any) => {
      if (!message || message.type !== 'LG_COMMAND_EVENT') return;
      if (message.action === 'open-rules') {
        setActiveTab('rules');
        showNotice('Opened Rules via shortcut');
      } else if (message.action === 'deep-scan-done') {
        setDeepScanning(false);
        if (message.state?.assessment) {
          setAssessment(message.state.assessment);
          setEvents(message.state.events ?? []);
        }
        if (message.virusTotal?.error) {
          showNotice(message.virusTotal.error);
        } else if (message.error) {
          showNotice(message.error);
        } else {
          showNotice('VirusTotal Deep Scan updated');
        }
      }
    };

    chrome.runtime.onMessage.addListener(onCommandMessage);
    return () => {
      chrome.runtime.onMessage.removeListener(onCommandMessage);
    };
  }, [isControlled]);

  // Consume right-click "Scan Link with LinkGuard" pre-click assessments
  useEffect(() => {
    if (isControlled) return;
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;

    const applyPendingScan = (payload: { url?: string; assessment?: RiskAssessment; scannedAt?: number } | undefined) => {
      if (!payload?.url || !payload.assessment) return;
      if (payload.scannedAt && Date.now() - payload.scannedAt > 5 * 60 * 1000) return;
      setAssessment((curr) => {
        if (curr && !activeTabBackupRef.current) {
          activeTabBackupRef.current = { assessment: curr, events: eventsRef.current };
        }
        return payload.assessment!;
      });
      setPendingLinkScanUrl(payload.url);
      setActiveTab('scan');
      const firstFlagged = payload.assessment.checks.find((c) => c.status === 'fail' || c.status === 'warn');
      if (firstFlagged) setExpandedId(firstFlagged.id);
    };

    chrome.storage.local
      .get('lg_pending_link_scan')
      .then((res) => {
        const payload = res?.lg_pending_link_scan as
          | { url?: string; assessment?: RiskAssessment; scannedAt?: number }
          | undefined;
        if (payload?.url && payload.assessment) {
          applyPendingScan(payload);
        }
      })
      .catch(() => {});

    if (!chrome.runtime?.onMessage) return;
    const onPendingScanMsg = (message: any) => {
      if (message?.type !== 'LG_PENDING_LINK_SCAN' || !message.payload) return;
      applyPendingScan(message.payload);
    };
    chrome.runtime.onMessage.addListener(onPendingScanMsg);
    return () => {
      chrome.runtime.onMessage.removeListener(onPendingScanMsg);
    };
  }, [isControlled]);

  const handleReturnToActiveTab = async () => {
    setPendingLinkScanUrl(null);
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.remove('lg_pending_link_scan').catch(() => {});
    }
    if (activeTabBackupRef.current) {
      setAssessment(activeTabBackupRef.current.assessment);
      setEvents(activeTabBackupRef.current.events);
      activeTabBackupRef.current = null;
      return;
    }
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const res: any = await chrome.runtime.sendMessage({ type: 'LG_GET_TAB_STATE' }).catch(() => null);
      if (res?.state) {
        setAssessment(res.state.assessment);
        setEvents(res.state.events ?? []);
      }
    }
  };

  const handleDockToSidePanel = async () => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    try {
      const res: any = await chrome.runtime.sendMessage({ type: 'LG_OPEN_SIDE_PANEL' });
      if (res?.ok) {
        window.close();
      } else {
        showNotice('Side Panel unavailable on this tab', { tone: 'warn' });
      }
    } catch {
      showNotice('Could not open Side Panel', { tone: 'error' });
    }
  };

  const showNotice = (
    msg: string,
    options?: { tone?: NoticeTone; loading?: boolean; persist?: boolean; durationMs?: number }
  ) => {
    setNotice({
      message: msg,
      tone: options?.tone ?? 'default',
      loading: Boolean(options?.loading),
    });
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    if (!options?.persist) {
      noticeTimerRef.current = setTimeout(() => {
        setNotice(null);
        noticeTimerRef.current = null;
      }, options?.durationMs ?? 3200);
    }
  };

  const handleUpdateSettings = async (partial: Partial<LinkGuardSettings>) => {
    if (isControlled && onPreviewSettingsChange) {
      onPreviewSettingsChange(partial);
      return;
    }
    if (partial.theme) {
      setSettings((prev) => ({ ...prev, theme: partial.theme! }));
      applyDocumentTheme(partial.theme);
    }
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const res: any = await chrome.runtime.sendMessage({ type: 'LG_UPDATE_SETTINGS', settings: partial });
      if (res?.settings) setSettings(res.settings);
      if (res?.state?.assessment) setAssessment(res.state.assessment);
      return;
    }
    const next = await saveSettings(partial);
    setSettings(next);
  };

  const soundAlertsEnabled = settings.soundAlertsEnabled !== false;

  const playAlertChime = () => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
      setTimeout(() => void ctx.close().catch(() => undefined), 250);
    } catch {
      // AudioContext unavailable or blocked
    }
  };

  const handleToggleLinkScanning = async () => {
    if (toggleEnabledBusy) return;
    setToggleEnabledBusy(true);
    const nextEnabled = !settings.enabled;
    try {
      await handleUpdateSettings({ enabled: nextEnabled });
      showNotice(nextEnabled ? 'Link scanning enabled' : 'Link scanning paused', {
        tone: nextEnabled ? 'success' : 'warn',
      });
    } finally {
      setToggleEnabledBusy(false);
    }
  };

  const handleToggleSoundAlerts = async () => {
    if (toggleSoundBusy) return;
    setToggleSoundBusy(true);
    const nextSound = !soundAlertsEnabled;
    try {
      await handleUpdateSettings({ soundAlertsEnabled: nextSound });
      if (nextSound) playAlertChime();
      showNotice(nextSound ? 'Sound alerts enabled' : 'Sound alerts muted', {
        tone: nextSound ? 'info' : 'default',
      });
    } finally {
      setToggleSoundBusy(false);
    }
  };

  const handleTogglePopupTheme = () => {
    const nextTheme = effectiveDarkMode ? 'light' : 'dark';
    void handleUpdateSettings({ theme: nextTheme });
    showNotice(nextTheme === 'dark' ? 'Dark mode enabled' : 'Light mode enabled', {
      tone: 'info',
    });
  };

  const handleImportDefaultsClick = async () => {
    if (onOpenImportDefaults) {
      onOpenImportDefaults();
      return;
    }
    if (importingDefaults) return;
    setImportingDefaults(true);
    try {
      const existingNames = new Set((settings.customBrands ?? []).map((b) => b.name.toLowerCase()));
      await handleUpdateSettings({
        ...DEFAULT_RECOMMENDED_SETTINGS,
        allowList: Array.from(new Set([...settings.allowList, ...DEFAULT_RULE_PACK.allowList])).slice(0, 50),
        blockList: Array.from(new Set([...settings.blockList, ...DEFAULT_RULE_PACK.blockList])).slice(0, 50),
        customRiskyTlds: Array.from(new Set([...(settings.customRiskyTlds ?? []), ...DEFAULT_CUSTOM_TLDS])),
        customRiskyExtensions: Array.from(
          new Set([...(settings.customRiskyExtensions ?? []), ...DEFAULT_CUSTOM_EXTENSIONS])
        ),
        customScarewarePhrases: Array.from(
          new Set([...(settings.customScarewarePhrases ?? []), ...DEFAULT_CUSTOM_PHRASES])
        ),
        customBrands: [
          ...(settings.customBrands ?? []),
          ...DEFAULT_CUSTOM_BRANDS.filter((b) => !existingNames.has(b.name.toLowerCase())),
        ],
      });
      showNotice('Starter defaults imported');
    } finally {
      setImportingDefaults(false);
    }
  };

  const currentRootDomain =
    !previewEmpty && assessment?.rootDomain
      ? normalizeDomainEntry(assessment.rootDomain)
      : '';
  const isExactWhitelisted =
    Boolean(currentRootDomain) &&
    settings.allowList.some((entry) => normalizeDomainEntry(entry) === currentRootDomain);
  const isPatternWhitelisted =
    Boolean(currentRootDomain) &&
    !isExactWhitelisted &&
    settings.allowList.some((entry) => matchesDomainPattern(currentRootDomain, entry));
  const isWhitelisted = isExactWhitelisted || isPatternWhitelisted;

  const handleTrust = async () => {
    if (!assessment || previewEmpty) return;
    const domain = normalizeDomainEntry(assessment.rootDomain);
    if (!domain) return;
    if (!settings.allowList.some((entry) => normalizeDomainEntry(entry) === domain) && settings.allowList.length >= 50) {
      showNotice('Allow List limit (50) reached');
      return;
    }
    if (isControlled && onPreviewTrust) {
      onPreviewTrust(domain);
      showNotice(`Whitelisted ${domain}`);
      return;
    }
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const res: any = await chrome.runtime.sendMessage({
        type: 'LG_TRUST_DOMAIN',
        domain,
        url: assessment.url,
      });
      if (res?.settings) setSettings(res.settings);
      if (res?.state) {
        setAssessment(res.state.assessment);
        setEvents(res.state.events ?? []);
      }
      showNotice(`Whitelisted ${domain}`);
      return;
    }
    const allowList = Array.from(new Set([...settings.allowList, domain]));
    const blockList = settings.blockList.filter((d) => normalizeDomainEntry(d) !== domain);
    const next = await saveSettings({ allowList, blockList });
    setSettings(next);
    setAssessment(evaluateRisk({ url: assessment.url, settings: next, rdap: assessment.rdap, pageReport: assessment.pageReport, runtimeEvents: events }));
    showNotice(`Whitelisted ${domain}`);
  };

  const handleToggleWhitelist = async () => {
    if (!assessment || previewEmpty || !currentRootDomain || trustBusy) return;
    setTrustBusy(true);
    try {
      if (isExactWhitelisted) {
        const allowList = settings.allowList.filter(
          (entry) => normalizeDomainEntry(entry) !== currentRootDomain
        );
        await handleUpdateSettings({ allowList });
        if (!isControlled && !(typeof chrome !== 'undefined' && chrome.runtime?.sendMessage)) {
          const next = { ...settings, allowList };
          setAssessment(evaluateRisk({ url: assessment.url, settings: next, rdap: assessment.rdap, pageReport: assessment.pageReport, runtimeEvents: events }));
        }
        showNotice(`Removed ${currentRootDomain} from Allow List`);
        return;
      }
      if (isPatternWhitelisted) {
        showNotice(`Matched by wildcard rule in Allow List`);
        return;
      }
      await handleTrust();
    } finally {
      setTrustBusy(false);
    }
  };

  const handleBlock = async () => {
    if (!assessment || blockBusy) return;
    setBlockBusy(true);
    try {
      if (isControlled && onPreviewBlock) {
        onPreviewBlock(assessment.rootDomain);
        showNotice(`Blocked ${assessment.rootDomain}`);
        return;
      }
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        const res: any = await chrome.runtime.sendMessage({
          type: 'LG_BLOCK_DOMAIN',
          domain: assessment.rootDomain,
        });
        if (res?.settings) setSettings(res.settings);
        if (res?.state) {
          setAssessment(res.state.assessment);
          setEvents(res.state.events ?? []);
        }
        showNotice(`Added ${assessment.rootDomain} to Block List`);
      }
    } finally {
      setBlockBusy(false);
    }
  };

  const handleDeepScan = async () => {
    if (!assessment) return;
    if (onRequireQuota && !(await onRequireQuota('run unlimited Deep Scans', 'deep_scan'))) return;
    setDeepScanning(true);
    try {
      if (isControlled && onPreviewDeepScan) {
        const msg = await onPreviewDeepScan();
        if (msg) showNotice(msg);
        return;
      }
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        const res: any = await chrome.runtime.sendMessage({ type: 'LG_RUN_DEEP_SCAN' });
        if (res?.virusTotal?.error) {
          showNotice(res.virusTotal.error);
        } else if (res?.state) {
          setAssessment(res.state.assessment);
          setEvents(res.state.events ?? []);
          showNotice('VirusTotal Deep Scan updated');
        } else if (res?.error) {
          showNotice(res.error);
        }
        return;
      }
      const vt = await scanWithVirusTotal(assessment.url, settings.virusTotalApiKey);
      showNotice(vt.error ?? `Scan complete: ${vt.malicious} malicious hits`);
    } finally {
      setDeepScanning(false);
    }
  };

  // Keep a ref to latest handlers for global keyboard shortcuts without re-subscribing
  const handleDeepScanRef = useRef(handleDeepScan);
  handleDeepScanRef.current = handleDeepScan;
  const onOpenFullRulesRef = useRef(onOpenFullRules);
  onOpenFullRulesRef.current = onOpenFullRules;

  // Trigger Deep Scan when invoked from the web workbench shortcut (including after route change)
  const onDeepScanConsumedRef = useRef(onDeepScanTriggerConsumed);
  onDeepScanConsumedRef.current = onDeepScanTriggerConsumed;
  const lastTriggerRef = useRef(0);
  useEffect(() => {
    if (!externalDeepScanTrigger || externalDeepScanTrigger === lastTriggerRef.current) return;
    lastTriggerRef.current = externalDeepScanTrigger;
    setActiveTab('scan');
    onDeepScanConsumedRef.current?.();
    void handleDeepScanRef.current();
  }, [externalDeepScanTrigger]);

  // Local shortcuts when standalone extension popup has keyboard focus
  useEffect(() => {
    if (isControlled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const action = matchLinkGuardShortcut(event);
      if (!action) return;
      event.preventDefault();
      if (action === 'open-popup') {
        setActiveTab('scan');
      } else if (action === 'trigger-deep-scan') {
        setActiveTab('scan');
        void handleDeepScanRef.current();
      } else if (action === 'open-rules') {
        if (onOpenFullRulesRef.current) {
          onOpenFullRulesRef.current();
        } else {
          setActiveTab('rules');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isControlled]);

  const handleSaveServerUrl = async () => {
    if (savingServerUrl) return;
    setSavingServerUrl(true);
    try {
      const res = await saveStoredApiBaseUrl(serverUrlDraft);
      if (!res.ok) {
        setServerUrlError(res.error ?? 'Invalid server URL.');
        return;
      }
      setServerUrlError(null);
      setServerUrlDraft(res.normalized);
      setApiBase(getOptionalApiBase());
      setEditingServerUrl(false);
      setAiError(null);
      showNotice(res.normalized ? 'AI server connected' : 'Server URL cleared');
    } finally {
      setSavingServerUrl(false);
    }
  };

  const isLocalFallbackReason = (err: unknown): boolean => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    const msg = String((err as { message?: string })?.message ?? '').toLowerCase();
    return (
      msg.includes('network') ||
      msg.includes('fetch') ||
      msg.includes('offline') ||
      msg.includes('quota') ||
      msg.includes('limit reached') ||
      msg.includes('429') ||
      msg.includes('timeout') ||
      msg.includes('unavailable')
    );
  };

  const shouldUseLocalAiDirectly =
    apiBase === null ||
    aiQuotaExhausted ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);

  const handleRunAiBrief = async () => {
    if (!assessment || aiBriefLoading) return;
    setActiveTab('ai');
    setAiError(null);
    setAiLockedMessage(null);

    if (shouldUseLocalAiDirectly) {
      const localBrief = buildLocalSiteBrief(assessment, events);
      setAiBrief(localBrief);
      showNotice('Instant local analysis (0 AI quota used)', { tone: 'info' });
      return;
    }

    if (onRequireQuota && !(await onRequireQuota('use AI Site Explanations', 'ai_brief'))) return;
    setAiBriefLoading(true);
    try {
      const brief = await requestAiSiteBrief(assessment);
      setAiBrief({ ...brief, source: 'ai' });
      onAiBriefComplete?.(assessment, brief);
    } catch (err: any) {
      if (isLocalFallbackReason(err)) {
        const localBrief = buildLocalSiteBrief(assessment, events);
        setAiBrief(localBrief);
        setAiError(null);
        showNotice('Cloud AI unavailable — showing local fallback (0 quota)', { tone: 'warn' });
      } else {
        setAiError(err?.message || 'Could not reach LinkGuard AI.');
      }
    } finally {
      setAiBriefLoading(false);
    }
  };

  const handleAskAdvisor = async (promptText?: string) => {
    const q = (promptText ?? chatQuestion).trim();
    if (!q || chatStreaming) return;
    setChatQuestion('');
    const userTurn: AiChatTurn = { id: `u-${Date.now()}`, role: 'user', text: q };
    const assistantId = `a-${Date.now() + 1}`;

    if (shouldUseLocalAiDirectly) {
      const localAnswer = answerLocalQuestion(q, assessment, events);
      setChatTurns((prev) => [
        ...prev,
        userTurn,
        { id: assistantId, role: 'assistant', text: localAnswer, source: 'local_fallback' },
      ]);
      return;
    }

    if (onRequireQuota && !(await onRequireQuota('ask LinkGuard AI Advisor', 'ai_ask'))) return;
    const placeholder: AiChatTurn = { id: assistantId, role: 'assistant', text: '', source: 'ai' };
    setChatTurns((prev) => [...prev, userTurn, placeholder]);
    setChatStreaming(true);

    try {
      await streamAiAdvisorAnswer(q, assessment, (delta) => {
        setChatTurns((prev) =>
          prev.map((t) => (t.id === assistantId ? { ...t, text: t.text + delta } : t))
        );
      });
      onAiQuestionComplete?.(q, assessment);
    } catch (err: any) {
      if (isLocalFallbackReason(err)) {
        const localAnswer = answerLocalQuestion(q, assessment, events);
        setChatTurns((prev) =>
          prev.map((t) =>
            t.id === assistantId
              ? { ...t, text: localAnswer, source: 'local_fallback', error: false }
              : t
          )
        );
      } else {
        setChatTurns((prev) =>
          prev.map((t) =>
            t.id === assistantId
              ? { ...t, text: err?.message || 'AI Advisor unavailable.', error: true }
              : t
          )
        );
      }
    } finally {
      setChatStreaming(false);
    }
  };

  const handleClearCache = async () => {
    if (isControlled && onPreviewClearCache) {
      onPreviewClearCache();
      return;
    }
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      await chrome.runtime.sendMessage({ type: 'LG_CLEAR_CACHE' });
    }
  };

  // Dynamic 2027 mood colors shifting with risk score
  const mood = !settings.enabled
    ? {
        pixel: '#64748B',
        headerBg: 'bg-slate-100 dark:bg-slate-900',
        pill: 'bg-slate-200 text-slate-800 border-slate-400 dark:bg-slate-800 dark:text-slate-200',
        label: 'Paused',
        bar: 'bg-slate-400',
      }
    : previewEmpty
    ? {
        pixel: '#6366F1',
        headerBg: 'bg-gradient-to-br from-slate-50 via-white to-indigo-50/40 dark:from-slate-900 dark:via-[#0F172A] dark:to-indigo-950/30',
        pill: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
        label: 'Idle',
        bar: 'bg-slate-400',
      }
    : assessment?.level === 'high'
    ? {
        pixel: '#E11D48',
        headerBg: 'bg-gradient-to-br from-rose-50 via-white to-orange-50/70 dark:from-rose-950/50 dark:via-[#0F172A] dark:to-slate-900',
        pill: 'bg-rose-500 text-white border-rose-600',
        label: 'High Risk',
        bar: 'bg-rose-500',
      }
    : assessment?.level === 'caution'
    ? {
        pixel: '#D97706',
        headerBg: 'bg-gradient-to-br from-amber-50 via-white to-sky-50/70 dark:from-amber-950/40 dark:via-[#0F172A] dark:to-slate-900',
        pill: 'bg-amber-400 text-slate-950 border-amber-500',
        label: 'Caution',
        bar: 'bg-amber-400',
      }
    : {
        pixel: '#059669',
        headerBg: 'bg-gradient-to-br from-emerald-50 via-white to-sky-50/70 dark:from-emerald-950/40 dark:via-[#0F172A] dark:to-slate-900',
        pill: 'bg-emerald-500 text-slate-950 border-emerald-600',
        label: 'Safe',
        bar: 'bg-emerald-500',
      };

  // Layer contribution bars for instant visual breakdown
  const layerWeight = (layerNum: 1 | 2 | 3) =>
    Math.min(
      100,
      (assessment?.signals ?? [])
        .filter((s) => s.layer === layerNum)
        .reduce((acc, s) => acc + Math.max(0, s.scoreImpact), 0)
    );

  return (
    <div
      className={
        isSidePanel
          ? 'w-full min-h-screen bg-white dark:bg-[#0F172A] text-slate-950 dark:text-slate-50 flex flex-col'
          : 'w-[380px] max-w-full bg-white dark:bg-[#0F172A] text-slate-950 dark:text-slate-50 border border-slate-950 dark:border-slate-600 flex flex-col min-h-[568px] shadow-[6px_6px_0px_#0F172A] dark:shadow-[6px_6px_0px_#0EA5E9]'
      }
    >
      {/* 1. Header Bar */}
      <header className={`border-b border-slate-950 dark:border-slate-700 ${mood.headerBg} transition-colors duration-200`}>
        {/* Segmented Crisp 4-Tab Bar */}
        <div className="grid grid-cols-4 border-b border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0B1120]">
          {(
            [
              { id: 'scan', label: 'Scan' },
              { id: 'ai', label: 'AI' },
              { id: 'alerts', label: events.length > 0 ? `Alerts ${events.length}` : 'Alerts' },
              { id: 'rules', label: 'Rules' },
            ] as const
          ).map((tab, idx) => {
            const isActive = activeTab === tab.id;
            const isAiTab = tab.id === 'ai';
            return (
              <button
                key={tab.id}
                type="button"
                title={
                  tab.id === 'rules'
                    ? `Rules (${formatShortcutKeys(LINKGUARD_SHORTCUTS[2])})`
                    : tab.id === 'scan'
                    ? `Scan (${formatShortcutKeys(LINKGUARD_SHORTCUTS[0])})`
                    : undefined
                }
                onClick={() => setActiveTab(tab.id)}
                className={`py-2 px-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-1 ${
                  idx > 0 ? 'border-l border-slate-200 dark:border-slate-800' : ''
                } ${
                  isActive
                    ? isAiTab
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-950 text-white dark:bg-sky-400 dark:text-slate-950'
                    : isAiTab
                    ? 'text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/50'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {isAiTab && <Sparkles className="w-3 h-3 shrink-0" />}
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Quick Action Toolbar: Link Scan · Sound Alerts · Dark Mode */}
        <div
          role="toolbar"
          aria-label="Quick protection controls"
          className="grid grid-cols-3 border-b border-slate-950/15 dark:border-slate-700/80 bg-white/85 dark:bg-[#0B1120]/90 divide-x divide-slate-200 dark:divide-slate-800"
        >
          <button
            type="button"
            role="switch"
            aria-checked={settings.enabled}
            disabled={toggleEnabledBusy}
            onClick={() => void handleToggleLinkScanning()}
            title={settings.enabled ? 'Pause link scanning' : 'Resume link scanning'}
            className={`lg-pressable py-1.5 px-2 inline-flex items-center justify-center gap-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wide transition-colors cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 ${
              settings.enabled
                ? 'bg-[#BEF264]/85 text-slate-950 hover:bg-[#BEF264] dark:bg-emerald-500/20 dark:text-emerald-200 dark:hover:bg-emerald-500/30'
                : 'bg-rose-50 text-rose-800 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-950/60'
            }`}
          >
            {toggleEnabledBusy ? (
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            ) : settings.enabled ? (
              <ShieldCheck className="w-3 h-3 shrink-0" />
            ) : (
              <ShieldOff className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate">{settings.enabled ? 'Scan ON' : 'Scan OFF'}</span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={soundAlertsEnabled}
            disabled={toggleSoundBusy}
            onClick={() => void handleToggleSoundAlerts()}
            title={soundAlertsEnabled ? 'Mute sound alerts' : 'Enable sound alerts'}
            className={`lg-pressable py-1.5 px-2 inline-flex items-center justify-center gap-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wide transition-colors cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 ${
              soundAlertsEnabled
                ? 'bg-sky-100/80 text-sky-950 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25'
                : 'bg-slate-50 text-slate-500 hover:bg-slate-100 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            {toggleSoundBusy ? (
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            ) : soundAlertsEnabled ? (
              <Volume2 className="w-3 h-3 shrink-0" />
            ) : (
              <VolumeX className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate">{soundAlertsEnabled ? 'Sound ON' : 'Muted'}</span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={effectiveDarkMode}
            onClick={handleTogglePopupTheme}
            aria-label={effectiveDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={effectiveDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className={`lg-pressable group py-1.5 px-2 inline-flex items-center justify-center gap-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wide transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${
              effectiveDarkMode
                ? 'bg-indigo-950/70 text-sky-200 hover:bg-indigo-900/80'
                : 'bg-amber-50/85 text-amber-950 hover:bg-amber-100/90'
            }`}
          >
            <span
              key={effectiveDarkMode ? 'moon' : 'sun'}
              className="inline-flex lg-pop transition-transform duration-200 group-hover:rotate-12 shrink-0"
            >
              {effectiveDarkMode ? <Moon className="w-3 h-3" /> : <Sun className="w-3 h-3" />}
            </span>
            <span className="truncate">{effectiveDarkMode ? 'Dark' : 'Light'}</span>
          </button>
        </div>

        {/* Title Row + Giant Pixel Risk Score */}
        <div className={`flex items-start justify-between gap-3 px-4 py-3.5 ${deepScanning || aiBriefLoading ? 'lg-scan-sweep' : ''}`}>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <PixelShieldMark size={20} className="shrink-0" />
                <span className="text-base font-extrabold tracking-tight leading-none">
                  LinkGuard
                </span>
                {isSidePanel && (
                  <span className="border border-slate-950/30 dark:border-slate-600 px-1 py-[1px] font-mono text-[8px] font-bold uppercase text-slate-600 dark:text-slate-300 leading-none">
                    Panel
                  </span>
                )}
              </div>
              {isStandaloneExtension && !isSidePanel && (
                <button
                  type="button"
                  onClick={() => void handleDockToSidePanel()}
                  title="Dock LinkGuard in Chrome Side Panel"
                  aria-label="Open in Chrome Side Panel"
                  className="lg-pressable inline-flex items-center gap-1 border border-slate-300 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 hover:border-slate-950 dark:hover:border-sky-400 px-1.5 py-0.5 font-mono text-[8.5px] font-bold uppercase text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                >
                  <PanelRightOpen className="w-2.5 h-2.5" />
                  Dock
                </button>
              )}
            </div>

            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[10px] uppercase text-slate-500 dark:text-slate-400">
                  Root
                </span>
                <span
                  key={mood.label}
                  className={`lg-pop border px-1 py-[1px] font-mono text-[9px] font-bold uppercase leading-none ${mood.pill}`}
                >
                  {mood.label}
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="font-mono text-sm font-bold break-all leading-tight">
                  {previewEmpty
                    ? 'No URL scanned yet'
                    : assessment
                    ? assessment.rootDomain
                    : isInternalPage
                    ? 'browser://internal'
                    : 'Scanning...'}
                </div>
                {!previewEmpty && !isInternalPage && currentRootDomain && (
                  <button
                    type="button"
                    disabled={trustBusy}
                    onClick={() => void handleToggleWhitelist()}
                    title={
                      isExactWhitelisted
                        ? `Remove ${currentRootDomain} from Allow List`
                        : isPatternWhitelisted
                        ? `${currentRootDomain} is matched by a wildcard Allow List rule`
                        : `Instantly whitelist ${currentRootDomain}`
                    }
                    className={`lg-pressable inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase leading-none disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      isWhitelisted
                        ? 'border-emerald-600 bg-emerald-500 text-slate-950 dark:border-emerald-400'
                        : 'border-emerald-300 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500 hover:text-slate-950 hover:border-emerald-600'
                    }`}
                  >
                    {trustBusy ? (
                      <>
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        Saving...
                      </>
                    ) : isWhitelisted ? (
                      <>
                        <Check className="w-2.5 h-2.5" />
                        {isPatternWhitelisted ? 'Allowed' : 'Whitelisted'}
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-2.5 h-2.5" />
                        Whitelist
                      </>
                    )}
                  </button>
                )}
              </div>
              {!previewEmpty && assessment?.domainInfo.isPunycode && (
                <div className="text-[10px] font-semibold text-rose-700 dark:text-rose-300 mt-0.5">
                  IDN decodes to <span className="font-mono underline">{assessment.domainInfo.decodedHostname}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col items-end shrink-0 pt-0.5">
            <PixelScore
              value={previewEmpty ? 0 : assessment?.score ?? 0}
              paused={!settings.enabled || previewEmpty}
              pixelSize={7}
              color={mood.pixel}
            />
            <span className="mt-1 font-mono text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 tabular-nums">
              Risk / 100
            </span>
            <div
              className="mt-1 h-1.5 w-[76px] bg-slate-200 dark:bg-slate-800 overflow-hidden"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                settings.enabled && !previewEmpty
                  ? Math.max(0, Math.min(100, assessment?.score ?? 0))
                  : 0
              }
              aria-label="Risk score gauge"
            >
              <div
                className={`h-full transition-[width,background-color] duration-500 ease-out ${mood.bar}`}
                style={{
                  width:
                    settings.enabled && !previewEmpty
                      ? `${Math.max(0, Math.min(100, assessment?.score ?? 0))}%`
                      : '0%',
                }}
              />
            </div>
          </div>
        </div>

        {/* Visual 3-Layer Risk Contribution Bar */}
        {assessment && !previewEmpty && (
          <div className="grid grid-cols-3 gap-1.5 px-4 pb-3">
            {(
              [
                { label: 'L1 URL', value: layerWeight(1), color: 'bg-sky-500' },
                { label: 'L2 DOM', value: layerWeight(2), color: 'bg-indigo-500' },
                { label: 'L3 RUN', value: layerWeight(3), color: 'bg-rose-500' },
              ] as const
            ).map((seg) => (
              <div key={seg.label} className="space-y-1">
                <div className="flex items-center justify-between font-mono text-[9px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>{seg.label}</span>
                  <span>+{seg.value}</span>
                </div>
                <div className="h-1.5 w-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full ${seg.value > 0 ? seg.color : 'bg-emerald-500'} transition-[width] duration-300`}
                    style={{ width: `${Math.max(seg.value > 0 ? 12 : 100, Math.min(100, seg.value))}%`, opacity: seg.value > 0 ? 1 : 0.25 }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Homograph highlight strip when lookalike characters are present */}
        {assessment && assessment.domainInfo.homographChars.length > 0 && activeTab === 'scan' && (
          <div className="border-t border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/40 px-4 py-2 space-y-1">
            <div className="font-mono text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">
              Lookalike Unicode characters
            </div>
            <div className="flex flex-wrap items-center gap-0.5 font-mono text-xs">
              {Array.from(assessment.domainInfo.decodedHostname).map((ch, idx) => {
                const hit = assessment.domainInfo.homographChars.find((h) => h.index === idx);
                return hit ? (
                  <span
                    key={idx}
                    title={`${hit.script} ${hit.codePoint} mimics "${hit.looksLike}"`}
                    className="bg-rose-600 text-white px-1 font-bold"
                  >
                    {ch}
                  </span>
                ) : (
                  <span key={idx}>{ch}</span>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* Instant Auth Status Banner (shown on sign-in / sign-out transitions) */}
      {activeAuthBanner && (
        <div
          role="status"
          aria-live="polite"
          className={`border-b border-slate-950 dark:border-slate-700 px-3.5 py-2 flex items-center justify-between gap-2 lg-enter ${
            activeAuthBanner.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-950 dark:text-rose-100'
              : activeAuthBanner.type === 'signed_in' || activeAuthBanner.type === 'signing_in'
              ? 'bg-emerald-50 dark:bg-emerald-950/55 text-emerald-950 dark:text-emerald-100'
              : 'bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-5 h-5 border flex items-center justify-center shrink-0 ${
                activeAuthBanner.type === 'error'
                  ? 'border-rose-600 bg-rose-500 text-white'
                  : activeAuthBanner.type === 'signed_in' || activeAuthBanner.type === 'signing_in'
                  ? 'border-emerald-600 bg-emerald-500 text-slate-950'
                  : 'border-amber-600 bg-amber-400 text-slate-950'
              }`}
            >
              {activeAuthBanner.loading ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : activeAuthBanner.type === 'error' ? (
                <AlertCircle className="w-3 h-3" />
              ) : activeAuthBanner.type === 'signed_in' ? (
                <LogIn className="w-3 h-3" />
              ) : (
                <LogOut className="w-3 h-3" />
              )}
            </span>
            <div className="min-w-0 leading-tight">
              <div className="font-mono text-[10px] font-extrabold uppercase truncate">
                {activeAuthBanner.message}
              </div>
              {activeAuthBanner.detail && (
                <div className="text-[10px] opacity-80 truncate">
                  {activeAuthBanner.detail}
                </div>
              )}
            </div>
          </div>
          {!activeAuthBanner.loading && handleDismissAuthBanner && (
            <button
              type="button"
              onClick={handleDismissAuthBanner}
              aria-label="Dismiss auth status banner"
              className="p-0.5 opacity-65 hover:opacity-100 cursor-pointer shrink-0 transition-opacity"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Pre-Click Link Scan Banner (from right-click context menu) */}
      {pendingLinkScanUrl && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-slate-950 dark:border-slate-700 bg-indigo-50 dark:bg-indigo-950/60 px-3.5 py-2 flex items-center justify-between gap-2 lg-enter"
        >
          <div className="min-w-0 leading-tight">
            <div className="font-mono text-[9.5px] font-extrabold uppercase text-indigo-800 dark:text-indigo-200">
              Pre-Click Scan
            </div>
            <div className="font-mono text-[10px] text-slate-700 dark:text-slate-300 truncate">
              {pendingLinkScanUrl}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleReturnToActiveTab()}
            className="shrink-0 border border-indigo-600 dark:border-indigo-400 bg-white dark:bg-slate-900 hover:bg-indigo-600 hover:text-white px-2 py-1 font-mono text-[9px] font-bold uppercase text-indigo-800 dark:text-indigo-200 cursor-pointer transition-colors"
          >
            Active Tab
          </button>
        </div>
      )}

      {/* 2. Body Area */}
      <div
        key={loading ? 'loading' : activeTab}
        className={`flex-1 overflow-y-auto lg-scroll bg-white dark:bg-[#0F172A] lg-enter ${
          isSidePanel ? '' : 'max-h-[348px]'
        }`}
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 gap-2">
            <Loader2 className="w-5 h-5 text-sky-500 animate-spin" />
            <span className="font-mono text-xs font-semibold uppercase text-slate-500">Scanning tab...</span>
          </div>
        ) : activeTab === 'rules' ? (
          <SettingsPanel
            settings={settings}
            onUpdate={handleUpdateSettings}
            onClearCache={handleClearCache}
            onOpenFullRules={onOpenFullRules}
            onOpenImportDefaults={handleImportDefaultsClick}
            importingDefaults={importingDefaults}
          />
        ) : activeTab === 'ai' ? (
          <div className="p-3.5 space-y-3 lg-enter">
            {/* Daily AI Scan Quota Counter & Visual Progress Bar */}
            {effectiveHasPro && (activeAiQuota || (isStandaloneExtension && !accountStatus && extProChecking)) && (
              activeAiQuota ? (() => {
                const dailyLimit = Math.max(1, activeAiQuota.dailyLimit);
                const dailyRemaining = Math.max(0, Math.min(dailyLimit, activeAiQuota.dailyRemaining));
                const dailyUsed = Math.max(0, activeAiQuota.dailyUsed);
                const remainingPct = Math.round((dailyRemaining / dailyLimit) * 100);
                const isExhausted = dailyRemaining <= 0 || activeAiQuota.monthlyRemaining <= 0;
                const isLow = !isExhausted && remainingPct <= 25;
                const statusTheme = isExhausted
                  ? {
                      card: 'border-rose-500/80 dark:border-rose-500/60 bg-rose-50/90 dark:bg-rose-950/35',
                      bar: 'bg-rose-500',
                      count: 'text-rose-700 dark:text-rose-300',
                      label: activeAiQuota.monthlyRemaining <= 0 ? 'Monthly Limit Reached' : 'Daily Limit Reached',
                      badge: 'bg-rose-600 text-white',
                    }
                  : isLow
                  ? {
                      card: 'border-amber-500/80 dark:border-amber-400/60 bg-amber-50/90 dark:bg-amber-950/30',
                      bar: 'bg-amber-400',
                      count: 'text-amber-800 dark:text-amber-300',
                      label: 'Running Low',
                      badge: 'bg-amber-400 text-slate-950',
                    }
                  : {
                      card: 'border-slate-950 dark:border-slate-600 bg-white dark:bg-slate-900/80',
                      bar: 'bg-emerald-500',
                      count: 'text-emerald-700 dark:text-emerald-300',
                      label: `${remainingPct}% left`,
                      badge: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/40',
                    };
                const canRefresh = (isStandaloneExtension && !accountStatus) || Boolean(accountStatus?.onRefreshAiQuota);
                const handleRefreshClick = () => {
                  if (accountStatus?.onRefreshAiQuota) {
                    accountStatus.onRefreshAiQuota();
                    return;
                  }
                  void refreshExtensionProStatus(true);
                };

                return (
                  <div className={`border p-2.5 space-y-2 ${statusTheme.card}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[9px] font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300 truncate">
                          Daily AI Scan Quota
                        </span>
                        <span className={`px-1 py-[1px] font-mono text-[8px] font-bold uppercase leading-none shrink-0 ${statusTheme.badge}`}>
                          {statusTheme.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`font-mono text-xs font-extrabold tabular-nums leading-none ${statusTheme.count}`}>
                          {dailyRemaining}
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            /{dailyLimit}
                          </span>
                        </span>
                        {canRefresh && (
                          <button
                            type="button"
                            onClick={handleRefreshClick}
                            disabled={extProChecking}
                            title="Refresh AI quota"
                            aria-label="Refresh daily AI scan quota"
                            className="p-0.5 text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-sky-400 disabled:opacity-50 cursor-pointer transition-colors"
                          >
                            <RefreshCw className={`w-3 h-3 ${extProChecking ? 'animate-spin' : ''}`} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      className="h-2.5 w-full border border-slate-950/20 dark:border-slate-600/70 bg-slate-200/80 dark:bg-slate-800 overflow-hidden"
                      role="progressbar"
                      aria-label="Daily AI scan quota remaining"
                      aria-valuemin={0}
                      aria-valuemax={dailyLimit}
                      aria-valuenow={dailyRemaining}
                    >
                      <div
                        className={`h-full transition-[width,background-color] duration-500 ease-out ${statusTheme.bar}`}
                        style={{ width: `${remainingPct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 font-mono text-[9px] text-slate-600 dark:text-slate-400 tabular-nums">
                      <span>
                        {dailyUsed} used today · {activeAiQuota.monthlyRemaining}/{activeAiQuota.monthlyLimit} mo
                      </span>
                      <span className="shrink-0">Resets 00:00 UTC</span>
                    </div>
                  </div>
                );
              })() : (
                <div className="border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 px-2.5 py-2 flex items-center gap-2 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                  <Loader2 className="w-3 h-3 animate-spin text-indigo-500 shrink-0" />
                  <span>Checking daily AI scan quota...</span>
                </div>
              )
            )}

            {/* AI Site Brief Card */}
            <div className="border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50/70 dark:bg-indigo-950/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>LinkGuard AI Brief</span>
                  <span
                    className={`inline-flex items-center gap-0.5 px-1 py-[1px] text-[8px] font-bold uppercase leading-none ${
                      effectiveHasPro
                        ? 'bg-emerald-600 text-white'
                        : 'bg-indigo-600 text-white'
                    }`}
                  >
                    <Crown className="w-2 h-2" />
                    {effectiveHasPro ? 'Pro Active' : 'Pro'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleRunAiBrief}
                  disabled={!assessment || previewEmpty || aiBriefLoading}
                  className="inline-flex items-center gap-1 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-mono text-[10px] font-bold uppercase px-2.5 py-1 cursor-pointer transition-colors"
                >
                  {aiBriefLoading && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
                  {aiBriefLoading
                    ? 'Analyzing...'
                    : shouldUseLocalAiDirectly
                    ? aiBrief?.source === 'local_fallback'
                      ? 'Re-run Local'
                      : 'Local Explain'
                    : aiBrief
                    ? 'Refresh'
                    : 'Explain Site'}
                </button>
              </div>

              {apiBase === null && (
                <div className="border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/35 px-2.5 py-2.5 space-y-2 text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
                  <p>
                    Core URL, DOM, and download protection runs offline. To use AI Explain here, open the web app or connect a running LinkGuard backend URL.
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openWebAppPage('/scam-check')}
                      className="flex-1 bg-indigo-600 hover:bg-indigo-500 text-white py-1.5 px-2 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors"
                    >
                      Open Web App
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingServerUrl((v) => !v)}
                      className="border border-amber-500/60 bg-white/80 dark:bg-slate-900/70 hover:border-indigo-500 py-1.5 px-2 font-mono text-[10px] font-bold uppercase text-amber-950 dark:text-amber-100 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      {editingServerUrl ? 'Hide' : 'Set Server'}
                    </button>
                  </div>
                  {editingServerUrl && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSaveServerUrl();
                      }}
                      className="space-y-1.5 pt-1"
                    >
                      <div className="flex border border-amber-400 dark:border-amber-500/50 bg-white dark:bg-slate-950">
                        <input
                          type="url"
                          value={serverUrlDraft}
                          onChange={(e) => {
                            setServerUrlDraft(e.target.value);
                            if (serverUrlError) setServerUrlError(null);
                          }}
                          placeholder="https://your-server.com"
                          className="flex-1 min-w-0 bg-transparent px-2 py-1 font-mono text-[10px] text-slate-900 dark:text-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={savingServerUrl}
                          className="inline-flex items-center gap-1 border-l border-amber-400 dark:border-amber-500/50 bg-slate-950 dark:bg-sky-500 text-white dark:text-slate-950 px-2.5 py-1 font-mono text-[9px] font-bold uppercase disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {savingServerUrl && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
                          {savingServerUrl ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                      {serverUrlError && (
                        <p className="text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                          {serverUrlError}
                        </p>
                      )}
                      <p className="text-[9px] opacity-80 leading-tight">
                        Accepts <code className="font-mono">https://</code> or <code className="font-mono">http://localhost:3000</code>. Saved locally in this browser.
                      </p>
                    </form>
                  )}
                </div>
              )}

              {apiBase && isExtensionOrigin() && (
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  <span className="truncate">Server: {apiBase}</span>
                  <button
                    type="button"
                    disabled={clearingServerUrl}
                    onClick={async () => {
                      if (clearingServerUrl) return;
                      setClearingServerUrl(true);
                      try {
                        setServerUrlDraft('');
                        await saveStoredApiBaseUrl('');
                        setApiBase(getOptionalApiBase());
                        showNotice('Server URL cleared');
                      } finally {
                        setClearingServerUrl(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 hover:text-rose-600 dark:hover:text-rose-400 uppercase font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                  >
                    {clearingServerUrl && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
                    {clearingServerUrl ? 'Clearing...' : 'Clear'}
                  </button>
                </div>
              )}

              {apiBase !== null && !effectiveHasPro && !aiBrief && (
                <div className="border border-indigo-400 dark:border-sky-400/60 bg-white dark:bg-slate-900/90 px-2.5 py-2.5 space-y-2 text-[11px] leading-snug">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-indigo-700 dark:text-sky-300">
                      <Crown className="w-3.5 h-3.5 shrink-0" />
                      LinkGuard Pro Required
                    </div>
                    {isStandaloneExtension && !accountStatus && (
                      <button
                        type="button"
                        onClick={() => void refreshExtensionProStatus(true)}
                        disabled={extProChecking}
                        className="inline-flex items-center gap-1 font-mono text-[9px] font-bold uppercase text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-sky-400 cursor-pointer disabled:opacity-50"
                        title="Refresh Pro status from server"
                      >
                        <RefreshCw className={`w-2.5 h-2.5 ${extProChecking ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                    )}
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">
                    {extProChecking
                      ? 'Checking your LinkGuard Pro subscription with the server...'
                      : aiLockedMessage ||
                        (!effectiveAccountStatus?.isSignedIn || (isStandaloneExtension && !accountStatus && !extHasToken)
                          ? 'Core scanning stays free. Sign in on the LinkGuard web app with a Pro subscription to sync AI access here.'
                          : 'Core scanning stays free. Upgrade to LinkGuard Pro on the web app to unlock AI threat briefs and advisor chat here.')}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (!effectiveAccountStatus?.isSignedIn && effectiveAccountStatus?.onSignInClick) {
                        effectiveAccountStatus.onSignInClick();
                        return;
                      }
                      if (effectiveAccountStatus?.onUpgradeClick) {
                        effectiveAccountStatus.onUpgradeClick();
                        return;
                      }
                      openWebAppPage('/?upgrade=pro');
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white py-1.5 px-2.5 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors"
                  >
                    <Crown className="w-3 h-3" />
                    {!effectiveAccountStatus?.isSignedIn ? 'Sign In on Web App' : 'Upgrade on Web App'}
                  </button>
                </div>
              )}

              {aiLockedMessage && effectiveHasPro && (
                <div className="border border-indigo-400 dark:border-sky-400/60 bg-white dark:bg-slate-900/90 px-2.5 py-2.5 space-y-2 text-[11px] leading-snug">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-indigo-700 dark:text-sky-300">
                    <Crown className="w-3.5 h-3.5 shrink-0" />
                    LinkGuard Pro Required
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">{aiLockedMessage}</p>
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveAccountStatus?.onUpgradeClick) {
                        effectiveAccountStatus.onUpgradeClick();
                      } else {
                        openWebAppPage('/?upgrade=pro');
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white py-1.5 px-2.5 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors"
                  >
                    <Crown className="w-3 h-3" />
                    Upgrade on Web App
                  </button>
                </div>
              )}

              {aiError && !aiLockedMessage && (
                <p className="text-[11px] text-rose-700 dark:text-rose-300 font-medium leading-snug">
                  {aiError}
                </p>
              )}

              {!aiBrief && !aiBriefLoading && !aiError && apiBase !== null && effectiveHasPro && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  {previewEmpty ? (
                    'Enter or scan a URL first to get a plain-English verdict, brand check, and next step.'
                  ) : (
                    <>
                      Get a plain-English verdict, brand-impersonation check, and exact next step for{' '}
                      <span className="font-mono font-semibold">{assessment?.rootDomain ?? 'this site'}</span>.
                    </>
                  )}
                </p>
              )}

              {aiBrief && (
                <div className="space-y-2 pt-1 lg-enter">
                  {aiBrief.source === 'local_fallback' && (
                    <div className="inline-flex items-center gap-1 border border-amber-500/60 bg-amber-100/90 dark:bg-amber-950/50 px-1.5 py-0.5 font-mono text-[8.5px] font-bold uppercase text-amber-950 dark:text-amber-200">
                      Local Fallback · 0 Quota Used
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-950 dark:text-white leading-tight">
                      {aiBrief.headline}
                    </span>
                    <span className="font-mono text-[10px] font-bold tabular-nums text-indigo-700 dark:text-indigo-300 shrink-0">
                      {aiBrief.confidence}% conf
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    {aiBrief.plainExplanation}
                  </p>
                  <div className="border-t border-indigo-200 dark:border-indigo-500/30 pt-2 space-y-1 text-[11px]">
                    <div>
                      <span className="font-mono text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                        Target:{' '}
                      </span>
                      <span className="font-semibold">{aiBrief.likelyImpersonation}</span>
                    </div>
                    <div>
                      <span className="font-mono text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                        Next step:{' '}
                      </span>
                      <span className="font-semibold">{aiBrief.recommendedAction}</span>
                    </div>
                  </div>
                  <ul className="space-y-1 pt-1">
                    {aiBrief.safetyTips.map((tip, i) => (
                      <li key={i} className="text-[11px] text-slate-700 dark:text-slate-300 flex gap-1.5 leading-snug">
                        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                          {i + 1}.
                        </span>
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Quick Advisor Prompts */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  {shouldUseLocalAiDirectly ? 'Local Heuristic Q&A' : 'Ask AI Advisor'}
                </div>
                {shouldUseLocalAiDirectly && (
                  <span className="font-mono text-[8.5px] font-bold uppercase text-amber-700 dark:text-amber-300">
                    0 Quota Used
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Safe to enter password?',
                  'Why was this flagged?',
                  'What if I clicked it?',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={chatStreaming || !assessment || previewEmpty}
                    onClick={() => handleAskAdvisor(q)}
                    className="border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-indigo-500 hover:text-indigo-700 dark:hover:text-indigo-300 disabled:opacity-40 disabled:cursor-not-allowed px-2 py-1 text-[10px] font-medium cursor-pointer transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* Streaming Conversation */}
            {chatTurns.length > 0 && (
              <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-2.5">
                {chatTurns.map((turn) => (
                  <div
                    key={turn.id}
                    className={`p-2.5 text-[11px] leading-relaxed space-y-1 ${
                      turn.role === 'user'
                        ? 'bg-slate-950 text-white dark:bg-sky-500 dark:text-slate-950 font-medium ml-6'
                        : turn.error
                        ? 'bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 mr-2'
                        : 'bg-slate-100 text-slate-800 dark:bg-slate-800/80 dark:text-slate-200 mr-2'
                    }`}
                  >
                    {turn.role === 'assistant' && turn.source === 'local_fallback' && (
                      <div className="inline-block border border-amber-500/50 bg-amber-100/90 dark:bg-amber-950/60 px-1 py-[1px] font-mono text-[8px] font-bold uppercase text-amber-950 dark:text-amber-200 leading-none">
                        Local Fallback · 0 Quota Used
                      </div>
                    )}
                    <div>
                      {turn.text || (chatStreaming && turn.role === 'assistant' ? 'Thinking...' : '')}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Chat Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAskAdvisor();
              }}
              className="flex border border-slate-300 dark:border-slate-700"
            >
              <input
                type="text"
                value={chatQuestion}
                disabled={!assessment || previewEmpty}
                onChange={(e) => setChatQuestion(e.target.value)}
                placeholder={
                  shouldUseLocalAiDirectly
                    ? 'Ask locally (0 AI quota used)...'
                    : 'Ask about this site...'
                }
                className="flex-1 min-w-0 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs disabled:opacity-50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={chatStreaming || !chatQuestion.trim() || !assessment || previewEmpty}
                className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white px-3 cursor-pointer transition-colors"
                aria-label="Ask AI"
              >
                {chatStreaming ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
              </button>
            </form>
          </div>
        ) : activeTab === 'alerts' ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {heatmapData.length > 0 && (
              <RiskHeatmap
                data={heatmapData}
                liveScore={assessment?.score}
                darkMode={effectiveDarkMode}
                filterRiskOnly={heatmapFilterRiskOnly}
                onFilterChange={onHeatmapFilterChange}
              />
            )}
            {events.length === 0 ? (
              <div className="px-4 py-8 text-center space-y-2">
                {previewEmpty ? (
                  <>
                    <span className="inline-block border border-slate-300 dark:border-slate-600 bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 px-2 py-0.5 font-mono text-[10px] font-bold uppercase">
                      Empty
                    </span>
                    <p className="text-xs font-bold">No alerts recorded yet.</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      Scan a URL, trigger a trap, or import starter defaults to inspect alerts here.
                    </p>
                  </>
                ) : (
                  <>
                    <span className="inline-block border border-emerald-300 bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200 px-2 py-0.5 font-mono text-[10px] font-bold uppercase">
                      All Clear
                    </span>
                    <p className="text-xs font-bold">No runtime threats caught on this tab.</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      Risky downloads, push spam, clickjacks, and clipboard hijacks appear here live.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {events.map((ev) => {
                  const tag = getSeverityTag(ev.severity);
                  return (
                    <div
                      key={ev.id}
                      className="grid grid-cols-[44px_1fr] gap-2.5 px-4 py-2.5 items-start lg-enter"
                    >
                      <div className="font-mono text-[10px] font-bold tabular-nums text-slate-500 dark:text-slate-400 pt-0.5">
                        {formatEventTime(ev.timestamp)}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-bold leading-snug">{ev.title}</div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-block border px-1.5 py-[1px] font-mono text-[9px] font-bold uppercase leading-tight ${tag.className}`}
                          >
                            {tag.label}
                          </span>
                          {ev.evidence && (
                            <span className="font-mono text-[10px] text-slate-500 truncate max-w-[190px]">
                              {ev.evidence}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                          {ev.detail}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : previewEmpty ? (
          <div className="px-5 py-10 text-center space-y-3">
            <span className="inline-block border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 font-mono text-[10px] font-bold uppercase">
              Ready
            </span>
            <div className="space-y-1">
              <p className="text-sm font-extrabold text-slate-950 dark:text-white">
                Everything starts empty
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                Add your own rules, domains, and detectors — or load the optional starter defaults whenever you want.
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => (onOpenFullRules ? onOpenFullRules() : setActiveTab('rules'))}
                className="w-full border border-slate-950 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 py-2 font-mono text-[10px] font-bold uppercase text-slate-950 dark:text-white cursor-pointer transition-colors"
              >
                Add Your Own
              </button>
              <button
                type="button"
                disabled={importingDefaults}
                onClick={() => void handleImportDefaultsClick()}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-65 disabled:cursor-not-allowed py-2 font-mono text-[10px] font-bold uppercase text-white cursor-pointer transition-colors"
              >
                {importingDefaults && <Loader2 className="w-3 h-3 animate-spin" />}
                {importingDefaults ? 'Importing...' : 'Import Defaults'}
              </button>
            </div>
          </div>
        ) : isInternalPage || !assessment ? (
          <div className="px-4 py-12 text-center space-y-2">
            <span className="inline-block border border-indigo-300 bg-indigo-100 text-indigo-900 px-2 py-0.5 font-mono text-[10px] font-bold uppercase">
              Standby
            </span>
            <p className="text-xs font-bold">Internal browser page</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              LinkGuard protects live HTTP and HTTPS tabs automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {assessment.checks.map((check) => {
              const code = CHECK_CODES[check.id] ?? check.id.toUpperCase();
              const tag = getTagProps(check.status);
              const meta = getCheckMeta(check.id, assessment);
              const isOpen = expandedId === check.id;

              return (
                <div key={check.id}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : check.id)}
                    className="w-full grid grid-cols-[44px_1fr_16px] gap-2.5 px-4 py-2.5 text-left items-start hover:bg-sky-50/70 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    <span className="font-mono text-[10px] font-bold tabular-nums text-slate-500 dark:text-slate-400 pt-0.5">
                      {code}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs font-bold leading-snug">{check.summary}</div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-block border px-1.5 py-[1px] font-mono text-[9px] font-bold uppercase leading-tight ${tag.className}`}
                        >
                          {tag.label}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {meta}
                        </span>
                      </div>
                    </div>
                    <span className="pt-0.5 text-slate-400">
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-4 py-2 pl-[60px] space-y-1 lg-enter">
                      <div className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                        {check.title}
                      </div>
                      {check.details.map((line, i) => (
                        <p key={i} className="text-[11px] text-slate-700 dark:text-slate-300 leading-snug">
                          {line}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {heatmapData.length > 0 && (
              <RiskHeatmap
                data={heatmapData}
                liveScore={assessment.score}
                darkMode={effectiveDarkMode}
                filterRiskOnly={heatmapFilterRiskOnly}
                onFilterChange={onHeatmapFilterChange}
              />
            )}
            <div className="px-4 py-2.5 bg-slate-50/80 dark:bg-slate-900/50 flex items-center justify-between gap-2">
              <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Export Assessment
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={exportingReport !== null}
                  onClick={() => {
                    if (exportingReport) return;
                    setExportingReport('json');
                    try {
                      exportAssessmentAsJson({
                        assessment,
                        settings,
                        runtimeEvents: events,
                        heatmapData,
                      });
                      showNotice('Exported JSON report', { tone: 'success' });
                    } catch {
                      showNotice('JSON export failed', { tone: 'error' });
                    } finally {
                      setExportingReport(null);
                    }
                  }}
                  className="lg-pressable inline-flex items-center gap-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-sky-500 px-2 py-1 font-mono text-[9px] font-bold uppercase text-slate-800 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
                >
                  {exportingReport === 'json' ? (
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  ) : (
                    <FileJson className="w-2.5 h-2.5 text-sky-600 dark:text-sky-400" />
                  )}
                  JSON
                </button>
                <button
                  type="button"
                  disabled={exportingReport !== null}
                  onClick={async () => {
                    if (exportingReport) return;
                    setExportingReport('pdf');
                    try {
                      await exportAssessmentAsPdf({
                        assessment,
                        settings,
                        runtimeEvents: events,
                        heatmapData,
                      });
                      showNotice('Exported PDF report', { tone: 'success' });
                    } catch {
                      showNotice('PDF export failed', { tone: 'error' });
                    } finally {
                      setExportingReport(null);
                    }
                  }}
                  className="lg-pressable inline-flex items-center gap-1 border border-slate-950 dark:border-emerald-500 bg-slate-950 dark:bg-emerald-500 text-white dark:text-slate-950 hover:opacity-90 px-2 py-1 font-mono text-[9px] font-bold uppercase disabled:opacity-50 cursor-pointer"
                >
                  {exportingReport === 'pdf' ? (
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  ) : (
                    <FileText className="w-2.5 h-2.5" />
                  )}
                  PDF
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Transient toast notification */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`border-t border-slate-950 dark:border-slate-700 px-3 py-1.5 flex items-center justify-between gap-2 font-mono text-[10px] font-bold uppercase lg-enter ${
            notice.tone === 'error'
              ? 'bg-rose-600 text-white'
              : notice.tone === 'success'
              ? 'bg-emerald-500 text-slate-950'
              : notice.tone === 'warn'
              ? 'bg-amber-400 text-slate-950'
              : notice.tone === 'info'
              ? 'bg-sky-500 text-slate-950'
              : 'bg-[#BEF264] text-slate-950'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {notice.loading ? (
              <Loader2 className="w-3 h-3 animate-spin shrink-0" />
            ) : notice.tone === 'error' ? (
              <AlertCircle className="w-3 h-3 shrink-0" />
            ) : notice.tone === 'success' ? (
              <LogIn className="w-3 h-3 shrink-0" />
            ) : notice.tone === 'warn' ? (
              <LogOut className="w-3 h-3 shrink-0" />
            ) : null}
            <span className="truncate">{notice.message}</span>
          </div>
          {!notice.loading && (
            <button
              type="button"
              onClick={dismissNotice}
              aria-label="Dismiss toast"
              className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer shrink-0 transition-opacity"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Compact User Profile / Free-Tier Indicator */}
      {effectiveAccountStatus && (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-3.5 py-2 flex items-center justify-between gap-2">
          {effectiveAccountStatus.isSignedIn ? (
            <>
              <div className="flex items-center gap-2 min-w-0">
                {effectiveAccountStatus.photoURL ? (
                  <img
                    src={effectiveAccountStatus.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 border border-slate-950 dark:border-slate-600 object-cover shrink-0"
                  />
                ) : (
                  <span className="w-6 h-6 border border-slate-950 dark:border-slate-600 bg-indigo-600 text-white font-mono text-[10px] font-bold flex items-center justify-center shrink-0 uppercase">
                    {(effectiveAccountStatus.displayName || effectiveAccountStatus.email || 'U').slice(0, 1)}
                  </span>
                )}
                <div className="min-w-0 leading-tight">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-950 dark:text-white truncate">
                      {effectiveAccountStatus.displayName || 'Signed in'}
                    </span>
                    {effectiveAccountStatus.syncing ? (
                      <span className="border border-sky-400 bg-sky-50 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/40 px-1 font-mono text-[8px] font-bold uppercase shrink-0 inline-flex items-center gap-0.5">
                        <Loader2 className="w-2 h-2 animate-spin" />
                        Syncing
                      </span>
                    ) : effectiveAccountStatus.hasProAccess ? (
                      <span className="border border-indigo-500 bg-indigo-600 text-white px-1 font-mono text-[8px] font-bold uppercase shrink-0 inline-flex items-center gap-0.5">
                        <Crown className="w-2 h-2" />
                        Pro
                      </span>
                    ) : (
                      <span className="border border-emerald-400 bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40 px-1 font-mono text-[8px] font-bold uppercase shrink-0">
                        Synced
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[9px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                    {effectiveAccountStatus.email ? `${effectiveAccountStatus.email}` : 'Unlimited scans'}
                    {typeof effectiveAccountStatus.totalScans === 'number'
                      ? ` · ${effectiveAccountStatus.totalScans} scans`
                      : ''}
                    {typeof effectiveAccountStatus.rulesCount === 'number'
                      ? ` · ${effectiveAccountStatus.rulesCount} rules`
                      : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!effectiveAccountStatus.hasProAccess && effectiveAccountStatus.onUpgradeClick && (
                  <button
                    type="button"
                    onClick={effectiveAccountStatus.onUpgradeClick}
                    className="font-mono text-[9px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Upgrade
                  </button>
                )}
                {isStandaloneExtension && !accountStatus && (
                  <button
                    type="button"
                    onClick={() => openWebAppPage('/')}
                    className="font-mono text-[9px] font-bold uppercase text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-sky-400 hover:underline cursor-pointer"
                  >
                    App
                  </button>
                )}
                {effectiveAccountStatus.onSignOutClick && (
                  <button
                    type="button"
                    disabled={Boolean(effectiveAccountStatus.signingOut || signingOutExt)}
                    onClick={effectiveAccountStatus.onSignOutClick}
                    className="inline-flex items-center gap-1 font-mono text-[9px] font-bold uppercase text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer shrink-0"
                  >
                    {(effectiveAccountStatus.signingOut || signingOutExt) && (
                      <Loader2 className="w-2.5 h-2.5 animate-spin text-rose-500" />
                    )}
                    {effectiveAccountStatus.signingOut || signingOutExt ? 'Out...' : 'Out'}
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="w-full flex items-center justify-between gap-2 font-mono text-[10px]">
              <span className="text-slate-600 dark:text-slate-300 tabular-nums truncate">
                {effectiveAccountStatus.freeLimit > 0
                  ? `${effectiveAccountStatus.remainingFreeUses}/${effectiveAccountStatus.freeLimit} free checks left`
                  : 'Sync rules & history via web app'}
              </span>
              <button
                type="button"
                disabled={Boolean(effectiveAccountStatus.signingIn)}
                onClick={effectiveAccountStatus.onSignInClick}
                className="inline-flex items-center gap-1 font-bold uppercase text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
              >
                {effectiveAccountStatus.signingIn && (
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                )}
                {effectiveAccountStatus.signingIn ? 'Signing in...' : 'Sign in'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3. Action Bar */}
      <footer className="grid grid-cols-[1.15fr_1fr_0.9fr_0.9fr] border-t border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0B1120]">
        <button
          type="button"
          onClick={handleRunAiBrief}
          disabled={!assessment || previewEmpty || aiBriefLoading}
          className="lg-btn-shine inline-flex items-center justify-center gap-1 bg-indigo-600 py-2.5 px-1.5 font-mono text-[10px] font-bold uppercase text-white hover:bg-indigo-500 active:scale-[0.97] disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap"
        >
          {aiBriefLoading ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Sparkles className="w-3 h-3" />
          )}
          AI Explain
        </button>

        <button
          type="button"
          onClick={handleDeepScan}
          disabled={!assessment || previewEmpty || deepScanning}
          title={`Deep Scan (${formatShortcutKeys(LINKGUARD_SHORTCUTS[1])})`}
          className="lg-btn-shine border-l border-slate-950 dark:border-slate-700 inline-flex items-center justify-center gap-1 bg-slate-950 dark:bg-sky-500 py-2.5 px-1.5 font-mono text-[10px] font-bold uppercase text-white dark:text-slate-950 hover:bg-sky-600 dark:hover:bg-sky-400 active:scale-[0.97] disabled:opacity-50 transition-all cursor-pointer whitespace-nowrap"
        >
          {deepScanning && <Loader2 className="w-3 h-3 animate-spin" />}
          Deep Scan
        </button>

        <button
          type="button"
          onClick={() => void handleToggleWhitelist()}
          disabled={!assessment || previewEmpty || trustBusy}
          title={
            isExactWhitelisted
              ? `Remove ${currentRootDomain} from Allow List`
              : isPatternWhitelisted
              ? `${currentRootDomain} is matched by a wildcard Allow List rule`
              : currentRootDomain
              ? `Whitelist ${currentRootDomain}`
              : undefined
          }
          className={`border-l border-slate-200 dark:border-slate-700 inline-flex items-center justify-center gap-1 py-2.5 px-1.5 font-mono text-[10px] font-bold uppercase active:scale-[0.97] disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap ${
            isWhitelisted
              ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              : 'bg-white dark:bg-[#0B1120] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-slate-950'
          }`}
        >
          {trustBusy && <Loader2 className="w-3 h-3 animate-spin" />}
          {trustBusy ? 'Saving...' : isWhitelisted ? 'Trusted' : 'Trust'}
        </button>

        <button
          type="button"
          onClick={() => void handleBlock()}
          disabled={!assessment || previewEmpty || blockBusy}
          className="border-l border-slate-200 dark:border-slate-700 inline-flex items-center justify-center gap-1 bg-white dark:bg-[#0B1120] py-2.5 px-1.5 font-mono text-[10px] font-bold uppercase text-rose-600 dark:text-rose-300 hover:bg-rose-500 hover:text-white active:scale-[0.97] disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap"
        >
          {blockBusy && <Loader2 className="w-3 h-3 animate-spin" />}
          {blockBusy ? 'Blocking...' : 'Block'}
        </button>
      </footer>

      {/* 4. Fresh 2027 Pixel Checkerboard Strip */}
      <PixelAccentStrip
        height={8}
        animated={deepScanning || aiBriefLoading || trustBusy || blockBusy || importingDefaults || signingOutExt}
      />
    </div>
  );
}
