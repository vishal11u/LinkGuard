import { useState } from 'react';
import {
  Check,
  Clapperboard,
  Copy,
  Film,
  Loader2,
  Sparkles,
  Video,
} from 'lucide-react';
import {
  AiPromoScriptResult,
  PromoFocus,
  PromoPlatform,
  PromoTone,
} from '../types/ai';
import { requestAiPromoScript } from '../engine/aiClient';
import { useAuth } from '../context/AuthContext';
import { PixelAccentStrip } from './PixelAssets';

interface PromoScriptGeneratorProps {
  onBeforeGenerate?: () => boolean | Promise<boolean>;
}

const PLATFORMS: Array<{ id: PromoPlatform; label: string }> = [
  { id: 'both', label: 'TikTok + Shorts' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'youtube_shorts', label: 'YouTube Shorts' },
  { id: 'instagram_reels', label: 'Reels' },
];

const TONES: Array<{ id: PromoTone; label: string }> = [
  { id: 'punchy', label: 'Punchy Hook' },
  { id: 'warning', label: 'Scam Alert' },
  { id: 'story', label: 'Everyday Story' },
  { id: 'builder', label: 'Builder Voice' },
];

const FOCUSES: Array<{ id: PromoFocus; label: string; hint: string }> = [
  {
    id: 'three_layers',
    label: '3-Layer Defense',
    hint: 'URL/Domain · Live Page DOM · Runtime alerts',
  },
  {
    id: 'qr_plus_layers',
    label: 'QR Radar + 3 Layers',
    hint: 'Quishing QR scanner + full stack',
  },
  {
    id: 'custom_rules',
    label: 'Custom Rules + 3 Layers',
    hint: 'Empty start, own rules, or Import Defaults',
  },
];

function formatFullScript(result: AiPromoScriptResult): string {
  const hookLines = result.hooks
    .map((h, i) => `${i + 1}. [${h.platform}] ${h.title}: "${h.hookLine}"`)
    .join('\n');
  const beatLines = result.beats
    .map(
      (b) =>
        `[${b.timeRange} · ${b.layerLabel}]\n- Voiceover: ${b.voiceover}\n- On-screen text: ${b.onScreenText}\n- AI Video Prompt: ${b.videoPrompt}`
    )
    .join('\n\n');
  return [
    `${result.title} (${result.durationSec}s)`,
    '',
    'HOOKS:',
    hookLines,
    '',
    '15-SECOND STORYBOARD:',
    beatLines,
    '',
    `CTA: ${result.ctaLine}`,
    `CAPTION: ${result.caption}`,
    result.hashtags.join(' '),
  ].join('\n');
}

