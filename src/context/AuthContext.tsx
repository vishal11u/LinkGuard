import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase/config';

export const FREE_USAGE_LIMIT = 5;
const GUEST_USAGE_KEY = 'lg_guest_usage_count_v1';

function readGuestUsage(): number {
  try {
    const raw = window.localStorage.getItem(GUEST_USAGE_KEY);
    const num = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(num) && num >= 0 ? Math.min(num, FREE_USAGE_LIMIT) : 0;
  } catch {
    return 0;
  }
}

function writeGuestUsage(count: number): void {
  try {
    window.localStorage.setItem(GUEST_USAGE_KEY, String(Math.max(0, count)));
  } catch {
    // ignore storage errors
  }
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
  openLoginModal: (reason?: string) => void;
  closeLoginModal: () => void;
  requireQuota: (actionLabel?: string) => boolean;
  signInWithGoogle: () => Promise<User | null>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [guestUsageCount, setGuestUsageCount] = useState<number>(() => readGuestUsage());
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginReason, setLoginReason] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setLoginModalOpen(false);
        setLoginReason(null);
        setAuthError(null);
      }
    });
    return unsubscribe;
  }, []);

  const remainingFreeUses = user
    ? Infinity
    : Math.max(0, FREE_USAGE_LIMIT - guestUsageCount);
  const isLimitReached = !user && guestUsageCount >= FREE_USAGE_LIMIT;

  const openLoginModal = useCallback((reason?: string) => {
    setAuthError(null);
    setLoginReason(reason ?? null);
    setLoginModalOpen(true);
  }, []);

  const closeLoginModal = useCallback(() => {
    setLoginModalOpen(false);
    setAuthError(null);
  }, []);

  const requireQuota = useCallback(
    (actionLabel = 'continue scanning'): boolean => {
      if (user) return true;
      const current = readGuestUsage();
      if (current >= FREE_USAGE_LIMIT) {
        setGuestUsageCount(current);
        openLoginModal(
          `You have used all ${FREE_USAGE_LIMIT} free checks. Sign in with Google to ${actionLabel} with unlimited scans and cloud history.`
        );
        return false;
      }
      const next = current + 1;
      writeGuestUsage(next);
      setGuestUsageCount(next);
      return true;
    },
    [user, openLoginModal]
  );

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setUser(cred.user);
      setLoginModalOpen(false);
      setLoginReason(null);
      return cred.user;
    } catch (err: any) {
      const code = String(err?.code ?? '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Sign-in was canceled. Try again whenever you are ready.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups and try again.');
      } else {
        setAuthError(err?.message || 'Unable to sign in with Google right now.');
      }
      return null;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    setUser(null);
  }, []);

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
        openLoginModal,
        closeLoginModal,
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
