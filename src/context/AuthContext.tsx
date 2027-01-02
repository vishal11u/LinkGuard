import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase/config';
import { getApiCredentialsMode, getOptionalApiBase } from '../engine/aiClient';
import {
  QUOTA_UPDATED_EVENT,
  QuotaActionKind,
  QuotaUpdatedDetail,
  buildDeviceHeaders,
} from '../engine/deviceId';
import {
  AI_QUOTA_UPDATED_EVENT,
  AiQuotaSnapshot,
  AiQuotaUpdatedDetail,
  BillingStatusResponse,
  SUBSCRIPTION_REQUIRED_EVENT,
  SubscriptionRequiredDetail,
} from '../types/billing';
import { fetchBillingStatus } from '../engine/billingClient';

export const FREE_USAGE_LIMIT = 5;
const GUEST_USAGE_KEY = 'lg_guest_usage_count_v1';
const AI_ACTIONS = new Set<QuotaActionKind>(['ai_brief', 'ai_message', 'ai_ask', 'ai_video_script']);

function readGuestUsageCache(): number {
  try {
    const raw = window.localStorage.getItem(GUEST_USAGE_KEY);
    const num = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(num) && num >= 0 ? Math.min(num, FREE_USAGE_LIMIT) : 0;
  } catch {
    return 0;
  }
}

function writeGuestUsageCache(count: number): void {
  try {
    const clamped = Math.min(Math.max(0, Math.floor(count)), FREE_USAGE_LIMIT);
    window.localStorage.setItem(GUEST_USAGE_KEY, String(clamped));
  } catch {
    // ignore storage errors
  }
}

export type AuthNoticeType = 'signing_in' | 'signed_in' | 'signing_out' | 'signed_out' | 'error';

