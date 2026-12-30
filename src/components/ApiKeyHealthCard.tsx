import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Gauge,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { AiKeyStatusResult, AiKeyValidationStatus } from '../types/ai';
import {
  API_BASE_CHANGED_EVENT,
  getOptionalApiBase,
  validateGeminiApiKey,
} from '../engine/aiClient';
import { openWebAppPage } from '../engine/extensionAuth';
import { handleSpotlightMove } from '../utils/spotlight';

interface ApiKeyHealthCardProps {
  compact?: boolean;
}

const STATUS_META: Record<
  AiKeyValidationStatus,
  { label: string; badgeClass: string; boxClass: string; icon: typeof CheckCircle2 }
> = {
  active: {
    label: 'Active',
    badgeClass:
      'border-emerald-600 bg-emerald-500 text-slate-950 dark:border-emerald-400',
    boxClass:
      'border-emerald-400/70 bg-emerald-50/75 text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-950/30 dark:text-emerald-100',
    icon: CheckCircle2,
  },
  missing: {
    label: 'Missing Key',
    badgeClass:
      'border-amber-500 bg-amber-400 text-slate-950',
    boxClass:
      'border-amber-400/80 bg-amber-50/80 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-100',
    icon: AlertTriangle,
  },
  account_disabled: {
    label: 'Account Disabled',
    badgeClass:
      'border-rose-600 bg-rose-500 text-white',
    boxClass:
      'border-rose-400/80 bg-rose-50/85 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100',
    icon: ShieldAlert,
  },
  auth_failed: {
    label: 'Auth Failed',
    badgeClass:
      'border-rose-600 bg-rose-500 text-white',
    boxClass:
      'border-rose-400/80 bg-rose-50/85 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100',
    icon: XCircle,
  },
  invalid_key: {
    label: 'Invalid Key',
    badgeClass:
      'border-rose-600 bg-rose-500 text-white',
    boxClass:
      'border-rose-400/80 bg-rose-50/85 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100',
    icon: XCircle,
  },
  rate_limited: {
    label: 'Rate Limited',
    badgeClass:
      'border-amber-500 bg-amber-400 text-slate-950',
    boxClass:
      'border-amber-400/80 bg-amber-50/80 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-100',
    icon: Gauge,
  },
  error: {
    label: 'Check Failed',
    badgeClass:
      'border-rose-600 bg-rose-500 text-white',
    boxClass:
      'border-rose-400/80 bg-rose-50/85 text-rose-950 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-100',
    icon: AlertTriangle,
  },
};