export function PromoScriptGenerator({ onBeforeGenerate }: PromoScriptGeneratorProps) {
  const { aiQuota } = useAuth();
  const [platform, setPlatform] = useState<PromoPlatform>('both');
  const [tone, setTone] = useState<PromoTone>('punchy');
  const [focus, setFocus] = useState<PromoFocus>('three_layers');
  const [audience, setAudience] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiPromoScriptResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
  };

  const handleGenerate = async () => {
    if (loading) return;
    if (onBeforeGenerate && !(await onBeforeGenerate())) return;
    setLoading(true);
    setError(null);
    try {
      const data = await requestAiPromoScript({
        platform,
        tone,
        focus,
        audience: audience.trim() || undefined,
      });
      setResult(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to generate promo script right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Controls + Free Video Workflow Guide */}
      <div className="lg:col-span-5 space-y-5">
        <div
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            e.currentTarget.style.setProperty('--mx', `${(((e.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`);
            e.currentTarget.style.setProperty('--my', `${(((e.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`);
          }}
          className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#6366F1] flex flex-col"
        >
          <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">
              <Clapperboard className="w-4 h-4" />
              15s Promo Script Studio
            </div>
            <span className="font-mono text-[10px] uppercase text-slate-500 tabular-nums">
              {aiQuota
                ? `${aiQuota.videoScriptsRemaining}/${aiQuota.videoScriptsLimit} scripts left`
                : '9:16 Vertical'}
            </span>
          </div>

          <div className="p-5 space-y-4">
            {/* Platform */}
            <div className="space-y-1.5">
              <span className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Platform
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {PLATFORMS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPlatform(p.id)}
                    className={`border px-2.5 py-2 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors ${
                      platform === p.id
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-indigo-500'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tone */}
            <div className="space-y-1.5">
              <span className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Tone &amp; Hook Style
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {TONES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTone(t.id)}
                    className={`border px-2.5 py-2 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors ${
                      tone === t.id
                        ? 'border-slate-950 dark:border-sky-400 bg-slate-950 dark:bg-sky-400 text-white dark:text-slate-950'
                        : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-950 dark:hover:border-sky-400'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Focus Angle */}
            <div className="space-y-1.5">
              <span className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Script Focus
              </span>
              <div className="space-y-1.5">
                {FOCUSES.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFocus(f.id)}
                    className={`w-full text-left border px-3 py-2 cursor-pointer transition-colors ${
                      focus === f.id
                        ? 'border-indigo-600 bg-indigo-50/80 dark:bg-indigo-950/40 dark:border-indigo-400'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-500'
                    }`}
                  >
                    <div className="font-mono text-[11px] font-bold uppercase text-slate-950 dark:text-white">
                      {f.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{f.hint}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Audience */}
            <div className="space-y-1.5">
              <label
                htmlFor="promo-audience"
                className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400"
              >
                Target Viewer (optional)
              </label>
              <input
                id="promo-audience"
                type="text"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleGenerate()}
                placeholder="e.g. online shoppers, students, parents"
                className="w-full border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900 px-3 py-2 text-xs text-slate-950 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-600"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={loading}
              className="lg-pressable lg-btn-shine w-full inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wide cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {loading ? 'Generating 15s Script...' : 'Generate 15s Script & Hooks'}
            </button>

            {error && (
              <div className="border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 font-medium">
                {error}
              </div>
            )}
          </div>
          <PixelAccentStrip height={8} />
        </div>

        {/* Free Video Tools Guide */}
        <div className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[4px_4px_0px_#0EA5E9] p-5 space-y-3">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-sky-700 dark:text-sky-300">
            <Video className="w-4 h-4" />
            Where to Generate Free Videos
          </div>
          <ul className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <li className="border-l-2 border-indigo-500 pl-3">
              <strong className="text-slate-950 dark:text-white">Google Vids (vids.new):</strong>{' '}
              Personal Google accounts include a free monthly allowance of Veo video clips plus AI voiceover, storyboard scenes, and music.
            </li>
            <li className="border-l-2 border-sky-500 pl-3">
              <strong className="text-slate-950 dark:text-white">Google Flow:</strong>{' '}
              Offers refreshing free daily credits for short Veo clips — paste any beat&rsquo;s <em>AI Video Prompt</em> below directly.
            </li>
            <li className="border-l-2 border-emerald-500 pl-3">
              <strong className="text-slate-950 dark:text-white">CapCut / Clipchamp (Free):</strong>{' '}
              Record 5–10s of the live LinkGuard popup &amp; QR radar, stitch it after your AI hook clip, paste the bold on-screen captions, and export 9:16.
            </li>
          </ul>
        </div>
      </div>

      {/* Right: Generated Hooks, Storyboard Beats & Caption */}
      <div className="lg:col-span-7 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#0F172A] dark:shadow-[5px_5px_0px_#0EA5E9] flex flex-col">
        {!result && !loading ? (
          <div className="p-10 text-center space-y-3">
            <Film className="w-10 h-10 text-indigo-500 mx-auto" />
            <h3 className="text-base font-bold">Ready to script your next 15-second video</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              Generate 3 scroll-stopping TikTok &amp; YouTube Shorts hooks plus a 4-beat storyboard explaining LinkGuard&rsquo;s Layer 1 (URL), Layer 2 (Page DOM), and Layer 3 (Runtime) protection — complete with copy-paste prompts for Google Vids and Flow.
            </p>
          </div>
        ) : loading ? (
          <div className="p-12 text-center space-y-3 lg-scan-sweep">
            <Loader2 className="w-8 h-8 text-indigo-600 animate-spin mx-auto" />
            <p className="font-mono text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">
              Writing 15s hooks &amp; Veo visual prompts...
            </p>
          </div>
        ) : (
          result && (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 lg-enter">
              {/* Header */}
              <div className="p-5 flex flex-wrap items-start justify-between gap-3 bg-indigo-50/60 dark:bg-indigo-950/30">
                <div className="space-y-1 min-w-0">
                  <span className="inline-block border border-indigo-400 bg-indigo-600 text-white px-2 py-0.5 font-mono text-[10px] font-bold uppercase">
                    {result.durationSec}s · 9:16 Ready
                  </span>
                  <h3 className="text-lg font-extrabold text-slate-950 dark:text-white leading-tight">
                    {result.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => copyText('full', formatFullScript(result))}
                  className="lg-pressable inline-flex items-center gap-1.5 border border-slate-950 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-[10px] font-bold uppercase text-slate-950 dark:text-white cursor-pointer shrink-0"
                >
                  {copiedKey === 'full' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'full' ? 'Copied All' : 'Copy Full Script'}
                </button>
              </div>

              {/* 3 Opening Hooks */}
              <div className="p-5 space-y-3">
                <div className="font-mono text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
                  3 Scroll-Stopping Hooks
                </div>
                <div className="space-y-2.5">
                  {result.hooks.map((hook, idx) => {
                    const key = `hook-${idx}`;
                    return (
                      <div
                        key={key}
                        className="border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-[10px] font-bold uppercase text-slate-500">
                              0{idx + 1} · {hook.title}
                            </span>
                            <span className="border border-slate-300 dark:border-slate-700 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-slate-600 dark:text-slate-300">
                              {hook.platform}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText(key, hook.hookLine)}
                            className="inline-flex items-center gap-1 font-mono text-[9px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline cursor-pointer shrink-0"
                          >
                            {copiedKey === key ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {copiedKey === key ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                        <p className="text-sm font-bold text-slate-950 dark:text-white leading-snug">
                          &ldquo;{hook.hookLine}&rdquo;
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {hook.whyItWorks}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 4-Beat 15-Second Storyboard */}
              <div className="p-5 space-y-3">
                <div className="font-mono text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                  15-Second Storyboard (3-Layer Protection)
                </div>
                <div className="space-y-3">
                  {result.beats.map((beat, idx) => {
                    const key = `prompt-${idx}`;
                    return (
                      <div
                        key={key}
                        className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/70 p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="bg-slate-950 dark:bg-sky-500 text-white dark:text-slate-950 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums">
                              {beat.timeRange}
                            </span>
                            <span className="font-mono text-[11px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
                              {beat.layerLabel}
                            </span>
                          </div>
                          <span className="border border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-950/35 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-900 dark:text-amber-200">
                            Text: {beat.onScreenText}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                          &ldquo;{beat.voiceover}&rdquo;
                        </p>
                        <div className="border-t border-slate-200 dark:border-slate-800 pt-2 flex items-start justify-between gap-3">
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed min-w-0">
                            <span className="font-mono font-bold uppercase text-sky-700 dark:text-sky-400 mr-1">
                              AI Prompt:
                            </span>
                            {beat.videoPrompt}
                          </p>
                          <button
                            type="button"
                            onClick={() => copyText(key, beat.videoPrompt)}
                            className="inline-flex items-center gap-1 font-mono text-[9px] font-bold uppercase text-sky-700 dark:text-sky-400 hover:underline cursor-pointer shrink-0 pt-0.5"
                          >
                            {copiedKey === key ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {copiedKey === key ? 'Copied' : 'Prompt'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Caption & Hashtags */}
              <div className="p-5 space-y-2 bg-slate-50/70 dark:bg-slate-900/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                    Caption &amp; Hashtags
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText('caption', `${result.caption}\n\n${result.hashtags.join(' ')}`)
                    }
                    className="inline-flex items-center gap-1 font-mono text-[9px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    {copiedKey === 'caption' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedKey === 'caption' ? 'Copied' : 'Copy Caption'}
                  </button>
                </div>
                <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                  {result.caption}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {result.hashtags.map((tag, i) => (
                    <span
                      key={i}
                      className="font-mono text-[10px] font-bold text-indigo-700 dark:text-sky-300"
                    >
                      {tag}
                    </span>
                  ))}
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