export interface AuthNotice {
  id: number;
  type: AuthNoticeType;
  message: string;
  detail?: string;
  loading?: boolean;
  at: number;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  guestUsageCount: number;
  remainingFreeUses: number;
  isLimitReached: boolean;
  freeLimit: number;
  loginModalOpen: boolean;
  loginReason: string | null;
  authError: string | null;
  signingIn: boolean;
  signingOut: boolean;
  authNotice: AuthNotice | null;
  dismissAuthNotice: () => void;
  billingStatus: BillingStatusResponse | null;
  billingLoading: boolean;
  aiQuota: AiQuotaSnapshot | null;
  hasProAccess: boolean;
  paywallOpen: boolean;
  paywallReason: string | null;
  openPaywall: (reason?: string) => void;
  closePaywall: () => void;
  refreshBillingStatus: (overrideUser?: User | null) => Promise<BillingStatusResponse | null>;
  openLoginModal: (reason?: string) => void;
  closeLoginModal: () => void;
  refreshQuota: () => Promise<number>;
  requireQuota: (actionLabel?: string, kind?: QuotaActionKind) => Promise<boolean>;
  signInWithGoogle: () => Promise<User | null>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [guestUsageCount, setGuestUsageCount] = useState<number>(() => readGuestUsageCache());
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginReason, setLoginReason] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [authNotice, setAuthNotice] = useState<AuthNotice | null>(null);
  const [billingStatus, setBillingStatus] = useState<BillingStatusResponse | null>(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [paywallReason, setPaywallReason] = useState<string | null>(null);

  const authNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authNoticeSeqRef = useRef(0);
  const authInitDoneRef = useRef(false);
  const prevUidRef = useRef<string | null>(null);

  const dismissAuthNotice = useCallback(() => {
    if (authNoticeTimerRef.current) {
      clearTimeout(authNoticeTimerRef.current);
      authNoticeTimerRef.current = null;
    }
    setAuthNotice(null);
  }, []);

  const emitAuthNotice = useCallback(
    (type: AuthNoticeType, message: string, detail?: string, loading = false) => {
      if (authNoticeTimerRef.current) {
        clearTimeout(authNoticeTimerRef.current);
        authNoticeTimerRef.current = null;
      }
      const next: AuthNotice = {
        id: ++authNoticeSeqRef.current,
        type,
        message,
        detail,
        loading,
        at: Date.now(),
      };
      setAuthNotice(next);
      if (!loading) {
        const delay = type === 'error' ? 6000 : 4800;
        authNoticeTimerRef.current = setTimeout(() => {
          setAuthNotice((curr) => (curr?.id === next.id ? null : curr));
          authNoticeTimerRef.current = null;
        }, delay);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (authNoticeTimerRef.current) {
        clearTimeout(authNoticeTimerRef.current);
      }
    };
  }, []);

  const syncUsedCount = useCallback((used: number, preferHigher = false) => {
    const normalized = Math.min(Math.max(0, Math.floor(used)), FREE_USAGE_LIMIT);
    setGuestUsageCount((prev) => {
      const next = preferHigher ? Math.max(prev, normalized) : normalized;
      writeGuestUsageCache(next);
      return next;
    });
  }, []);

  const openLoginModal = useCallback((reason?: string) => {
    setAuthError(null);
    setLoginReason(reason ?? null);
    setLoginModalOpen(true);
  }, []);

  const closeLoginModal = useCallback(() => {
    setLoginModalOpen(false);
    setAuthError(null);
  }, []);

  const refreshBillingStatus = useCallback(async (): Promise<BillingStatusResponse | null> => {
    setBillingLoading(true);
    try {
      const status = await fetchBillingStatus();
      if (status) {
        setBillingStatus(status);
      }
      return status;
    } catch {
      return null;
    } finally {
      setBillingLoading(false);
    }
  }, []);

  const openPaywall = useCallback((reason?: string) => {
    setPaywallReason(reason ?? null);
    setPaywallOpen(true);
    void refreshBillingStatus();
  }, [refreshBillingStatus]);

  const closePaywall = useCallback(() => {
    setPaywallOpen(false);
  }, []);

  const buildQuotaHeaders = useCallback(async (activeUser: User | null): Promise<Record<string, string>> => {
    const deviceHeaders = await buildDeviceHeaders();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...deviceHeaders,
    };
    if (activeUser) {
      try {
        const token = await activeUser.getIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // treat as guest if token fails
      }
    }
    return headers;
  }, []);

  const refreshQuota = useCallback(async (): Promise<number> => {
    if (auth.currentUser) return 0;
    const base = getOptionalApiBase();
    if (base === null) {
      return readGuestUsageCache();
    }
    try {
      const headers = await buildQuotaHeaders(null);
      const res = await fetch(`${base}/api/quota/status`, {
        method: 'GET',
        headers,
        credentials: getApiCredentialsMode(base),
        cache: 'no-store',
      });
      if (!res.ok) return readGuestUsageCache();
      const data = await res.json();
      if (data?.signedIn) return 0;
      const serverUsed = Number(data?.used);
      if (Number.isFinite(serverUsed) && serverUsed >= 0) {
        const clamped = Math.min(Math.floor(serverUsed), FREE_USAGE_LIMIT);
        syncUsedCount(clamped, false);
        return clamped;
      }
    } catch {
      // fall back to local cache when offline
    }
    return readGuestUsageCache();
  }, [buildQuotaHeaders, syncUsedCount]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      const nextUid = nextUser?.uid ?? null;
      if (!authInitDoneRef.current) {
        authInitDoneRef.current = true;
        prevUidRef.current = nextUid;
      } else if (prevUidRef.current !== nextUid) {
        const hadUser = prevUidRef.current !== null;
        prevUidRef.current = nextUid;
        if (nextUser) {
          const label = nextUser.displayName || nextUser.email || 'your account';
          emitAuthNotice(
            'signed_in',
            `Signed in as ${label}`,
            'Cloud sync, rules & scan history are connected.'
          );
        } else if (hadUser) {
          emitAuthNotice(
            'signed_out',
            'Signed out of LinkGuard',
            'Local protection stays active in guest mode.'
          );
        }
      }

      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setLoginModalOpen(false);
        setLoginReason(null);
        setAuthError(null);
        void refreshBillingStatus();
      } else {
        setBillingStatus((prev) =>
          prev
            ? {
                ...prev,
                signedIn: false,
                aiQuota: null,
                subscription: {
                  status: 'none',
                  active: false,
                  interval: null,
                  currentPeriodEnd: null,
                  cancelAtPeriodEnd: false,
                  hasCustomerPortal: false,
                },
              }
            : null
        );
        void refreshBillingStatus();
        void refreshQuota();
      }
    });
    return unsubscribe;
  }, [emitAuthNotice, refreshBillingStatus, refreshQuota]);

  useEffect(() => {
    const onQuotaEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<QuotaUpdatedDetail>).detail;
      if (!detail) return;
      const computedUsed =
        typeof detail.used === 'number'
          ? detail.used
          : typeof detail.remaining === 'number'
          ? FREE_USAGE_LIMIT - detail.remaining
          : FREE_USAGE_LIMIT;
      syncUsedCount(computedUsed, true);
      if (detail.exceeded) {
        openLoginModal(
          `You have used all ${FREE_USAGE_LIMIT} free checks on this device or browser. Sign in with Google for unlimited checks and cloud history.`
        );
      }
    };
    const onSubscriptionEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<SubscriptionRequiredDetail>).detail;
      if (!detail) return;
      setBillingStatus((prev) =>
        prev
          ? {
              ...prev,
              subscription: { ...prev.subscription, active: false },
            }
          : prev
      );
      openPaywall(detail.message);
    };
    const onAiQuotaEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<AiQuotaUpdatedDetail>).detail;
      if (!detail) return;
      setBillingStatus((prev) => {
        if (!prev) return prev;
        if (detail.aiQuota) {
          return { ...prev, aiQuota: detail.aiQuota };
        }
        if (!prev.aiQuota) return prev;
        const nextDailyRemaining =
          typeof detail.dailyRemaining === 'number'
            ? detail.dailyRemaining
            : prev.aiQuota.dailyRemaining;
        const nextMonthlyRemaining =
          typeof detail.monthlyRemaining === 'number'
            ? detail.monthlyRemaining
            : prev.aiQuota.monthlyRemaining;
        const nextVideoRemaining =
          typeof detail.videoScriptsRemaining === 'number'
            ? detail.videoScriptsRemaining
            : prev.aiQuota.videoScriptsRemaining;
        return {
          ...prev,
          aiQuota: {
            ...prev.aiQuota,
            dailyRemaining: nextDailyRemaining,
            dailyUsed: Math.max(0, prev.aiQuota.dailyLimit - nextDailyRemaining),
            monthlyRemaining: nextMonthlyRemaining,
            monthlyUsed: Math.max(0, prev.aiQuota.monthlyLimit - nextMonthlyRemaining),
            videoScriptsRemaining: nextVideoRemaining,
            videoScriptsUsed: Math.max(0, prev.aiQuota.videoScriptsLimit - nextVideoRemaining),
          },
        };
      });
    };
    window.addEventListener(QUOTA_UPDATED_EVENT, onQuotaEvent);
    window.addEventListener(SUBSCRIPTION_REQUIRED_EVENT, onSubscriptionEvent);
    window.addEventListener(AI_QUOTA_UPDATED_EVENT, onAiQuotaEvent);
    return () => {
      window.removeEventListener(QUOTA_UPDATED_EVENT, onQuotaEvent);
      window.removeEventListener(SUBSCRIPTION_REQUIRED_EVENT, onSubscriptionEvent);
      window.removeEventListener(AI_QUOTA_UPDATED_EVENT, onAiQuotaEvent);
    };
  }, [openLoginModal, openPaywall, syncUsedCount]);

  const hasProAccess = Boolean(user && billingStatus?.subscription?.active);
  const aiQuota = user ? billingStatus?.aiQuota ?? null : null;
  const remainingFreeUses = user
    ? Infinity
    : Math.max(0, FREE_USAGE_LIMIT - guestUsageCount);
  const isLimitReached = !user && guestUsageCount >= FREE_USAGE_LIMIT;

  const requireQuota = useCallback(
    async (actionLabel = 'continue scanning', kind: QuotaActionKind = 'url_scan'): Promise<boolean> => {
      // Every AI action requires a verified signed-in account with an active paid Pro subscription.
      if (AI_ACTIONS.has(kind)) {
        if (!user) {
          openPaywall(`Subscribe to LinkGuard Pro to ${actionLabel}. Sign in with Google to continue.`);
          return false;
        }
        if (hasProAccess) return true;
        const fresh = await refreshBillingStatus();
        if (fresh?.subscription?.active) {
          return true;
        }
        openPaywall(`An active LinkGuard Pro subscription is required to ${actionLabel}.`);
        return false;
      }

      if (user) return true;

      const limitMessage = `You have used all ${FREE_USAGE_LIMIT} free checks on this device or browser. Sign in with Google to ${actionLabel} with unlimited scans and cloud history.`;
      const base = getOptionalApiBase();

      if (base !== null) {
        try {
          const headers = await buildQuotaHeaders(null);
          const res = await fetch(`${base}/api/quota/consume`, {
            method: 'POST',
            headers,
            credentials: getApiCredentialsMode(base),
            body: JSON.stringify({ action: kind }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.status === 402 || data?.code === 'GUEST_QUOTA_EXCEEDED') {
            syncUsedCount(FREE_USAGE_LIMIT, false);
            openLoginModal(limitMessage);
            return false;
          }
          if (res.ok && typeof data?.used === 'number') {
            syncUsedCount(data.used, false);
            return true;
          }
          if (res.ok && data?.signedIn) {
            return true;
          }
          if (res.status === 429) {
            openLoginModal(data?.error || 'Too many guest checks right now. Sign in with Google to continue.');
            return false;
          }
        } catch {
          // fall back to local cache only if the server is completely unreachable
        }
      }

      const current = readGuestUsageCache();
      if (current >= FREE_USAGE_LIMIT) {
        syncUsedCount(current, false);
        openLoginModal(limitMessage);
        return false;
      }
      syncUsedCount(current + 1, false);
      return true;
    },
    [user, hasProAccess, buildQuotaHeaders, openLoginModal, openPaywall, refreshBillingStatus, syncUsedCount]
  );

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setSigningIn(true);
    setAuthError(null);
    emitAuthNotice('signing_in', 'Signing in with Google...', 'Finish sign-in in the popup window.', true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      prevUidRef.current = cred.user.uid;
      setUser(cred.user);
      setLoginModalOpen(false);
      setLoginReason(null);
      const label = cred.user.displayName || cred.user.email || 'your account';
      emitAuthNotice(
        'signed_in',
        `Signed in as ${label}`,
        'Cloud sync, rules & scan history are connected.'
      );
      return cred.user;
    } catch (err: any) {
      const code = String(err?.code ?? '');
      let msg = err?.message || 'Unable to sign in with Google right now.';
      let bannerTitle = 'Sign-in failed';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        msg = 'Sign-in was canceled. Try again whenever you are ready.';
        bannerTitle = 'Sign-in canceled';
      } else if (code === 'auth/popup-blocked') {
        msg = 'Popup was blocked by your browser. Please allow popups and try again.';
        bannerTitle = 'Sign-in popup blocked';
      }
      setAuthError(msg);
      emitAuthNotice('error', bannerTitle, msg);
      return null;
    } finally {
      setSigningIn(false);
    }
  }, [emitAuthNotice]);

  const signOutUser = useCallback(async () => {
    setSigningOut(true);
    const previousUid = prevUidRef.current;
    prevUidRef.current = null;
    emitAuthNotice('signing_out', 'Signing out...', 'Clearing your active session safely.', true);
    try {
      await signOut(auth);
      setUser(null);
      emitAuthNotice(
        'signed_out',
        'Signed out of LinkGuard',
        'Local protection stays active in guest mode.'
      );
      void refreshQuota();
    } catch (err) {
      prevUidRef.current = previousUid;
      emitAuthNotice('error', 'Could not sign out', 'Please try again in a moment.');
      throw err;
    } finally {
      setSigningOut(false);
    }
  }, [emitAuthNotice, refreshQuota]);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        guestUsageCount,
        remainingFreeUses,
        isLimitReached,
        freeLimit: FREE_USAGE_LIMIT,
        loginModalOpen,
        loginReason,
        authError,
        signingIn,
        signingOut,
        authNotice,
        dismissAuthNotice,
        billingStatus,
        billingLoading,
        aiQuota,
        hasProAccess,
        paywallOpen,
        paywallReason,
        openPaywall,
        closePaywall,
        refreshBillingStatus,
        openLoginModal,
        closeLoginModal,
        refreshQuota,
        requireQuota,
        signInWithGoogle,
        signOutUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return ctx;
}
