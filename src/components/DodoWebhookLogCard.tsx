import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  CreditCard,
  Loader2,
  LogIn,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import {
  WebhookEventOutcome,
  WebhookLogConfigSummary,
  WebhookLogEntry,
  WebhookLogStats,
} from '../types/billing';
import { fetchWebhookLogs, streamWebhookLogs } from '../engine/billingClient';
import { API_BASE_CHANGED_EVENT, getOptionalApiBase } from '../engine/aiClient';
import { useAuth } from '../context/AuthContext';
import { handleSpotlightMove } from '../utils/spotlight';
import { PixelAccentStrip } from './PixelAssets';

type StreamState = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'paused' | 'error';
type FilterOutcome = 'all' | 'processed' | 'ignored' | 'duplicate' | 'failed';

const MAX_CLIENT_EVENTS = 100;

const OUTCOME_META: Record<
  WebhookEventOutcome,
  { label: string; badgeClass: string; rowBorder: string; icon: typeof CheckCircle2 }
> = {
  processed: {
    label: 'Processed',
    badgeClass: 'border-emerald-600 bg-emerald-500 text-slate-950 dark:border-emerald-400',
    rowBorder: 'border-l-emerald-500',
    icon: CheckCircle2,
  },
  ignored: {
    label: 'Ignored',
    badgeClass:
      'border-slate-400 bg-slate-200 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200',
    rowBorder: 'border-l-slate-400',
    icon: Activity,
  },
  duplicate: {
    label: 'Duplicate',
    badgeClass: 'border-sky-500 bg-sky-400 text-slate-950',
    rowBorder: 'border-l-sky-500',
    icon: Copy,
  },
  invalid_signature: {
    label: 'Bad Sig',
    badgeClass: 'border-rose-600 bg-rose-500 text-white',
    rowBorder: 'border-l-rose-500',
    icon: ShieldAlert,
  },
  malformed_payload: {
    label: 'Malformed',
    badgeClass: 'border-amber-500 bg-amber-400 text-slate-950',
    rowBorder: 'border-l-amber-500',
    icon: AlertTriangle,
  },
  unconfigured: {
    label: 'No Key',
    badgeClass: 'border-amber-500 bg-amber-400 text-slate-950',
    rowBorder: 'border-l-amber-500',
    icon: AlertTriangle,
  },
  error: {
    label: 'Failed',
    badgeClass: 'border-rose-600 bg-rose-500 text-white',
    rowBorder: 'border-l-rose-500',
    icon: XCircle,
  },
};

