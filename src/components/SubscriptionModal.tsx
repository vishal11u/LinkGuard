import { useState } from 'react';
import {
  Check,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BillingInterval } from '../types/billing';
import { createCheckoutSession, createPortalSession } from '../engine/billingClient';
import { PixelAccentStrip, PixelShieldMark } from './PixelAssets';

export function SubscriptionModal() {
  const {
    user,
    signingIn,
    billingStatus,
    billingLoading,
    aiQuota,
    hasProAccess,
    paywallOpen,
    paywallReason,
    closePaywall,
    signInWithGoogle,
    refreshBillingStatus,
  } = useAuth();

  const [interval, setInterval] = useState<BillingInterval>('monthly');
  const [busyAction, setBusyAction] = useState<'checkout' | 'portal' | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!paywallOpen) return null;

  const busy = busyAction !== null;
  const anyLoading = billingLoading || busy || signingIn;

  const configured = billingStatus?.configured ?? false;
  const sub = billingStatus?.subscription;
  const planAvailable =
    interval === 'yearly'
      ? billingStatus?.plans?.yearly?.available ?? false
      : billingStatus?.plans?.monthly?.available ?? false;
  const otherInterval: BillingInterval = interval === 'yearly' ? 'monthly' : 'yearly';
  const otherPlanAvailable =
    otherInterval === 'yearly'
      ? billingStatus?.plans?.yearly?.available ?? false
      : billingStatus?.plans?.monthly?.available ?? false;

  const limits = billingStatus?.aiLimits ?? {
    dailyLimit: 25,
    monthlyLimit: 250,
    videoScriptsLimit: 25,
    perMinuteLimit: 10,
  };
  const effectiveInterval = planAvailable ? interval : otherPlanAvailable ? otherInterval : interval;
  const formattedPeriodEnd = sub?.currentPeriodEnd
    ? new Date(sub.currentPeriodEnd).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : null;

  const handleSubscribe = async () => {
    setError(null);
    if (!user) {
      await signInWithGoogle();
      return;
    }
    setBusyAction('checkout');
    try {
      const checkoutUrl = await createCheckoutSession(effectiveInterval);
      window.location.assign(checkoutUrl);
    } catch (err: any) {
      setError(err?.message || 'Unable to open secure checkout.');
      setBusyAction(null);
    }
  };

  const handleManageBilling = async () => {
    setError(null);
    setBusyAction('portal');
    try {
      const portalUrl = await createPortalSession();
      window.location.assign(portalUrl);
    } catch (err: any) {
      setError(err?.message || 'Unable to open billing portal.');
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lg-pro-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy && !signingIn) closePaywall();
      }}
    >
      <div className="lg-pop w-full max-w-2xl border border-slate-950 dark:border-slate-500 bg-white dark:bg-[#0F172A] shadow-[8px_8px_0px_#6366F1] overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-indigo-50/90 via-white to-sky-50/80 dark:from-indigo-950/50 dark:via-[#0F172A] dark:to-slate-900 shrink-0">
          <div className="inline-flex items-center gap-2 font-bold text-slate-950 dark:text-white">
            <PixelShieldMark size={20} />
            <span>LinkGuard Pro</span>
            <span className="inline-flex items-center gap-1 bg-indigo-600 text-white px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider">
              <Crown className="w-2.5 h-2.5" />
              AI Suite
            </span>
          </div>
          <button
            type="button"
            disabled={busy || signingIn}
            onClick={closePaywall}
            aria-label="Close subscription dialog"
            className="lg-pressable p-1 text-slate-500 hover:text-slate-950 dark:hover:text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live indeterminate progress strip during billing API or redirect actions */}
        {anyLoading && (
          <div className="h-1 w-full bg-indigo-100 dark:bg-slate-800 overflow-hidden shrink-0" role="progressbar" aria-label="Processing billing request">
            <div className="h-full w-full bg-gradient-to-r from-indigo-600 via-sky-400 to-indigo-600 animate-pulse" />
          </div>
        )}

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-sky-400">
              <Sparkles className="w-3.5 h-3.5" />
              {hasProAccess ? 'Subscription Active' : 'Paid AI Membership'}
            </div>
            <h2
              id="lg-pro-title"
              className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white"
            >
              {hasProAccess
                ? 'Your LinkGuard Pro AI access is unlocked'
                : 'Unlock AI threat briefs, scam message scans & promo scripts'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {paywallReason ||
                'Core URL, DOM trap, QR, and download protection stays free forever. LinkGuard Pro unlocks every Gemini-powered AI feature across the web app and Chrome extension.'}
            </p>
          </div>

          {/* Active Subscription Banner */}
          {hasProAccess && sub && (
            <div className="border border-emerald-400 dark:border-emerald-500/50 bg-emerald-50/80 dark:bg-emerald-950/30 p-3.5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <div className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    LinkGuard Pro ({sub.interval === 'yearly' ? 'Yearly' : 'Monthly'}) ·{' '}
                    {sub.status === 'trialing' ? 'Trial Active' : 'Active'}
                  </div>
                  {formattedPeriodEnd && (
                    <p className="text-emerald-800/90 dark:text-emerald-300/90 font-mono text-[11px]">
                      {sub.cancelAtPeriodEnd
                        ? `Ends on ${formattedPeriodEnd}`
                        : `Renews on ${formattedPeriodEnd}`}
                    </p>
                  )}
                </div>
                {sub.hasCustomerPortal && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleManageBilling}
                    className="lg-pressable inline-flex items-center justify-center gap-1.5 border border-emerald-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-[11px] font-bold uppercase text-emerald-800 dark:text-emerald-200 hover:bg-emerald-600 hover:text-white disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    {busyAction === 'portal' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CreditCard className="w-3.5 h-3.5" />}
                    {busyAction === 'portal' ? 'Opening portal...' : 'Manage Billing'}
                  </button>
                )}
              </div>

              {aiQuota && (
                <div className="border-t border-emerald-300/70 dark:border-emerald-500/30 pt-2.5 grid sm:grid-cols-3 gap-2.5 font-mono text-[10px]">
                  {[
                    {
                      label: 'Today',
                      used: aiQuota.dailyUsed,
                      limit: aiQuota.dailyLimit,
                      remaining: aiQuota.dailyRemaining,
                    },
                    {
                      label: 'This Month',
                      used: aiQuota.monthlyUsed,
                      limit: aiQuota.monthlyLimit,
                      remaining: aiQuota.monthlyRemaining,
                    },
                    {
                      label: 'Promo Scripts / mo',
                      used: aiQuota.videoScriptsUsed,
                      limit: aiQuota.videoScriptsLimit,
                      remaining: aiQuota.videoScriptsRemaining,
                    },
                  ].map((item) => {
                    const pct = Math.min(100, Math.round((item.used / Math.max(1, item.limit)) * 100));
                    const nearCap = pct >= 80;
                    return (
                      <div key={item.label} className="space-y-1">
                        <div className="flex items-center justify-between text-emerald-950 dark:text-emerald-100 tabular-nums">
                          <span className="uppercase opacity-75">{item.label}</span>
                          <span className="font-bold">
                            {item.remaining}/{item.limit} left
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-emerald-200/80 dark:bg-emerald-900/60 overflow-hidden">
                          <div
                            className={`h-full transition-[width] duration-300 ${
                              nearCap ? 'bg-amber-500' : 'bg-emerald-600 dark:bg-emerald-400'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Billing Interval Toggle */}
          {!hasProAccess && (billingStatus?.plans?.monthly?.available || billingStatus?.plans?.yearly?.available) && (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="inline-flex border border-slate-950 dark:border-slate-600 bg-slate-100 dark:bg-slate-900 p-0.5">
                {(['monthly', 'yearly'] as const).map((opt) => {
                  const avail =
                    opt === 'yearly'
                      ? Boolean(billingStatus?.plans?.yearly?.available)
                      : Boolean(billingStatus?.plans?.monthly?.available);
                  const selected = effectiveInterval === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={!avail || anyLoading}
                      onClick={() => setInterval(opt)}
                      className={`px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        selected
                          ? 'bg-slate-950 text-white dark:bg-sky-400 dark:text-slate-950'
                          : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      {opt === 'monthly' ? 'Monthly' : 'Yearly'}
                    </button>
                  );
                })}
              </div>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 uppercase">
                UPI, RuPay &amp; global cards · Final price shown on Dodo Checkout
              </span>
            </div>
          )}

          {/* Plan Comparison */}
          <div className="grid sm:grid-cols-2 gap-3.5">
            <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
              <div>
                <div className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  Always Free
                </div>
                <div className="text-lg font-extrabold text-slate-950 dark:text-white mt-0.5">
                  Core Shield
                </div>
              </div>
              <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                {[
                  'Real-time URL, Punycode & lookalike scanner',
                  'DOM credential form & clickjack defense',
                  'Download, clipboard & push-spam alerts',
                  'Local QR scanner, rules & allow/block lists',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-2 border-indigo-600 dark:border-sky-400 bg-indigo-50/50 dark:bg-indigo-950/25 p-4 space-y-3">
              <div>
                <div className="font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-sky-400 inline-flex items-center gap-1">
                  <Crown className="w-3 h-3" />
                  Subscription Required
                </div>
                <div className="text-lg font-extrabold text-slate-950 dark:text-white mt-0.5">
                  LinkGuard Pro AI
                </div>
              </div>
              <ul className="space-y-2 text-xs text-slate-800 dark:text-slate-200">
                {[
                  `Up to ${limits.dailyLimit} AI calls/day · ${limits.monthlyLimit}/month`,
                  'AI Site Security Briefs with brand impersonation checks',
                  'AI Scam & Phishing Message Inspector (SMS, WhatsApp, Email)',
                  `Streaming AI Advisor & ${limits.videoScriptsLimit} promo scripts/month`,
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-sky-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[10px] font-mono text-indigo-900/75 dark:text-sky-200/75 pt-1 border-t border-indigo-200/80 dark:border-sky-400/25">
                Fair-use cap: {limits.perMinuteLimit}/min burst · resets daily/monthly (UTC)
              </p>
            </div>
          </div>

          {/* Live status loader while fetching billing configuration / subscription */}
          {billingLoading && !busy && (
            <div className="border border-sky-300 dark:border-sky-500/40 bg-sky-50/80 dark:bg-sky-950/35 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-sky-900 dark:text-sky-200">
              <Loader2 className="w-4 h-4 animate-spin shrink-0 text-sky-600 dark:text-sky-400" />
              <span className="font-medium">
                Checking Dodo Payments &amp; verifying your subscription status...
              </span>
            </div>
          )}

          {/* Live status banner during checkout or portal redirect */}
          {busyAction && (
            <div className="border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50/90 dark:bg-indigo-950/40 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-indigo-900 dark:text-indigo-200">
              <Loader2 className="w-4 h-4 animate-spin shrink-0 text-indigo-600 dark:text-sky-400" />
              <span className="font-medium">
                {busyAction === 'checkout'
                  ? 'Creating secure Dodo Payments checkout session... Redirecting you shortly.'
                  : 'Opening Dodo Payments customer portal... Redirecting you shortly.'}
              </span>
            </div>
          )}

          {/* Distinguish unreachable billing API vs truly missing Dodo Payments keys */}
          {!billingLoading && billingStatus === null && (
            <div className="border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-3 text-xs text-amber-950 dark:text-amber-200 space-y-2">
              <div className="font-bold font-mono text-[10px] uppercase tracking-wider">
                Could Not Reach Billing Server
              </div>
              <p className="leading-relaxed">
                Your Dodo Payments keys may already be added, but <code className="font-mono font-semibold">/api/billing/status</code> did not respond on this site yet. If you are viewing the Vercel URL, push the latest code (including <code className="font-mono font-semibold">api/index.ts</code> and <code className="font-mono font-semibold">vercel.json</code>) and trigger a fresh <strong>Redeploy</strong> in Vercel so the API routes and environment variables go live.
              </p>
              <button
                type="button"
                disabled={billingLoading || busy}
                onClick={() => void refreshBillingStatus()}
                className="lg-pressable inline-flex items-center gap-1.5 border border-amber-600/60 bg-white dark:bg-slate-900 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-amber-950 dark:text-amber-100 hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${billingLoading ? 'animate-spin' : ''}`} />
                {billingLoading ? 'Checking...' : 'Retry Check'}
              </button>
            </div>
          )}

          {!billingLoading && billingStatus !== null && !configured && (
            <div className="border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-3 text-xs text-amber-950 dark:text-amber-200 space-y-2">
              <div className="font-bold font-mono text-[10px] uppercase tracking-wider">
                Dodo Payments Setup Pending
              </div>
              <p className="leading-relaxed">
                AI features stay locked until an active Dodo subscription is verified server-side. To accept real payments (UPI, RuPay, and global cards), add{' '}
                <code className="font-mono font-semibold">DODO_PAYMENTS_API_KEY</code>,{' '}
                <code className="font-mono font-semibold">DODO_PAYMENTS_WEBHOOK_KEY</code>, and{' '}
                <code className="font-mono font-semibold">DODO_PRODUCT_MONTHLY</code> (or{' '}
                <code className="font-mono font-semibold">DODO_PRODUCT_YEARLY</code>) in{' '}
                <span className="font-semibold">Settings &gt; Secrets</span> and Vercel, then redeploy.
              </p>
              <button
                type="button"
                disabled={billingLoading || busy}
                onClick={() => void refreshBillingStatus()}
                className="lg-pressable inline-flex items-center gap-1.5 border border-amber-600/60 bg-white dark:bg-slate-900 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-amber-950 dark:text-amber-100 hover:bg-amber-100 dark:hover:bg-amber-900/50 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${billingLoading ? 'animate-spin' : ''}`} />
                {billingLoading ? 'Checking...' : 'Retry Check'}
              </button>
            </div>
          )}

          {error && (
            <div className="border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-500/40 px-3 py-2 text-xs text-rose-800 dark:text-rose-200 font-medium">
              {error}
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            {!hasProAccess && (
              <button
                type="button"
                disabled={busy || signingIn || (Boolean(user) && billingLoading) || (Boolean(user) && !configured)}
                onClick={handleSubscribe}
                className="lg-pressable lg-btn-shine flex-1 inline-flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-sky-500 hover:from-indigo-500 hover:to-sky-400 disabled:opacity-50 disabled:cursor-not-allowed text-white font-mono text-xs font-bold uppercase tracking-wide py-3 px-4 cursor-pointer"
              >
                {busyAction === 'checkout' || signingIn || (Boolean(user) && billingLoading && !configured) ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : user ? (
                  <ExternalLink className="w-4 h-4" />
                ) : (
                  <Crown className="w-4 h-4" />
                )}
                {signingIn
                  ? 'Signing in...'
                  : busyAction === 'checkout'
                  ? 'Opening Dodo Checkout...'
                  : !user
                  ? 'Sign in with Google to Subscribe'
                  : billingLoading && !configured
                  ? 'Checking Billing...'
                  : configured
                  ? `Subscribe (${effectiveInterval === 'yearly' ? 'Yearly' : 'Monthly'})`
                  : 'Connect Dodo to Enable Checkout'}
              </button>
            )}

            {user && !hasProAccess && configured && (
              <button
                type="button"
                disabled={billingLoading || busy}
                onClick={() => void refreshBillingStatus()}
                className="lg-pressable inline-flex items-center justify-center gap-1.5 border border-slate-300 dark:border-slate-700 px-4 py-3 font-mono text-[11px] font-bold uppercase text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${billingLoading ? 'animate-spin' : ''}`} />
                {billingLoading ? 'Checking...' : 'I Already Paid'}
              </button>
            )}

            <button
              type="button"
              disabled={busy || signingIn}
              onClick={closePaywall}
              className="lg-pressable border border-slate-300 dark:border-slate-700 px-4 py-3 font-mono text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              {hasProAccess ? 'Done' : 'Continue Free'}
            </button>
          </div>
        </div>

        <PixelAccentStrip height={8} animated />
      </div>
    </div>
  );
}
