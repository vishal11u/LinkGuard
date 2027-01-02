import { useEffect, useState } from 'react';
import { Clapperboard, Loader2, Plus, QrCode, ShieldAlert, ShieldCheck, Sparkles, X } from 'lucide-react';
import { AiMessageScanResult } from '../types/ai';
import { LinkGuardSettings, RiskAssessment } from '../types/linkguard';
import { MessageTemplate } from '../data/defaults';
import {
  getCustomMessageTemplates,
  importDefaultMessageTemplates,
  saveCustomMessageTemplates,
} from '../engine/customLibrary';
import { requestAiMessageScan } from '../engine/aiClient';
import { useAuth } from '../context/AuthContext';
import { PixelAccentStrip, PixelScore } from './PixelAssets';
import { QrCodeScanner } from './QrCodeScanner';
import { PromoScriptGenerator } from './PromoScriptGenerator';

interface MessageScannerProps {
  settings?: LinkGuardSettings;
  onBeforeScan?: () => boolean | Promise<boolean>;
  onBeforePromoScript?: () => boolean | Promise<boolean>;
  onScanComplete?: (message: string, result: AiMessageScanResult) => void;
  onInspectUrl?: (url: string) => void;
  onQrScanComplete?: (payload: string, assessment: RiskAssessment) => void;
  templatesVersion?: number;
}

