import { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Cloud,
  Copy,
  Globe,
  History,
  Keyboard,
  Layers,
  Loader2,
  Lock,
  Puzzle,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { PixelAccentStrip } from './PixelAssets';
import { LINKGUARD_SHORTCUTS, formatShortcutKeys } from '../engine/shortcuts';
import { handleSpotlightMove } from '../utils/spotlight';

interface HowToUseViewProps {
  onNavigate: (tab: 'popup' | 'scam' | 'rules' | 'history' | 'warning' | 'setup') => void;
  onOpenSignIn: () => void;
  isSignedIn: boolean;
  signingIn?: boolean;
  remainingFreeUses: number;
  freeLimit: number;
}

const FAQS = [
  {
    q: 'What counts toward the 5 free guest checks?',
    a: 'Active checks count: clicking Scan URL, running Deep Scan, clicking AI Explain, asking the AI Advisor, or scanning text in Scam Check. Browsing preset scenarios, viewing the warning page, or toggling themes does not use your free quota.',
  },
  {
    q: 'What gets saved when I sign in with Google?',
    a: 'Your account securely stores your scan history, runtime activity logs, Allow and Block lists, protection toggles, theme, saved History/Heatmap filters, and 7-day heatmap buckets—strictly isolated to your signed-in account.',
  },
  {
    q: 'Does LinkGuard work offline as a Chrome Extension?',
    a: 'Yes. Layer 1 URL/homograph/typosquat checks, Layer 2 DOM/clickjack scanning, Layer 3 download checks, and all pixel graphics are bundled locally inside dist/ with no remote code execution.',
  },
  {
    q: 'Is my browsing data shared with anyone else?',
    a: 'No. Firestore security rules restrict every profile, scan record, log, and heatmap bucket to its verified owner UID. Gemini AI analysis runs through stateless server routes without storing API keys in your browser.',
  },
];

export function HowToUseView({
  onNavigate,
  onOpenSignIn,
  isSignedIn,
  signingIn = false,
  remainingFreeUses,
  freeLimit,
}: HowToUseViewProps) {
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const handleCopyBuild = () => {
    navigator.clipboard?.writeText('npm install && npm run build').catch(() => {});
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1600);
  };

  return (
    <div className="space-y-6">
      {/* Intro Band */}
      <section
        onPointerMove={handleSpotlightMove}
        className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#0EA5E9] overflow-hidden"
      >
        <div className="p-6 flex flex-col md:flex-row md:items-end justify-between gap-5 bg-gradient-to-r from-sky-50/70 via-white to-indigo-50/50 dark:from-[#0F172A] dark:via-slate-900 dark:to-indigo-950/35">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400">
              <Sparkles className="w-3.5 h-3.5" />
              User Guide &amp; README
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              How to use LinkGuard
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Learn how to scan suspicious links, inspect scam messages with AI, read your 7-day risk heatmap, manage your 5 free checks or Google account sync, and load the Manifest V3 Chrome extension.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('popup')}
              className="lg-pressable lg-btn-shine inline-flex items-center gap-1.5 bg-slate-950 dark:bg-sky-500 hover:bg-indigo-600 text-white dark:text-slate-950 px-4 py-2.5 font-mono text-xs font-bold uppercase cursor-pointer"
            >
              Open Live Popup
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            {!isSignedIn && (
              <button
                type="button"
                disabled={signingIn}
                onClick={onOpenSignIn}
                className="lg-pressable inline-flex items-center gap-1.5 border border-indigo-600 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white disabled:opacity-65 disabled:cursor-not-allowed px-4 py-2.5 font-mono text-xs font-bold uppercase cursor-pointer"
              >
                {signingIn && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {signingIn ? 'Signing in...' : 'Sign In'}
              </button>
            )}
          </div>
        </div>
        <PixelAccentStrip height={8} animated />
      </section>

      {/* Website vs Chrome Extension */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="lg-enter lg-stagger-1 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] border-t-4 border-t-sky-500 p-5 space-y-3 transition-shadow duration-200 hover:shadow-[4px_4px_0px_#0EA5E9]">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-sky-700 dark:text-sky-400">
              <Globe className="w-4 h-4" />
              LinkGuard Website (Web Workbench)
            </div>
            <span className="border border-sky-300 bg-sky-50 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-500/40 px-2 py-0.5 font-mono text-[9px] font-bold uppercase">
              On-Demand
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Use the website anytime without installing anything—ideal for checking suspicious links before clicking, inspecting scam texts with AI, and managing your account.
          </p>
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
              <span>Test URLs, attack scenarios, and interactive Layer 2 &amp; 3 traps in the Live Popup</span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
              <span>Paste suspicious SMS, emails, or ClickFix prompts in <strong>Scam Check</strong></span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
              <span>Add and test custom wildcard rules (<code className="font-mono">*.xyz</code>, <code className="font-mono">login-*.top</code>) in <strong>Rules</strong></span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
              <span>Browse, filter, and export your cloud <strong>History &amp; Logs</strong> as CSV</span>
            </li>
          </ul>
          <div className="pt-1 flex flex-wrap gap-3 font-mono text-[11px] font-bold uppercase">
            <button
              type="button"
              onClick={() => onNavigate('rules')}
              className="text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Manage Rules →
            </button>
            <button
              type="button"
              onClick={() => onNavigate('scam')}
              className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Try Scam Check →
            </button>
          </div>
        </div>

        <div className="lg-enter lg-stagger-2 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] border-t-4 border-t-emerald-500 p-5 space-y-3 transition-shadow duration-200 hover:shadow-[4px_4px_0px_#10B981]">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-emerald-700 dark:text-emerald-400">
              <Puzzle className="w-4 h-4" />
              Chrome Extension (Manifest V3)
            </div>
            <span className="border border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-500/40 px-2 py-0.5 font-mono text-[9px] font-bold uppercase">
              Automatic
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Install the unpacked extension in Chrome for hands-free, real-time protection across every website you visit, download, or interact with.
          </p>
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span>Scores every navigation automatically with a live toolbar badge (<code className="font-mono">OK</code> / <code className="font-mono">!</code> / <code className="font-mono">✕</code>)</span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span>Detects fake login forms, cross-domain hijacks, and neutralizes invisible clickjacks</span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span>Pauses double-extension files (<code className="font-mono">movie.mp4.exe</code>) and catches clipboard hijacks</span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span>Shows your signed-in name, email, saved scan count, and sync status in the popup</span>
            </li>
          </ul>
          <div className="pt-1 font-mono text-[11px] font-bold uppercase">
            <button
              type="button"
              onClick={() => onNavigate('setup')}
              className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Install Extension Guide →
            </button>
          </div>
        </div>
      </section>

      {/* 4-Step Quick Start */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            step: '01',
            title: 'Inspect a URL',
            desc: 'Paste any link in Live Popup and click Scan URL, or pick a preset attack scenario to test lookalikes and spoofed subdomains.',
            action: 'Try Live Popup',
            target: 'popup' as const,
            accent: 'border-t-4 border-t-sky-500',
          },
          {
            step: '02',
            title: 'Check Messages with AI',
            desc: 'Open Scam Check, paste a suspicious SMS, email, or ClickFix prompt, and get quoted red flags with a clear next step.',
            action: 'Open Scam Check',
            target: 'scam' as const,
            accent: 'border-t-4 border-t-indigo-500',
          },
          {
            step: '03',
            title: 'Watch the 7-Day Heatmap',
            desc: 'Open the popup Scan or Alerts tab to spot spikes in phishing, DOM traps, or risky downloads across 4-hour blocks.',
            action: 'View Heatmap',
            target: 'popup' as const,
            accent: 'border-t-4 border-t-emerald-500',
          },
          {
            step: '04',
            title: 'Sync History & Filters',
            desc: 'Sign in with Google to save scan history, runtime logs, Allow/Block lists, and filters with one-click CSV export.',
            action: 'Open History',
            target: 'history' as const,
            accent: 'border-t-4 border-t-rose-500',
          },
        ].map((card, idx) => (
          <div
            key={card.step}
            className={`lg-pressable lg-enter lg-stagger-${idx + 1} border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] ${card.accent} p-5 flex flex-col justify-between gap-4 hover:shadow-[4px_4px_0px_#0F172A] dark:hover:shadow-[4px_4px_0px_#38BDF8]`}
          >
            <div className="space-y-2">
              <div className="font-mono text-[11px] font-bold text-slate-500 dark:text-slate-400">
                STEP {card.step}
              </div>
              <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                {card.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {card.desc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(card.target)}
              className="inline-flex items-center gap-1 font-mono text-[11px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline cursor-pointer self-start group"
            >
              {card.action}
              <ArrowRight className="w-3 h-3 transition-transform duration-150 group-hover:translate-x-0.5" />
            </button>
          </div>
        ))}
      </section>

      {/* Score Guide + 3 Defense Layers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] divide-y divide-slate-200 dark:divide-slate-800">
          <div className="px-5 py-3.5 flex items-center gap-2 font-mono text-xs font-bold uppercase text-slate-950 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Reading the 0–100 Risk Score
          </div>
          {[
            {
              range: '0 – 29',
              label: 'Safe',
              pill: 'bg-emerald-500 text-slate-950 border-emerald-600',
              text: 'Verified or clean domain with no deceptive characters, suspicious redirects, or active page traps.',
            },
            {
              range: '30 – 69',
              label: 'Caution',
              pill: 'bg-amber-400 text-slate-950 border-amber-500',
              text: 'Unusual signals found—such as a newly registered domain, push spam prompt, or brand mismatch. Double-check the root domain.',
            },
            {
              range: '70 – 100',
              label: 'High Risk',
              pill: 'bg-rose-500 text-white border-rose-600',
              text: 'Strong phishing, homograph lookalike, cross-domain credential hijack, or dangerous file indicators. Leave immediately.',
            },
          ].map((band) => (
            <div key={band.label} className="px-5 py-4 flex items-start gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
              <div className="w-24 shrink-0 space-y-1">
                <span className={`inline-block border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${band.pill}`}>
                  {band.label}
                </span>
                <div className="font-mono text-xs font-bold tabular-nums text-slate-700 dark:text-slate-300">
                  {band.range}
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {band.text}
              </p>
            </div>
          ))}
        </section>

        <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] divide-y divide-slate-200 dark:divide-slate-800">
          <div className="px-5 py-3.5 flex items-center gap-2 font-mono text-xs font-bold uppercase text-slate-950 dark:text-white">
            <Layers className="w-4 h-4 text-sky-500" />
            The 3 Defense Layers
          </div>
          {[
            {
              code: 'L1',
              title: 'URL & Domain Guard',
              desc: 'Checks Allow/Block lists, Punycode/Unicode homographs, @ userinfo tricks, eTLD+1 root domain spoofing, typosquatting, and RDAP age.',
              color: 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-500/40',
            },
            {
              code: 'L2',
              title: 'Live Page & Trap Guard',
              desc: 'Scans for password/OTP/card inputs, cross-domain form hijacks, title-brand mismatches, scareware text, and invisible clickjack overlays.',
              color: 'bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-500/40',
            },
            {
              code: 'L3',
              title: 'Delayed-Attack & File Guard',
              desc: 'Monitors risky and double-extension downloads (movie.mp4.exe), aggressive notification prompts, and unauthorized clipboard writes.',
              color: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-500/40',
            },
          ].map((layer) => (
            <div key={layer.code} className="px-5 py-4 flex items-start gap-3.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
              <span className={`border px-2 py-0.5 font-mono text-[11px] font-bold shrink-0 ${layer.color}`}>
                {layer.code}
              </span>
              <div className="space-y-1">
                <div className="text-xs font-bold text-slate-950 dark:text-white">{layer.title}</div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{layer.desc}</p>
              </div>
            </div>
          ))}
        </section>
      </div>

      {/* Guest vs Account + Extension Install */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-slate-950 dark:text-white">
              <Cloud className="w-4 h-4 text-indigo-600" />
              Guest vs. Signed-In Account
            </span>
            <span className="font-mono text-[10px] font-bold uppercase text-sky-700 dark:text-sky-400 tabular-nums">
              {isSignedIn ? 'Unlimited' : `${remainingFreeUses}/${freeLimit} Left`}
            </span>
          </div>
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2">
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                <Lock className="w-3 h-3" />
                Guest Mode
              </div>
              <div className="text-lg font-extrabold text-slate-950 dark:text-white">
                5 Free Checks
              </div>
              <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
                <li>• Full 3-layer URL &amp; AI tools</li>
                <li>• Local-only settings &amp; heatmap</li>
                <li>• Prompts sign-in after 5 checks</li>
              </ul>
            </div>

            <div className="border border-indigo-300 dark:border-indigo-500/50 bg-indigo-50/60 dark:bg-indigo-950/30 p-4 space-y-2">
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
                <History className="w-3 h-3" />
                Google Account
              </div>
              <div className="text-lg font-extrabold text-slate-950 dark:text-white">
                Unlimited Sync
              </div>
              <ul className="text-xs text-slate-700 dark:text-slate-200 space-y-1.5">
                <li>• Unlimited scans &amp; AI checks</li>
                <li>• Cloud history, logs &amp; CSV export</li>
                <li>• Saved filters &amp; Allow/Block lists</li>
              </ul>
            </div>
          </div>
          <PixelAccentStrip height={8} />
        </section>

        <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-slate-950 dark:text-white">
              <Terminal className="w-4 h-4 text-emerald-600" />
              Install in Chrome (MV3)
            </span>
            <button
              type="button"
              onClick={() => onNavigate('setup')}
              className="font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Full Setup →
            </button>
          </div>
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-xs font-bold">
              <code>npm install &amp;&amp; npm run build</code>
              <button
                type="button"
                onClick={handleCopyBuild}
                className="lg-pressable border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 hover:bg-sky-500 hover:text-slate-950 cursor-pointer"
                aria-label="Copy build command"
              >
                {copiedCmd ? (
                  <Check className="lg-pop w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal pl-4 leading-relaxed">
              <li>Run the build command above to generate the <code className="font-mono font-bold text-slate-950 dark:text-white">dist/</code> folder.</li>
              <li>Open <code className="font-mono font-bold text-slate-950 dark:text-white">chrome://extensions</code> and switch on <strong>Developer mode</strong>.</li>
              <li>Click <strong>Load unpacked</strong>, choose <code className="font-mono font-bold text-slate-950 dark:text-white">dist/</code>, and pin LinkGuard.</li>
            </ol>
          </div>
          <PixelAccentStrip height={8} />
        </section>
      </div>

      {/* Global Keyboard Shortcuts */}
      <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <span className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-slate-950 dark:text-white">
            <Keyboard className="w-4 h-4 text-indigo-600 dark:text-sky-400" />
            Global Keyboard Shortcuts
          </span>
          <span className="font-mono text-[10px] uppercase text-slate-500 dark:text-slate-400">
            Remappable at chrome://extensions/shortcuts
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
          {LINKGUARD_SHORTCUTS.map((shortcut) => (
            <div
              key={shortcut.id}
              className="p-4 flex flex-col justify-between gap-2 hover:bg-sky-50/50 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-950 dark:text-white">{shortcut.label}</span>
                <kbd className="border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap shadow-[2px_2px_0px_rgba(15,23,42,0.18)] dark:shadow-[2px_2px_0px_rgba(56,189,248,0.2)]">
                  {formatShortcutKeys(shortcut)}
                </kbd>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                {shortcut.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ Accordion */}
      <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] divide-y divide-slate-200 dark:divide-slate-800">
        <div className="px-5 py-3.5 font-mono text-xs font-bold uppercase text-slate-950 dark:text-white">
          Frequently Asked Questions
        </div>
        {FAQS.map((faq, idx) => {
          const isOpen = openFaq === idx;
          return (
            <div key={faq.q}>
              <button
                type="button"
                onClick={() => setOpenFaq(isOpen ? null : idx)}
                className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-sky-50/50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
              >
                <span className="text-sm font-bold text-slate-950 dark:text-white">{faq.q}</span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${
                    isOpen ? 'rotate-180 text-indigo-600 dark:text-sky-400' : ''
                  }`}
                />
              </button>
              {isOpen && (
                <div className="px-5 pb-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed lg-enter">
                  {faq.a}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
