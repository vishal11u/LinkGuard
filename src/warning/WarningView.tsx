import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { PixelAccentStrip, PixelScore, PixelShieldAlert } from '../components/PixelAssets';
import { RiskAssessment } from '../types/linkguard';
import { AiSiteBrief } from '../types/ai';
import { sanitizeExternalUrl } from '../engine/riskEngine';
import { requestAiSiteBrief } from '../engine/aiClient';
import { handleSpotlightMove } from '../utils/spotlight';

interface WarningViewProps {
  assessment: RiskAssessment;
  onGoBack: () => void;
  onTrustAnyway: () => void;
  compact?: boolean;
}

export function WarningView({
  assessment,
  onGoBack,
  onTrustAnyway,
  compact = false,
}: WarningViewProps) {
  const [aiBrief, setAiBrief] = useState<AiSiteBrief | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const handleExplain = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await requestAiSiteBrief(assessment);
      setAiBrief(res);
    } catch (err: any) {
      setAiError(err?.message || 'Could not load AI explanation.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div
      className={`${
        compact ? 'p-6 sm:p-8 border border-slate-950 dark:border-slate-700' : 'min-h-screen flex items-center justify-center p-6 sm:p-10'
      } lg-grid-bg text-slate-950 dark:text-slate-50`}
    >
      <div
        onPointerMove={handleSpotlightMove}
        className="lg-spotlight w-full max-w-xl mx-auto border border-slate-950 dark:border-slate-600 bg-white dark:bg-[#0F172A] shadow-[8px_8px_0px_#F43F5E] flex flex-col overflow-hidden"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-950 dark:border-slate-700 bg-rose-500 px-5 py-3 text-white">
          <div className="flex items-center gap-2.5">
            <span className="bg-slate-950 px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[#BEF264]">
              LinkGuard
            </span>
            <span className="font-mono text-[11px] font-bold uppercase">
              Blocked · High Risk
            </span>
          </div>
          <span className="font-mono text-[11px] font-bold uppercase tabular-nums">
            {assessment.score}/100
          </span>
        </div>

        {/* Hero Row */}
        <div className="flex items-start justify-between gap-4 p-6 bg-gradient-to-br from-rose-50 via-white to-amber-50/40 dark:from-rose-950/50 dark:via-[#0F172A] dark:to-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-start gap-4 min-w-0">
            <PixelShieldAlert size={52} className="lg-pop shrink-0 mt-0.5" />
            <div className="space-y-1.5 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
                We paused this page for you
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-snug">
                Phishing or browser-trap signals fired before this page finished loading.
              </p>
            </div>
          </div>

          <div className="shrink-0 hidden sm:flex flex-col items-end">
            <PixelScore value={assessment.score} pixelSize={8} color="#E11D48" />
            <span className="mt-1 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
              Risk Score
            </span>
          </div>
        </div>

        {/* Real Root Domain Box */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="border border-slate-950 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-4 space-y-1.5">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Real Root Domain
            </div>
            <div className="font-mono text-lg sm:text-xl font-extrabold break-all leading-tight">
              {assessment.rootDomain}
            </div>
            {assessment.domainInfo.isPunycode && (
              <div className="text-xs font-semibold text-rose-600 dark:text-rose-300 pt-0.5">
                Encoded <span className="font-mono underline">{assessment.domainInfo.hostname}</span> decodes to{' '}
                <span className="font-mono bg-rose-100 dark:bg-rose-500/20 px-1">
                  {assessment.domainInfo.decodedHostname}
                </span>
              </div>
            )}
          </div>

          {/* Optional One-Click AI Explanation */}
          <div className="border border-indigo-200 dark:border-indigo-500/40 bg-indigo-50/70 dark:bg-indigo-950/30 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
                <Sparkles className="w-3.5 h-3.5" />
                AI Plain-English Verdict
              </span>
              <button
                type="button"
                onClick={handleExplain}
                disabled={aiLoading}
                className="lg-pressable lg-btn-shine inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer disabled:opacity-50"
              >
                {aiLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                {aiBrief ? 'Refresh' : 'Ask AI Why'}
              </button>
            </div>
            {aiError && <p className="text-xs text-rose-600 dark:text-rose-300">{aiError}</p>}
            {aiBrief && (
              <div className="space-y-1 text-xs leading-relaxed text-slate-800 dark:text-slate-200 lg-enter">
                <div className="font-bold">{aiBrief.headline}</div>
                <p>{aiBrief.plainExplanation}</p>
                <div className="text-indigo-700 dark:text-indigo-300 font-semibold">
                  Recommended: {aiBrief.recommendedAction}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Flagged Signals Table */}
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800">
          {assessment.signals.slice(0, 5).map((sig, idx) => (
            <div
              key={sig.id}
              className={`lg-enter lg-stagger-${Math.min(idx + 1, 6)} grid grid-cols-[44px_1fr_auto] gap-3 px-6 py-3 items-start hover:bg-rose-50/40 dark:hover:bg-slate-800/35 transition-colors`}
            >
              <span className="font-mono text-[11px] font-bold text-slate-500 pt-0.5 tabular-nums">
                L{sig.layer}
              </span>
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-bold leading-snug">{sig.title}</div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                  {sig.detail}
                </p>
              </div>
              <span
                className={`border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                  sig.severity === 'high'
                    ? 'border-rose-300 bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'
                    : 'border-amber-300 bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200'
                }`}
              >
                +{sig.scoreImpact}
              </span>
            </div>
          ))}
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2">
          <button
            type="button"
            onClick={onGoBack}
            className="lg-btn-shine bg-slate-950 dark:bg-sky-500 py-3.5 px-5 font-mono text-xs font-bold uppercase tracking-wider text-white dark:text-slate-950 hover:bg-sky-600 active:scale-[0.985] transition-all cursor-pointer"
          >
            Go Back Safely
          </button>
          <button
            type="button"
            onClick={onTrustAnyway}
            className="border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] py-3.5 px-5 font-mono text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 hover:bg-emerald-500 hover:text-slate-950 active:scale-[0.985] transition-all cursor-pointer"
          >
            Trust This Site
          </button>
        </div>

        <PixelAccentStrip height={8} animated />
      </div>
    </div>
  );
}

export function StandaloneWarningPage() {
  const params = new URLSearchParams(window.location.search);
  const rawUrl = params.get('url') || '';
  const domainParam = params.get('domain') || 'unknown-site.invalid';
  const safeTarget = sanitizeExternalUrl(rawUrl) || `https://${domainParam}`;

  const assessment = {
    ...({} as RiskAssessment),
    url: safeTarget,
    rootDomain: domainParam,
    score: Math.min(100, Math.max(70, Number(params.get('score') || 92))),
    level: 'high' as const,
    label: 'High Risk Detected',
    domainInfo: {
      rawUrl: safeTarget,
      protocol: 'https:',
      hostname: domainParam,
      decodedHostname: domainParam,
      subdomain: '',
      rootDomain: domainParam,
      tld: domainParam.split('.').pop() || '',
      hasUserinfoAt: safeTarget.includes('@'),
      isPunycode: domainParam.includes('xn--'),
      isIpAddress: false,
      homographChars: [],
    },
    signals: (params.get('reason') || 'Domain matched high-risk security rules')
      .split('|')
      .filter(Boolean)
      .map((reason, idx) => ({
        id: `warn-${idx}`,
        layer: 1 as const,
        category: 'url' as const,
        title: reason === 'blocklist' ? 'Blocked by your personal Block List' : reason,
        detail:
          reason === 'blocklist'
            ? `You added ${domainParam} to your LinkGuard Block List.`
            : 'Detected by LinkGuard real-time protection before page load completed.',
        scoreImpact: 40,
        severity: 'high' as const,
        timestamp: Date.now(),
      })),
    checks: [],
    evaluatedAt: Date.now(),
  };

  const handleGoBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.close();
    }
  };

  const handleTrust = async () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      await chrome.runtime.sendMessage({
        type: 'LG_TRUST_DOMAIN',
        domain: domainParam,
        url: safeTarget,
      });
    }
    const valid = sanitizeExternalUrl(safeTarget);
    if (valid) {
      window.location.href = valid;
    }
  };

  return (
    <WarningView assessment={assessment} onGoBack={handleGoBack} onTrustAnyway={handleTrust} />
  );
}
