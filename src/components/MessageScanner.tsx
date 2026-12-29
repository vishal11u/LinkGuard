import { useState } from 'react';
import { Loader2, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import { AiMessageScanResult } from '../types/ai';
import { requestAiMessageScan } from '../engine/aiClient';
import { PixelAccentStrip, PixelScore } from './PixelAssets';

const SAMPLE_MESSAGES = [
  {
    label: 'Fake Bank KYC SMS',
    text: 'URGENT: Your Chase bank account has been suspended due to missing KYC. Verify immediately within 2 hours at https://chase.secure-kyc-update.xyz or your funds will be frozen.',
  },
  {
    label: 'Fake Delivery Text',
    text: 'USPS Notice: Your package could not be delivered (incomplete address). Pay a $1.99 redelivery fee now: https://usps-redelivery-fee.top/confirm',
  },
  {
    label: 'ClickFix Verify Trap',
    text: 'Unusual traffic detected. To prove you are human, press Win + R, then Ctrl + V, and press Enter to run the verification script.',
  },
];

interface MessageScannerProps {
  onBeforeScan?: () => boolean | Promise<boolean>;
  onScanComplete?: (message: string, result: AiMessageScanResult) => void;
}

export function MessageScanner({ onBeforeScan, onScanComplete }: MessageScannerProps = {}) {
  const [message, setMessage] = useState(SAMPLE_MESSAGES[0].text);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiMessageScanResult | null>(null);

  const runScan = async (textOverride?: string) => {
    const target = (textOverride ?? message).trim();
    if (!target) return;
    if (onBeforeScan && !(await onBeforeScan())) return;
    setLoading(true);
    setError(null);
    try {
      const data = await requestAiMessageScan(target);
      setResult(data);
      onScanComplete?.(target, data);
    } catch (err: any) {
      setError(err?.message || 'Unable to analyze message right now.');
    } finally {
      setLoading(false);
    }
  };

  const verdictStyle =
    result?.verdict === 'likely_scam'
      ? {
          color: '#E11D48',
          badge: 'bg-rose-500 text-white border-rose-600',
          label: 'Likely Scam',
          bg: 'bg-rose-50/70 dark:bg-rose-950/30',
        }
      : result?.verdict === 'suspicious'
      ? {
          color: '#D97706',
          badge: 'bg-amber-400 text-slate-950 border-amber-500',
          label: 'Suspicious',
          bg: 'bg-amber-50/70 dark:bg-amber-950/30',
        }
      : {
          color: '#059669',
          badge: 'bg-emerald-500 text-slate-950 border-emerald-600',
          label: 'Likely Safe',
          bg: 'bg-emerald-50/70 dark:bg-emerald-950/30',
        };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Input Column */}
      <div
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          e.currentTarget.style.setProperty('--mx', `${(((e.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`);
          e.currentTarget.style.setProperty('--my', `${(((e.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`);
        }}
        className="lg-spotlight lg:col-span-7 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#6366F1] flex flex-col"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">
            <Sparkles className="w-4 h-4" />
            AI Scam &amp; Message Inspector
          </div>
          <span className="font-mono text-[10px] uppercase text-slate-500">
            SMS · Email · DM · ClickFix
          </span>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {SAMPLE_MESSAGES.map((sample) => {
              const isSelected = message === sample.text;
              return (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setMessage(sample.text);
                    setResult(null);
                    setError(null);
                  }}
                  className={`lg-pressable border px-2.5 py-1.5 font-mono text-[11px] font-semibold cursor-pointer ${
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-800 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200 shadow-[2px_2px_0px_#6366F1]'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:border-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                  }`}
                >
                  {sample.label}
                </button>
              );
            })}
          </div>

          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={6}
            placeholder="Paste a suspicious SMS, WhatsApp text, email, or pop-up message..."
            className="w-full border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900 p-3.5 text-sm text-slate-950 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-600 leading-relaxed resize-y"
          />

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {message.length} chars · Stateless server scan
            </span>
            <button
              type="button"
              onClick={() => runScan()}
              disabled={loading || message.trim().length < 6}
              className="lg-pressable lg-btn-shine inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white px-5 py-2.5 font-mono text-xs font-bold uppercase tracking-wide cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {loading ? 'Analyzing...' : 'Scan with AI'}
            </button>
          </div>

          {error && (
            <div className="border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 font-medium">
              {error}
            </div>
          )}
        </div>

        <PixelAccentStrip height={8} />
      </div>

      {/* Verdict Column */}
      <div className="lg:col-span-5 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#0F172A] dark:shadow-[5px_5px_0px_#0EA5E9] flex flex-col">
        {!result && !loading ? (
          <div className="p-8 text-center space-y-3">
            <ShieldCheck className="w-10 h-10 text-indigo-500 mx-auto" />
            <h3 className="text-base font-bold">Paste any message to check it</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              LinkGuard AI inspects urgency lures, spoofed brands, suspicious links, and ClickFix terminal tricks, then quotes the exact red flags.
            </p>
          </div>
        ) : loading ? (
          <div className="p-10 text-center space-y-3 lg-scan-sweep">
            <Loader2 className="w-8 h-8 text-indigo-600 animate-spin mx-auto" />
            <p className="font-mono text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">
              Analyzing social-engineering tactics...
            </p>
          </div>
        ) : (
          result && (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 lg-enter">
              <div className={`p-5 flex items-start justify-between gap-4 ${verdictStyle.bg}`}>
                <div className="space-y-1.5 min-w-0">
                  <span className={`inline-block border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${verdictStyle.badge}`}>
                    {verdictStyle.label}
                  </span>
                  <h3 className="text-lg font-extrabold leading-tight">{result.headline}</h3>
                </div>
                <div className="flex flex-col items-end shrink-0">
                  <PixelScore value={result.riskScore} pixelSize={6} color={verdictStyle.color} />
                  <span className="font-mono text-[9px] font-bold uppercase text-slate-500 mt-1">
                    Scam Score
                  </span>
                  <div className="mt-1 h-1.5 w-[68px] bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-[width] duration-500 ease-out ${
                        result.verdict === 'likely_scam'
                          ? 'bg-rose-500'
                          : result.verdict === 'suspicious'
                          ? 'bg-amber-400'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.max(4, Math.min(100, result.riskScore))}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-3">
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {result.summary}
                </p>

                {result.tacticsDetected.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-mono text-[10px] font-bold uppercase text-slate-500">
                      Tactics detected
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {result.tacticsDetected.map((t, i) => (
                        <span
                          key={i}
                          className="border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {result.redFlags.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-mono text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400">
                      Quoted red flags
                    </div>
                    <ul className="space-y-1.5">
                      {result.redFlags.map((flag, i) => (
                        <li
                          key={i}
                          className="flex items-start gap-2 text-xs text-slate-800 dark:text-slate-200 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 px-2.5 py-1.5 font-mono"
                        >
                          <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                          <span className="break-words">&ldquo;{flag}&rdquo;</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                  <div className="font-mono text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400 mb-1">
                    Recommended next step
                  </div>
                  <p className="text-xs font-semibold text-slate-950 dark:text-white leading-relaxed">
                    {result.safeNextStep}
                  </p>
                </div>
              </div>
            </div>
          )
        )}
        <PixelAccentStrip height={8} animated={loading} />
      </div>
    </div>
  );
}