function formatTime(ms: number | null): string {
  if (!ms) return 'Never';
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDateTime(ms: number | null): string {
  if (!ms) return '—';
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatRelative(ms: number | null, nowMs: number): string {
  if (!ms) return 'None yet';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return formatDateTime(ms);
}

function matchesOutcomeFilter(event: WebhookLogEntry, filter: FilterOutcome): boolean {
  if (filter === 'all') return true;
  if (filter === 'failed') {
    return (
      event.outcome === 'invalid_signature' ||
      event.outcome === 'malformed_payload' ||
      event.outcome === 'unconfigured' ||
      event.outcome === 'error'
    );
  }
  return event.outcome === filter;
}

export function DodoWebhookLogCard() {
  const { user, openLoginModal } = useAuth();
  const [apiBase, setApiBase] = useState<string | null>(() => getOptionalApiBase());
  const [events, setEvents] = useState<WebhookLogEntry[]>([]);
  const [stats, setStats] = useState<WebhookLogStats | null>(null);
  const [config, setConfig] = useState<WebhookLogConfigSummary | null>(null);
  const [scope, setScope] = useState<'all' | 'account'>('account');
  const [streamState, setStreamState] = useState<StreamState>('idle');
  const [paused, setPaused] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomeFilter, setOutcomeFilter] = useState<FilterOutcome>('all');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sync = () => setApiBase(getOptionalApiBase());
    sync();
    window.addEventListener(API_BASE_CHANGED_EVENT, sync);
    return () => window.removeEventListener(API_BASE_CHANGED_EVENT, sync);
  }, []);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const isOfflineExtension = apiBase === null;

  const fullWebhookUrl = useMemo(() => {
    const path = config?.endpointPath || '/api/billing/webhook';
    if (apiBase) return `${apiBase.replace(/\/+$/, '')}${path}`;
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}${path}`;
    }
    return path;
  }, [apiBase, config?.endpointPath]);

  const handleCopyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(fullWebhookUrl);
      setCopiedUrl(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      setError('Could not copy webhook URL to clipboard.');
    }
  };

  const applySnapshot = useCallback(
    (snapshot: {
      scope: 'all' | 'account';
      config: WebhookLogConfigSummary;
      stats: WebhookLogStats;
      events: WebhookLogEntry[];
    }) => {
      setScope(snapshot.scope);
      setConfig(snapshot.config);
      setStats(snapshot.stats);
      setEvents(snapshot.events.slice(0, MAX_CLIENT_EVENTS));
      setError(null);
    },
    []
  );

  const handleManualRefresh = useCallback(async () => {
    if (!user || isOfflineExtension || refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      const snapshot = await fetchWebhookLogs({ limit: MAX_CLIENT_EVENTS });
      applySnapshot(snapshot);
    } catch (err: any) {
      setError(err?.message || 'Could not refresh Dodo webhook logs.');
    } finally {
      setRefreshing(false);
    }
  }, [user, isOfflineExtension, refreshing, applySnapshot]);

  // Clear local log view when user signs out
  useEffect(() => {
    if (!user) {
      setEvents([]);
      setStats(null);
      setConfig(null);
      setError(null);
      setStreamState('idle');
      setExpandedId(null);
    }
  }, [user]);

  // Live SSE connection with automatic exponential backoff reconnect & idempotent dedupe
  useEffect(() => {
    if (!user || isOfflineExtension) return;
    if (paused) {
      setStreamState('paused');
      return;
    }

    let cancelled = false;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let activeController: AbortController | null = null;

    const connect = async () => {
      if (cancelled) return;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      setStreamState(attempt === 0 ? 'connecting' : 'reconnecting');
      if (attempt === 0) setLoading(true);

      try {
        await streamWebhookLogs({
          signal: controller.signal,
          onOpen: () => {
            if (cancelled) return;
            attempt = 0;
            setStreamState('live');
            setError(null);
          },
          onInit: (snapshot) => {
            if (cancelled) return;
            setLoading(false);
            applySnapshot(snapshot);
          },
          onEvent: (entry, nextStats) => {
            if (cancelled) return;
            setStats(nextStats);
            setEvents((prev) => {
              if (prev.some((existing) => existing.id === entry.id)) return prev;
              return [entry, ...prev].slice(0, MAX_CLIENT_EVENTS);
            });
            setHighlightedId(entry.id);
            if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
            highlightTimerRef.current = setTimeout(() => {
              setHighlightedId((curr) => (curr === entry.id ? null : curr));
            }, 3500);
          },
          onStats: (nextStats) => {
            if (cancelled) return;
            setStats(nextStats);
          },
        });
      } catch (err: any) {
        if (cancelled || controller.signal.aborted) return;
        setLoading(false);
        setError(err?.message || 'Live webhook stream interrupted. Reconnecting…');
        setStreamState('error');
      }

      if (!cancelled) {
        attempt += 1;
        const delayMs = Math.min(30_000, 1500 * Math.pow(2, Math.min(attempt - 1, 4)));
        setStreamState('reconnecting');
        reconnectTimer = setTimeout(connect, delayMs);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      activeController?.abort();
    };
  }, [user, isOfflineExtension, paused, applySnapshot]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (!matchesOutcomeFilter(ev, outcomeFilter)) return false;
      if (!q) return true;
      return [
        ev.eventType,
        ev.webhookId,
        ev.subscriptionId ?? '',
        ev.customerId ?? '',
        ev.paymentId ?? '',
        ev.subscriptionStatus ?? '',
        ev.summary,
        ev.outcome,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [events, outcomeFilter, search]);

  const streamBadge = useMemo(() => {
    switch (streamState) {
      case 'live':
        return {
          label: 'Live',
          className: 'border-emerald-600 bg-emerald-500 text-slate-950 dark:border-emerald-400',
          pulse: true,
        };
      case 'connecting':
        return {
          label: 'Connecting',
          className: 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-300',
          pulse: true,
        };
      case 'reconnecting':
        return {
          label: 'Reconnecting',
          className: 'border-amber-500 bg-amber-100 text-amber-950 dark:bg-amber-950/50 dark:text-amber-300',
          pulse: true,
        };
      case 'paused':
        return {
          label: 'Paused',
          className: 'border-slate-400 bg-slate-200 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300',
          pulse: false,
        };
      case 'error':
        return {
          label: 'Offline',
          className: 'border-rose-500 bg-rose-100 text-rose-900 dark:bg-rose-950/50 dark:text-rose-300',
          pulse: false,
        };
      default:
        return {
          label: 'Idle',
          className: 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
          pulse: false,
        };
    }
  }, [streamState]);

  const filterOptions: Array<{ key: FilterOutcome; label: string; count?: number }> = [
    { key: 'all', label: 'All', count: stats?.total },
    { key: 'processed', label: 'Processed', count: stats?.processed },
    { key: 'ignored', label: 'Ignored', count: stats?.ignored },
    { key: 'duplicate', label: 'Duplicate', count: stats?.duplicate },
    { key: 'failed', label: 'Failed', count: stats?.failed },
  ];

  return (
    <section
      onPointerMove={handleSpotlightMove}
      className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#10B981] dark:shadow-[5px_5px_0px_#10B981] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Webhook className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-950 dark:text-white">
              Dodo Payments Webhook Event Log
            </h3>
            {user && !isOfflineExtension && (
              <span
                className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase leading-none ${streamBadge.className}`}
                aria-live="polite"
              >
                <Radio className={`w-2.5 h-2.5 ${streamBadge.pulse ? 'animate-pulse' : ''}`} />
                {streamBadge.label}
              </span>
            )}
            {user && !isOfflineExtension && (
              <span className="border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase leading-none text-slate-700 dark:text-slate-300">
                {scope === 'all' ? 'Admin · All Events' : 'Your Account'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time log of verified Dodo webhook deliveries and subscription state changes.
          </p>
        </div>

        {user && !isOfflineExtension && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-500 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="lg-pressable inline-flex items-center gap-1.5 bg-slate-950 dark:bg-emerald-500 text-white dark:text-slate-950 hover:opacity-90 disabled:opacity-60 px-3 py-1.5 font-mono text-[10px] font-bold uppercase cursor-pointer"
            >
              {refreshing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {refreshing ? 'Syncing…' : 'Refresh'}
            </button>
          </div>
        )}
      </div>

      <div className="p-5 space-y-4">
        {/* Offline or Signed-Out Gate */}
        {isOfflineExtension ? (
          <div className="border border-amber-300 dark:border-amber-500/40 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-950 dark:text-amber-200">
            Connect the LinkGuard web server to stream and inspect live Dodo Payments webhook deliveries.
          </div>
        ) : !user ? (
          <div className="border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1 max-w-xl">
              <div className="font-mono text-[11px] font-bold uppercase text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Sign in required to inspect webhook logs
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Sign in with Google to view live subscription updates for your account. Accounts listed in{' '}
                <code className="font-mono">BILLING_ADMIN_EMAILS</code> can inspect all webhook deliveries.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openLoginModal('Sign in to inspect your Dodo Payments webhook log.')}
              className="lg-pressable inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 font-mono text-[11px] font-bold uppercase cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in with Google
            </button>
          </div>
        ) : (
          <>
            {/* Status Telemetry Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 px-3.5 py-2.5">
                <div className="font-mono text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Webhook Signing Key
                </div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-xs font-bold">
                  {config ? (
                    config.webhookKeyConfigured ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-400">Configured</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        <span className="text-amber-700 dark:text-amber-400">Missing Secret</span>
                      </>
                    )
                  ) : (
                    <span className="text-slate-400">Loading…</span>
                  )}
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 px-3.5 py-2.5">
                <div className="font-mono text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Dodo Environment
                </div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-xs font-bold text-slate-950 dark:text-white">
                  <CreditCard className="w-3.5 h-3.5 text-indigo-600 dark:text-sky-400" />
                  {config ? (config.environment === 'live_mode' ? 'Live Mode' : 'Test Mode') : '—'}
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 px-3.5 py-2.5">
                <div className="font-mono text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Last Webhook Seen
                </div>
                <div className="mt-1 font-mono text-xs font-bold text-slate-950 dark:text-white tabular-nums">
                  {stats?.lastWebhookAt ? formatRelative(stats.lastWebhookAt, nowMs) : 'None yet'}
                </div>
                {stats?.lastWebhookAt && (
                  <div className="font-mono text-[9px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatTime(stats.lastWebhookAt)}
                  </div>
                )}
              </div>

              <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 px-3.5 py-2.5">
                <div className="font-mono text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Delivery Summary
                </div>
                <div className="mt-1 font-mono text-[11px] font-bold tabular-nums flex flex-wrap gap-x-2 gap-y-0.5">
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {stats?.processed ?? 0} ok
                  </span>
                  <span className="text-sky-700 dark:text-sky-400">
                    {stats?.duplicate ?? 0} retry
                  </span>
                  <span
                    className={
                      (stats?.invalidSignatureCount ?? 0) + (stats?.failed ?? 0) > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {scope === 'all' ? stats?.failed ?? 0 : stats?.invalidSignatureCount ?? 0} bad sig
                  </span>
                </div>
              </div>
            </div>

            {/* Webhook Endpoint Copy Strip */}
            <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2 flex-wrap">
                <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Endpoint
                </span>
                <code className="font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-200 break-all">
                  {fullWebhookUrl}
                </code>
              </div>
              <button
                type="button"
                onClick={handleCopyWebhookUrl}
                className="lg-pressable inline-flex items-center gap-1 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:border-emerald-500 px-2.5 py-1 font-mono text-[9px] font-bold uppercase text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    Copy URL
                  </>
                )}
              </button>
            </div>

            {error && (
              <div className="border border-rose-400 bg-rose-50 dark:border-rose-500/40 dark:bg-rose-950/35 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Filters */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 gap-0.5">
                {filterOptions.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setOutcomeFilter(opt.key)}
                    className={`px-2.5 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors tabular-nums ${
                      outcomeFilter === opt.key
                        ? 'bg-slate-950 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                    {typeof opt.count === 'number' ? ` (${opt.count})` : ''}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter type, sub_id, pay_id…"
                  className="w-full border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 py-1.5 font-mono text-[11px] focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {/* Events Feed */}
            {loading && events.length === 0 ? (
              <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-8 flex items-center justify-center gap-2 font-mono text-xs text-slate-600 dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" />
                Connecting to live Dodo webhook stream…
              </div>
            ) : filteredEvents.length === 0 ? (
              <div className="border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/35 px-4 py-7 text-center space-y-1.5">
                <div className="font-mono text-xs font-bold uppercase text-slate-800 dark:text-slate-200">
                  {events.length === 0
                    ? 'No webhook events recorded yet'
                    : 'No events match your current filter'}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
                  {events.length === 0
                    ? 'Send a test webhook from your Dodo Payments dashboard (pointing to the endpoint above) or complete a subscription checkout to watch events stream in live.'
                    : 'Try switching back to All or clearing the search field.'}
                </p>
              </div>
            ) : (
              <div className="border border-slate-300 dark:border-slate-700 divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto lg-scroll">
                {filteredEvents.map((ev) => {
                  const meta = OUTCOME_META[ev.outcome];
                  const OutcomeIcon = meta.icon;
                  const expanded = expandedId === ev.id;
                  const isNew = highlightedId === ev.id;
                  return (
                    <div
                      key={ev.id}
                      className={`border-l-4 transition-colors ${meta.rowBorder} ${
                        isNew
                          ? 'bg-emerald-50/90 dark:bg-emerald-950/35 lg-enter'
                          : 'bg-white dark:bg-[#0F172A]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedId((prev) => (prev === ev.id ? null : ev.id))}
                        aria-expanded={expanded}
                        className="w-full text-left px-3.5 py-3 flex items-start gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-900/60 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
                      >
                        {expanded ? (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 border px-1.5 py-[1px] font-mono text-[9px] font-bold uppercase leading-tight ${meta.badgeClass}`}
                            >
                              <OutcomeIcon className="w-2.5 h-2.5" />
                              {meta.label}
                            </span>
                            <span className="border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-[1px] font-mono text-[9px] font-bold uppercase leading-tight text-slate-700 dark:text-slate-300">
                              {ev.source === 'verify_return' ? 'Return Check' : 'Webhook'}
                            </span>
                            <code className="font-mono text-[11px] font-bold text-slate-950 dark:text-white break-all">
                              {ev.eventType}
                            </code>
                            {ev.subscriptionStatus && (
                              <span className="font-mono text-[9px] font-bold uppercase text-indigo-700 dark:text-sky-400">
                                → {ev.subscriptionStatus}
                              </span>
                            )}
                            <span className="ml-auto font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                              {formatTime(ev.receivedAt)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                            {ev.summary}
                          </p>
                        </div>
                      </button>

                      {expanded && (
                        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/55 px-4 py-3 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 font-mono text-[10px]">
                            <DetailCell label="HTTP Status" value={`HTTP ${ev.httpStatus}`} />
                            <DetailCell
                              label="Signature"
                              value={
                                ev.source === 'verify_return'
                                  ? 'Dodo API Verified'
                                  : ev.signatureVerified
                                  ? 'HMAC-SHA256 Verified'
                                  : 'Not Verified'
                              }
                            />
                            <DetailCell label="Received At" value={formatDateTime(ev.receivedAt)} />
                            <DetailCell label="Webhook ID" value={ev.webhookId} />
                            <DetailCell label="Subscription ID" value={ev.subscriptionId ?? '—'} />
                            <DetailCell label="Customer ID" value={ev.customerId ?? '—'} />
                            <DetailCell label="Payment ID" value={ev.paymentId ?? '—'} />
                            <DetailCell
                              label="Plan / Interval"
                              value={ev.interval ? ev.interval.toUpperCase() : '—'}
                            />
                            <DetailCell
                              label="Next Billing / End"
                              value={ev.currentPeriodEnd ? formatDateTime(ev.currentPeriodEnd) : '—'}
                            />
                            <DetailCell
                              label="Cancel at Period End"
                              value={
                                ev.cancelAtPeriodEnd === null
                                  ? '—'
                                  : ev.cancelAtPeriodEnd
                                  ? 'Yes'
                                  : 'No'
                              }
                            />
                            <DetailCell label="Amount" value={ev.amountDisplay ?? '—'} />
                            <DetailCell label="Customer" value={ev.customerEmailMasked ?? '—'} />
                          </div>
                          {ev.errorReason && (
                            <div className="border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/35 px-3 py-2 font-mono text-[10px] text-rose-800 dark:text-rose-200">
                              Reason: {ev.errorReason}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
              Showing up to {MAX_CLIENT_EVENTS} recent events (sensitive keys, raw signatures, and card details are never logged). On serverless hosting, log history resets across cold starts.
            </p>
          </>
        )}
      </div>
      <PixelAccentStrip height={6} />
    </section>
  );
}

function DetailCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2.5 py-1.5 min-w-0">
      <div className="text-[8px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </div>
      <div className="font-semibold text-slate-900 dark:text-slate-100 break-all tabular-nums mt-0.5">
        {value}
      </div>
    </div>
  );
}
