import { useMemo, useState } from 'react';
import {
  Cloud,
  Download,
  Filter,
  History,
  Loader2,
  ScrollText,
  Search,
  Trash2,
} from 'lucide-react';
import {
  ActiveFilters,
  ScanHistoryRecord,
  UserLogRecord,
} from '../firebase/userStore';
import { useAuth } from '../context/AuthContext';
import { PixelAccentStrip } from './PixelAssets';
import { handleSpotlightMove } from '../utils/spotlight';

interface HistoryLogsViewProps {
  scans: ScanHistoryRecord[];
  logs: UserLogRecord[];
  filters: ActiveFilters;
  loading: boolean;
  onFiltersChange: (next: Partial<ActiveFilters>) => void;
  onDeleteScan: (scanId: string) => Promise<void> | void;
  onDeleteLog: (logId: string) => Promise<void> | void;
  onClearScans: () => Promise<void> | void;
  onClearLogs: () => Promise<void> | void;
  onReinspectUrl: (url: string) => void;
}

function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function levelBadge(level: ScanHistoryRecord['level']) {
  if (level === 'high') {
    return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/40';
  }
  if (level === 'caution') {
    return 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40';
  }
  return 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-500/40';
}

function severityBadge(sev: UserLogRecord['severity']) {
  if (sev === 'high') {
    return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/40';
  }
  if (sev === 'warn') {
    return 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40';
  }
  return 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-500/40';
}