export function MessageScanner({
  settings,
  onBeforeScan,
  onBeforePromoScript,
  onScanComplete,
  onInspectUrl,
  onQrScanComplete,
  templatesVersion = 0,
}: MessageScannerProps = {}) {
  const { aiQuota } = useAuth();
  const [scanMode, setScanMode] = useState<'message' | 'qr' | 'promo'>('message');
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [message, setMessage] = useState('');
  const [templateLabel, setTemplateLabel] = useState('');
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [deletingTemplateId, setDeletingTemplateId] = useState<string | null>(null);
  const [importingDefaults, setImportingDefaults] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiMessageScanResult | null>(null);

  useEffect(() => {
    getCustomMessageTemplates().then(setTemplates);
  }, [templatesVersion]);

  const handleSaveTemplate = async () => {
    if (savingTemplate) return;
    const cleanText = message.trim();
    const cleanLabel = templateLabel.trim() || `Template ${templates.length + 1}`;
    if (cleanText.length < 6) return;
    setSavingTemplate(true);
    try {
      const next = await saveCustomMessageTemplates([
        { id: `tpl-${Date.now()}`, label: cleanLabel.slice(0, 40), text: cleanText },
        ...templates,
      ]);
      setTemplates(next);
      setTemplateLabel('');
      setShowSaveTemplate(false);
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    if (deletingTemplateId) return;
    setDeletingTemplateId(id);
    try {
      const next = await saveCustomMessageTemplates(templates.filter((t) => t.id !== id));
      setTemplates(next);
    } finally {
      setDeletingTemplateId((prev) => (prev === id ? null : prev));
    }
  };

  const handleImportDefaults = async () => {
    if (importingDefaults) return;
    setImportingDefaults(true);
    try {
      const next = await importDefaultMessageTemplates();
      setTemplates(next);
    } finally {
      setImportingDefaults(false);
    }
  };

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
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[3px_3px_0px_#0F172A] dark:shadow-[3px_3px_0px_#6366F1]">
          <button
            type="button"
            onClick={() => setScanMode('message')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 font-mono text-xs font-bold uppercase cursor-pointer transition-colors ${
              scanMode === 'message'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Message Inspector
          </button>
          <button
            type="button"
            onClick={() => setScanMode('qr')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 border-l border-slate-950 dark:border-slate-700 font-mono text-xs font-bold uppercase cursor-pointer transition-colors ${
              scanMode === 'qr'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            QR Code Scanner
          </button>
          <button
            type="button"
            onClick={() => setScanMode('promo')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 border-l border-slate-950 dark:border-slate-700 font-mono text-xs font-bold uppercase cursor-pointer transition-colors ${
              scanMode === 'promo'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Clapperboard className="w-3.5 h-3.5" />
            Promo Scripts
          </button>
        </div>
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {scanMode === 'qr'
            ? 'Upload, paste, or scan a QR code to inspect hidden links'
            : scanMode === 'promo'
            ? 'AI 15s TikTok & Shorts hooks + free Google video guide'
            : 'Paste suspicious SMS, WhatsApp text, email, or ClickFix prompts'}
        </span>
      </div>

      {scanMode === 'promo' ? (
        <PromoScriptGenerator onBeforeGenerate={onBeforePromoScript} />
      ) : scanMode === 'qr' ? (
        <QrCodeScanner
          settings={settings}
          onInspectUrl={onInspectUrl}
          onQrScanComplete={onQrScanComplete}
          onSendToAi={(payload) => {
            setMessage(payload);
            setResult(null);
            setError(null);
            setScanMode('message');
          }}
        />
      ) : (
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
          <span className="font-mono text-[10px] uppercase text-slate-500 tabular-nums">
            {aiQuota
              ? `${aiQuota.dailyRemaining}/${aiQuota.dailyLimit} today · ${aiQuota.monthlyRemaining}/${aiQuota.monthlyLimit} mo`
              : 'SMS · Email · DM · ClickFix'}
          </span>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Saved Templates ({templates.length})
              </span>
              <div className="flex items-center gap-1.5">
                {message.trim().length >= 6 && (
                  <button
                    type="button"
                    onClick={() => setShowSaveTemplate((v) => !v)}
                    className="lg-pressable inline-flex items-center gap-1 border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 px-2 py-1 font-mono text-[9px] font-bold uppercase text-emerald-800 dark:text-emerald-300 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Save Template
                  </button>
                )}
                <button
                  type="button"
                  disabled={importingDefaults}
                  onClick={() => void handleImportDefaults()}
                  className="lg-pressable inline-flex items-center gap-1 border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-1 font-mono text-[9px] font-bold uppercase text-indigo-700 dark:text-sky-300 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  {importingDefaults ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  {importingDefaults ? 'Importing...' : 'Import Defaults'}
                </button>
              </div>
            </div>

            {showSaveTemplate && (
              <div className="flex gap-2">
                <input
                  type="text"
                  disabled={savingTemplate}
                  value={templateLabel}
                  onChange={(e) => setTemplateLabel(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void handleSaveTemplate()}
                  placeholder="Template name (e.g. Fake Courier SMS)"
                  className="flex-1 min-w-0 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-mono text-xs disabled:opacity-60 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  disabled={savingTemplate}
                  onClick={() => void handleSaveTemplate()}
                  className="lg-pressable inline-flex items-center gap-1 bg-emerald-500 text-slate-950 px-3 py-1 font-mono text-[10px] font-bold uppercase disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingTemplate && <Loader2 className="w-3 h-3 animate-spin" />}
                  {savingTemplate ? 'Saving...' : 'Save'}
                </button>
              </div>
            )}

            {templates.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Paste your own message below, save it as a reusable template, or click <strong>Import Defaults</strong> for starter samples.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {templates.map((sample) => {
                  const isSelected = message === sample.text;
                  return (
                    <span
                      key={sample.id}
                      className={`inline-flex items-center border ${
                        isSelected
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-800 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200 shadow-[2px_2px_0px_#6366F1]'
                          : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMessage(sample.text);
                          setResult(null);
                          setError(null);
                        }}
                        className="px-2.5 py-1.5 font-mono text-[11px] font-semibold cursor-pointer"
                      >
                        {sample.label}
                      </button>
                      <button
                        type="button"
                        disabled={deletingTemplateId === sample.id}
                        onClick={() => void handleDeleteTemplate(sample.id)}
                        aria-label={`Delete ${sample.label}`}
                        className="pr-2 pl-1 text-slate-400 hover:text-rose-600 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {deletingTemplateId === sample.id ? (
                          <Loader2 className="w-3 h-3 animate-spin text-rose-500" />
                        ) : (
                          <X className="w-3 h-3" />
                        )}
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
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
      )}
    </div>
  );
}
