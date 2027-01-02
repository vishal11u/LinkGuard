import { Check, Cloud, Loader2, Lock, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PixelAccentStrip, PixelShieldMark } from './PixelAssets';

export function AuthGateModal() {
  const {
    loginModalOpen,
    loginReason,
    authError,
    signingIn,
    remainingFreeUses,
    freeLimit,
    closeLoginModal,
    signInWithGoogle,
  } = useAuth();

  if (!loginModalOpen) return null;

  const limitHit = remainingFreeUses === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lg-auth-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !signingIn) closeLoginModal();
      }}
    >
      <div className="lg-pop w-full max-w-md border border-slate-950 dark:border-slate-500 bg-white dark:bg-[#0F172A] shadow-[8px_8px_0px_#0EA5E9] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-sky-50/80 via-white to-indigo-50/80 dark:from-slate-900 dark:via-[#0F172A] dark:to-indigo-950/40">
          <div className="inline-flex items-center gap-2 font-bold text-slate-950 dark:text-white">
            <PixelShieldMark size={20} />
            <span>LinkGuard Account</span>
          </div>
          <button
            type="button"
            disabled={signingIn}
            onClick={closeLoginModal}
            aria-label="Close sign-in dialog"
            className="lg-pressable p-1 text-slate-500 hover:text-slate-950 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400">
              {limitHit ? <Lock className="w-3.5 h-3.5" /> : <Cloud className="w-3.5 h-3.5" />}
              {limitHit
                ? `${freeLimit}/${freeLimit} Free Checks Used`
                : `${remainingFreeUses}/${freeLimit} Free Checks Remaining`}
            </div>
            <h2
              id="lg-auth-title"
              className="text-xl font-extrabold tracking-tight text-slate-950 dark:text-white"
            >
              {limitHit
                ? 'Sign in to keep scanning for free'
                : 'Save your protection history'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {loginReason ??
                'Every device or browser gets 5 free checks without logging in. Sign in with Google for unlimited checks and private cloud sync.'}
            </p>
          </div>

          <ul className="space-y-2 border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5 text-xs text-slate-700 dark:text-slate-300">
            {[
              'Unlimited core URL scans, DOM trap checks & QR scans',
              'Private scan history and runtime security logs',
              'Saved filters, 7-day heatmap telemetry, and Allow/Block lists',
              'Instant cross-session sync scoped strictly to your account',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          {authError && (
            <div className="border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-500/40 px-3 py-2 text-xs text-rose-800 dark:text-rose-200 font-medium">
              {authError}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={signingIn}
              onClick={signInWithGoogle}
              className="lg-pressable lg-btn-shine w-full inline-flex items-center justify-center gap-2.5 bg-slate-950 dark:bg-sky-500 hover:bg-indigo-600 dark:hover:bg-sky-400 disabled:opacity-60 text-white dark:text-slate-950 font-mono text-xs font-bold uppercase tracking-wide py-3 px-4 cursor-pointer"
            >
              {signingIn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
              )}
              {signingIn ? 'Signing in...' : 'Continue with Google'}
            </button>

            {!limitHit && (
              <button
                type="button"
                disabled={signingIn}
                onClick={closeLoginModal}
                className="lg-pressable w-full border border-slate-300 dark:border-slate-700 py-2 font-mono text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                Keep exploring as guest
              </button>
            )}
          </div>
        </div>

        <PixelAccentStrip height={8} animated />
      </div>
    </div>
  );
}