export function ApiKeyHealthCard({ compact = false }: ApiKeyHealthCardProps) {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<AiKeyStatusResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [apiBase, setApiBase] = useState<string | null>(() => getOptionalApiBase());

  useEffect(() => {
    const sync = () => setApiBase(getOptionalApiBase());
    sync();
    window.addEventListener(API_BASE_CHANGED_EVENT, sync);
    return () => window.removeEventListener(API_BASE_CHANGED_EVENT, sync);
  }, []);

  const isOfflineExtension = apiBase === null;

  const handleValidate = async () => {
    if (checking || isOfflineExtension) return;
    setChecking(true);
    setError(null);
    try {
      const next = await validateGeminiApiKey();
      setResult(next);
    } catch (err: any) {
      setError(err?.message || 'Could not reach the validation endpoint.');
    } finally {
      setChecking(false);
    }
  };

  const meta = result ? STATUS_META[result.status] : null;
  const StatusIcon = meta?.icon;
  const checkedTime = result
    ? new Date(result.checkedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  const rateEntries: Array<{ label: string; value: string }> = result?.rateLimit
    ? (
        [
          { label: 'Req Limit', value: result.rateLimit.limitRequests },
          { label: 'Req Left', value: result.rateLimit.remainingRequests },
          { label: 'Req Reset', value: result.rateLimit.resetRequests },
          { label: 'Token Limit', value: result.rateLimit.limitTokens },
          { label: 'Tokens Left', value: result.rateLimit.remainingTokens },
          { label: 'Token Reset', value: result.rateLimit.resetTokens },
          { label: 'Retry After', value: result.rateLimit.retryAfter },
        ] satisfies Array<{ label: string; value: string | undefined }>
      ).filter((item): item is { label: string; value: string } => Boolean(item.value))
    : [];

  if (compact) {
    return (
      <div className="px-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            <KeyRound className="w-3.5 h-3.5 text-indigo-600 dark:text-sky-400" />
            Gemini AI Key Status
          </span>
          {meta && (
            <span
              className={`border px-1.5 py-[1px] font-mono text-[9px] font-bold uppercase leading-tight ${meta.badgeClass}`}
            >
              {meta.label}
            </span>
          )}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
          Verify the server&apos;s active Gemini API key and check for rate limits or disabled-account errors.
        </p>

        {isOfflineExtension ? (
          <div className="flex items-center justify-between gap-2 border border-amber-300 dark:border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/30 px-2.5 py-2 text-[10px] text-amber-900 dark:text-amber-200">
            <span>Validation runs through the LinkGuard web server.</span>
            <button
              type="button"
              onClick={() => openWebAppPage('/rules')}
              className="font-mono font-bold uppercase underline shrink-0 cursor-pointer"
            >
              Open Web
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleValidate}
              disabled={checking}
              className="flex-1 inline-flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white py-1.5 px-2.5 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              {checking ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin" />
                  Checking…
                </>
              ) : (
                <>
                  <Activity className="w-3 h-3" />
                  Validate Key
                </>
              )}
            </button>
            <a
              href="https://aistudio.google.com/usage"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-500 px-2 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-700 dark:text-slate-200 transition-colors shrink-0"
              title="Open Google AI Studio usage & billing"
            >
              Usage
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {error && (
          <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">{error}</p>
        )}

        {result && meta && StatusIcon && (
          <div className={`border p-2 space-y-1 text-[10px] leading-snug lg-enter ${meta.boxClass}`}>
            <div className="flex items-start gap-1.5 font-semibold">
              <StatusIcon className="w-3.5 h-3.5 shrink-0 mt-[1px]" />
              <span>{result.message}</span>
            </div>
            <div className="font-mono text-[9px] opacity-80 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>HTTP {result.httpStatus}</span>
              {result.latencyMs !== null && <span>· {result.latencyMs}ms</span>}
              {checkedTime && <span>· {checkedTime}</span>}
            </div>
            {rateEntries.length > 0 && (
              <div className="pt-1 flex flex-wrap gap-1.5 font-mono text-[9px]">
                {rateEntries.map((entry) => (
                  <span key={entry.label} className="border border-current/25 px-1 py-[1px] tabular-nums">
                    {entry.label}: {entry.value}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <section
      onPointerMove={handleSpotlightMove}
      className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#0F172A] dark:shadow-[5px_5px_0px_#0EA5E9] overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <KeyRound className="w-4 h-4 text-indigo-600 dark:text-sky-400" />
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-950 dark:text-white">
              Gemini API Key &amp; Limits
            </h3>
            {meta ? (
              <span
                className={`border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase leading-none ${meta.badgeClass}`}
              >
                {meta.label}
              </span>
            ) : (
              <span className="border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase leading-none text-slate-600 dark:text-slate-300">
                Not checked
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tests your server-side <code className="font-mono font-semibold">GEMINI_API_KEY</code> secret without exposing it or burning free AI checks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleValidate}
            disabled={checking || isOfflineExtension}
            className="lg-pressable lg-btn-shine inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white px-3.5 py-2 font-mono text-[11px] font-bold uppercase cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            {checking ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Validating…
              </>
            ) : result ? (
              <>
                <RefreshCw className="w-3.5 h-3.5" />
                Re-check Key
              </>
            ) : (
              <>
                <Activity className="w-3.5 h-3.5" />
                Validate Key
              </>
            )}
          </button>

          <a
            href="https://aistudio.google.com/usage"
            target="_blank"
            rel="noopener noreferrer"
            className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-500 px-3 py-2 font-mono text-[11px] font-bold uppercase text-slate-800 dark:text-slate-200 transition-colors"
          >
            Usage &amp; Billing
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      <div className="p-5 space-y-4">
        {error && (
          <div className="border border-rose-400 bg-rose-50 dark:border-rose-500/40 dark:bg-rose-950/35 px-4 py-3 text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {!result && !error && (
          <div className="border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
            <span>
              Click <strong>Validate Key</strong> to confirm the key is active, measure response latency, and inspect any rate-limit headers returned by Google.
            </span>
          </div>
        )}

        {result && meta && StatusIcon && (
          <div className="space-y-3 lg-enter">
            <div className={`border p-4 space-y-2 ${meta.boxClass}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <StatusIcon className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="text-xs font-bold leading-snug">{result.message}</p>
                </div>
                <span className="font-mono text-[10px] font-bold uppercase opacity-80 tabular-nums shrink-0">
                  HTTP {result.httpStatus}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] opacity-85 tabular-nums pt-0.5">
                <span>Model: {result.model}</span>
                <span>Configured: {result.configured ? 'Yes' : 'No'}</span>
                {result.latencyMs !== null && <span>Latency: {result.latencyMs}ms</span>}
                {checkedTime && <span>Checked: {checkedTime}</span>}
              </div>

              {(result.status === 'account_disabled' ||
                result.status === 'missing' ||
                result.status === 'auth_failed' ||
                result.status === 'invalid_key') && (
                <p className="text-[11px] opacity-90 pt-1 border-t border-current/15 leading-relaxed">
                  Replace <code className="font-mono font-bold">GEMINI_API_KEY</code> in{' '}
                  <strong>Settings &gt; Secrets</strong> with a newly created active key from Google AI Studio, then restart the app preview and click <strong>Re-check Key</strong>.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Rate Limits */}
              <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2">
                <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  <Gauge className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  Rate-Limit Headers
                </div>
                {rateEntries.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2">
                    {rateEntries.map((entry) => (
                      <div
                        key={entry.label}
                        className="border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                      >
                        <div className="font-mono text-[9px] uppercase text-slate-500 dark:text-slate-400">
                          {entry.label}
                        </div>
                        <div className="font-mono text-xs font-bold tabular-nums text-slate-950 dark:text-white">
                          {entry.value}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                    No live <code className="font-mono">x-ratelimit-*</code> headers were returned on this response. Use Google AI Studio Usage to inspect RPM, TPM, and daily quotas.
                  </p>
                )}
              </div>

              {/* Account Balance transparency */}
              <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2">
                <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  <Activity className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  Account Balance &amp; Billing
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                  {result.billingNote}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