export function HistoryLogsView({
  scans,
  logs,
  filters,
  loading,
  onFiltersChange,
  onDeleteScan,
  onDeleteLog,
  onClearScans,
  onClearLogs,
  onReinspectUrl,
}: HistoryLogsViewProps) {
  const { user, signingIn, openLoginModal, remainingFreeUses, freeLimit } = useAuth();
  const [subTab, setSubTab] = useState<'history' | 'logs'>('history');
  const [searchQuery, setSearchQuery] = useState('');
  const [deletingScanId, setDeletingScanId] = useState<string | null>(null);
  const [deletingLogId, setDeletingLogId] = useState<string | null>(null);
  const [clearingScans, setClearingScans] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);

  const handleDeleteScanClick = async (id: string) => {
    if (deletingScanId) return;
    setDeletingScanId(id);
    try {
      await onDeleteScan(id);
    } finally {
      setDeletingScanId((prev) => (prev === id ? null : prev));
    }
  };

  const handleDeleteLogClick = async (id: string) => {
    if (deletingLogId) return;
    setDeletingLogId(id);
    try {
      await onDeleteLog(id);
    } finally {
      setDeletingLogId((prev) => (prev === id ? null : prev));
    }
  };

  const handleClearClick = async () => {
    if (subTab === 'history') {
      if (clearingScans || scans.length === 0) return;
      setClearingScans(true);
      try {
        await onClearScans();
      } finally {
        setClearingScans(false);
      }
      return;
    }
    if (clearingLogs || logs.length === 0) return;
    setClearingLogs(true);
    try {
      await onClearLogs();
    } finally {
      setClearingLogs(false);
    }
  };

  const isClearingActive = subTab === 'history' ? clearingScans : clearingLogs;
  const activeCount = subTab === 'history' ? scans.length : logs.length;

  const filteredScans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scans.filter((s) => {
      if (filters.historyLevel !== 'all' && s.level !== filters.historyLevel) return false;
      if (filters.historySource !== 'all' && s.source !== filters.historySource) return false;
      if (q) {
        const hay = `${s.url} ${s.rootDomain} ${s.summary} ${s.signalTitles.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scans, filters.historyLevel, filters.historySource, searchQuery]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((l) => {
      if (filters.logSeverity !== 'all' && l.severity !== filters.logSeverity) return false;
      if (q) {
        const hay = `${l.title} ${l.detail} ${l.domain} ${l.evidence} ${l.type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, filters.logSeverity, searchQuery]);

  const scanStats = useMemo(() => {
    let high = 0;
    let caution = 0;
    let safe = 0;
    for (const s of scans) {
      if (s.level === 'high') high += 1;
      else if (s.level === 'caution') caution += 1;
      else safe += 1;
    }
    return { total: scans.length, high, caution, safe };
  }, [scans]);

  const exportCsv = () => {
    const escape = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    if (subTab === 'history') {
      const header = ['Timestamp', 'Source', 'RootDomain', 'Score', 'Level', 'Category', 'URL', 'Summary'].join(',');
      const rows = filteredScans.map((s) =>
        [
          escape(new Date(s.createdAtMs).toISOString()),
          escape(s.source),
          escape(s.rootDomain),
          s.score,
          escape(s.level),
          escape(s.topCategory),
          escape(s.url),
          escape(s.summary),
        ].join(',')
      );
      const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = 'linkguard-scan-history.csv';
      a.click();
      URL.revokeObjectURL(href);
    } else {
      const header = ['Timestamp', 'Type', 'Severity', 'Domain', 'Title', 'Detail', 'Evidence'].join(',');
      const rows = filteredLogs.map((l) =>
        [
          escape(new Date(l.createdAtMs).toISOString()),
          escape(l.type),
          escape(l.severity),
          escape(l.domain),
          escape(l.title),
          escape(l.detail),
          escape(l.evidence),
        ].join(',')
      );
      const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = 'linkguard-security-logs.csv';
      a.click();
      URL.revokeObjectURL(href);
    }
  };

  if (!user) {
    return (
      <div
        onPointerMove={handleSpotlightMove}
        className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#6366F1] overflow-hidden"
      >
        <div className="p-8 sm:p-10 text-center space-y-4 max-w-xl mx-auto">
          <div className="lg-pop w-11 h-11 mx-auto border border-indigo-300 dark:border-indigo-500/50 bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center">
            <Cloud className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400 tabular-nums">
              {remainingFreeUses}/{freeLimit} free guest checks left
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              Cloud History, Logs &amp; Saved Filters
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Sign in with Google to save every URL scan, AI scam check, runtime event log, Allow/Block list, and custom filter permanently to your private account.
            </p>
          </div>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => openLoginModal('Sign in to unlock unlimited scans and access your saved history, logs, and filters.')}
            className="lg-pressable lg-btn-shine inline-flex items-center gap-2 bg-slate-950 dark:bg-sky-500 hover:bg-indigo-600 dark:hover:bg-sky-400 disabled:opacity-65 disabled:cursor-not-allowed text-white dark:text-slate-950 font-mono text-xs font-bold uppercase px-5 py-3 cursor-pointer"
          >
            {signingIn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {signingIn ? 'Signing in...' : 'Sign in with Google'}
          </button>
        </div>
        <PixelAccentStrip height={8} animated />
      </div>
    );
  }

  return (
    <div
      onPointerMove={handleSpotlightMove}
      className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#0EA5E9] overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`lg-pressable inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer ${
              subTab === 'history'
                ? 'border-slate-950 bg-slate-950 text-white dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Scan History ({scans.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('logs')}
            className={`lg-pressable inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer ${
              subTab === 'logs'
                ? 'border-slate-950 bg-slate-950 text-white dark:border-sky-400 dark:bg-sky-500 dark:text-slate-950'
                : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            Activity Logs ({logs.length})
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={exportCsv}
            className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-700 dark:text-slate-200 hover:border-sky-500 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={isClearingActive || activeCount === 0}
            onClick={() => void handleClearClick()}
            className="lg-pressable inline-flex items-center gap-1.5 border border-rose-300 dark:border-rose-500/40 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-rose-700 dark:text-rose-300 hover:bg-rose-500 hover:text-white disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            {isClearingActive ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
            {isClearingActive
              ? 'Clearing...'
              : `Clear ${subTab === 'history' ? 'History' : 'Logs'}`}
          </button>
        </div>
      </div>

      {/* Compact Summary KPI Row */}
      {scans.length > 0 && (
        <div className="border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-slate-200 dark:divide-slate-800">
          {[
            { label: 'Total Scans', value: scanStats.total, tone: 'text-slate-950 dark:text-white' },
            { label: 'High Risk', value: scanStats.high, tone: 'text-rose-600 dark:text-rose-400' },
            { label: 'Caution', value: scanStats.caution, tone: 'text-amber-600 dark:text-amber-400' },
            { label: 'Safe', value: scanStats.safe, tone: 'text-emerald-600 dark:text-emerald-400' },
          ].map((stat, idx) => (
            <div
              key={stat.label}
              className={`lg-enter lg-stagger-${idx + 1} px-5 py-3 bg-white dark:bg-[#0F172A] flex items-baseline justify-between gap-2`}
            >
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {stat.label}
              </span>
              <span className={`font-mono text-xl font-extrabold tabular-nums ${stat.tone}`}>
                {stat.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Search + Synced Filter Bar */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-5 py-3 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              subTab === 'history'
                ? 'Search domains, URLs, or verdicts...'
                : 'Search events, domains, or evidence...'
            }
            className="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-sky-500"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
            <Filter className="w-3 h-3" />
            Saved filters:
          </span>

          {subTab === 'history' ? (
            <>
              <select
                value={filters.historyLevel}
                onChange={(e) =>
                  onFiltersChange({
                    historyLevel: e.target.value as ActiveFilters['historyLevel'],
                  })
                }
                aria-label="Filter by risk level"
                className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] font-semibold focus:outline-none focus:border-sky-500"
              >
                <option value="all">All Risk Levels</option>
                <option value="safe">Safe (0–29)</option>
                <option value="caution">Caution (30–69)</option>
                <option value="high">High Risk (70+)</option>
              </select>

              <select
                value={filters.historySource}
                onChange={(e) =>
                  onFiltersChange({
                    historySource: e.target.value as ActiveFilters['historySource'],
                  })
                }
                aria-label="Filter by scan source"
                className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] font-semibold focus:outline-none focus:border-sky-500"
              >
                <option value="all">All Sources</option>
                <option value="url">URL Scan</option>
                <option value="ai_brief">AI Brief</option>
                <option value="message">AI Message</option>
                <option value="deep_scan">Deep Scan</option>
              </select>
            </>
          ) : (
            <select
              value={filters.logSeverity}
              onChange={(e) =>
                onFiltersChange({
                  logSeverity: e.target.value as ActiveFilters['logSeverity'],
                })
              }
              aria-label="Filter logs by severity"
              className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] font-semibold focus:outline-none focus:border-sky-500"
            >
              <option value="all">All Severities</option>
              <option value="info">Info</option>
              <option value="warn">Warning</option>
              <option value="high">High Risk</option>
            </select>
          )}
        </div>
      </div>

      {/* Body */}
      <div key={loading ? 'loading' : subTab} className="lg-enter min-h-[260px] max-h-[520px] overflow-y-auto lg-scroll">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
            <span className="font-mono text-xs uppercase font-bold">Syncing cloud records...</span>
          </div>
        ) : subTab === 'history' ? (
          filteredScans.length === 0 ? (
            <div className="py-14 px-6 text-center space-y-1.5">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                No matching scan records yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Scan a URL, inspect a message with AI, or run a Deep Scan to save records here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredScans.map((scan, idx) => (
                <div
                  key={scan.id}
                  className={`${idx < 6 ? `lg-enter lg-stagger-${idx + 1}` : ''} px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-sky-50/60 dark:hover:bg-slate-800/50 transition-all duration-150`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`border px-1.5 py-[1px] font-mono text-[10px] font-bold uppercase ${levelBadge(
                          scan.level
                        )}`}
                      >
                        {scan.score} · {scan.level}
                      </span>
                      <span className="font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400">
                        {scan.source.replace('_', ' ')}
                      </span>
                      <span className="font-mono text-xs font-bold text-slate-950 dark:text-white break-all">
                        {scan.rootDomain}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatDateTime(scan.createdAtMs)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug break-words">
                      {scan.summary || scan.url}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {scan.source !== 'message' && scan.url.startsWith('http') && (
                      <button
                        type="button"
                        onClick={() => onReinspectUrl(scan.url)}
                        className="lg-pressable border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-mono text-[10px] font-bold uppercase hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300 cursor-pointer"
                      >
                        Re-scan
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={deletingScanId === scan.id || clearingScans}
                      onClick={() => void handleDeleteScanClick(scan.id)}
                      aria-label="Delete scan record"
                      className="lg-pressable p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {deletingScanId === scan.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : filteredLogs.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-1.5">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              No matching activity logs yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Downloads, clickjack blocks, trust/block changes, and AI checks are logged here automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {filteredLogs.map((log, idx) => (
              <div
                key={log.id}
                className={`${idx < 6 ? `lg-enter lg-stagger-${idx + 1}` : ''} px-5 py-3 flex items-start justify-between gap-3 hover:bg-sky-50/60 dark:hover:bg-slate-800/50 transition-all duration-150`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`border px-1.5 py-[1px] font-mono text-[10px] font-bold uppercase ${severityBadge(
                        log.severity
                      )}`}
                    >
                      {log.severity}
                    </span>
                    <span className="text-xs font-bold text-slate-950 dark:text-white">
                      {log.title}
                    </span>
                    {log.domain && (
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {log.domain}
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {formatDateTime(log.createdAtMs)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                    {log.detail}
                  </p>
                  {log.evidence && (
                    <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-xl">
                      Evidence: {log.evidence}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={deletingLogId === log.id || clearingLogs}
                  onClick={() => void handleDeleteLogClick(log.id)}
                  aria-label="Delete log entry"
                  className="lg-pressable p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
                >
                  {deletingLogId === log.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <PixelAccentStrip height={8} animated={loading} />
    </div>
  );
}
