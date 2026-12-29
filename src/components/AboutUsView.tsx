import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Eye,
  HeartHandshake,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { PixelAccentStrip } from './PixelAssets';
import { handleSpotlightMove } from '../utils/spotlight';

const PILLARS = [
  {
    icon: Layers,
    code: '01',
    title: 'Layered Defense',
    accent: 'border-t-sky-500',
    iconColor: 'text-sky-600 dark:text-sky-400',
    description:
      'Instead of relying on one static blocklist, LinkGuard inspects URL structure, lookalike Unicode scripts, live page forms, clickjacking overlays, and risky downloads in real time.',
  },
  {
    icon: Sparkles,
    code: '02',
    title: 'Plain-English AI',
    accent: 'border-t-indigo-500',
    iconColor: 'text-indigo-600 dark:text-indigo-400',
    description:
      'Security alerts should never feel cryptic. Our AI brief and advisor turn technical signals and suspicious messages into clear, calm explanations anyone can act on.',
  },
  {
    icon: Lock,
    code: '03',
    title: 'Local-First Privacy',
    accent: 'border-t-emerald-500',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
    description:
      'Core URL, DOM, and download checks execute directly inside your browser. Cloud sync is strictly optional and isolated to your verified account.',
  },
];

const AUDIENCE = [
  {
    icon: Users,
    title: 'Everyday Users & Families',
    body: 'Stops deceptive shopping, banking, and delivery scams before passwords or payment details are entered.',
  },
  {
    icon: Eye,
    title: 'Students & Researchers',
    body: 'Flags double-extension download decoys, piracy traps, and fake sign-in redirects across unfamiliar sites.',
  },
  {
    icon: ShieldCheck,
    title: 'Remote Workers & Teams',
    body: 'Adds a fast safety net for links shared in email and chat, paired with custom wildcard allow/block rules and searchable logs.',
  },
  {
    icon: HeartHandshake,
    title: 'Open-Source Community',
    body: 'Built transparently so learners, developers, and security enthusiasts can inspect, improve, and contribute together.',
  },
];

export function AboutUsView() {
  return (
    <div className="space-y-6">
      {/* Header Band */}
      <section
        onPointerMove={handleSpotlightMove}
        className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[6px_6px_0px_#0F172A] dark:shadow-[6px_6px_0px_#6366F1] overflow-hidden"
      >
        <div className="p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-6 bg-gradient-to-r from-white via-sky-50/50 to-indigo-50/60 dark:from-[#0F172A] dark:via-slate-900 dark:to-indigo-950/40">
          <div className="space-y-2.5 max-w-2xl">
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              About LinkGuard
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight text-slate-950 dark:text-white">
              Making modern web safety clear, instant, and human-friendly
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              LinkGuard is an open-source browser extension and interactive web workbench created to protect everyday people from phishing links, lookalike domains, hidden page traps, and social-engineering scams—without slowing down the web.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/"
              className="lg-pressable lg-btn-shine inline-flex items-center gap-1.5 bg-slate-950 dark:bg-sky-500 hover:bg-indigo-600 text-white dark:text-slate-950 px-4 py-2.5 font-mono text-xs font-bold uppercase"
            >
              Try Live Popup
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <a
              href="https://github.com/vishal11u/LinkGuard"
              target="_blank"
              rel="noopener noreferrer"
              className="lg-pressable inline-flex items-center gap-1.5 border border-slate-950 dark:border-slate-500 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-950 dark:text-white px-4 py-2.5 font-mono text-xs font-bold uppercase"
            >
              Open Source Repo
            </a>
          </div>
        </div>
        <PixelAccentStrip height={8} animated />
      </section>

      {/* Mission Statement */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-6 space-y-3">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
            Our Mission
          </div>
          <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
            Why we built LinkGuard
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Today&rsquo;s phishing attacks look remarkably convincing—using foreign alphabet lookalike characters, deceptive subdomains, fake login forms, and AI-crafted urgent messages. Traditional security warnings often miss subtle traps or overwhelm users with jargon.
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            We built LinkGuard to bridge that gap: combining fast, transparent risk scoring from 0 to 100 with live behavioral checks, custom domain rules, and calm AI guidance so you can verify any link or message before you trust it.
          </p>
        </div>

        <div className="lg:col-span-5 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-6 grid grid-cols-2 gap-4 content-center">
          {[
            { value: '3', label: 'Real-time defense layers', tone: 'text-sky-600 dark:text-sky-400' },
            { value: '0–100', label: 'Transparent risk scoring', tone: 'text-indigo-600 dark:text-indigo-400' },
            { value: '5 Free', label: 'Guest checks, no sign-in', tone: 'text-emerald-600 dark:text-emerald-400' },
            { value: 'MV3', label: 'Modern browser standard', tone: 'text-rose-600 dark:text-rose-400' },
          ].map((stat, idx) => (
            <div
              key={stat.label}
              className={`lg-pressable lg-enter lg-stagger-${idx + 1} border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/70 dark:bg-slate-900/60 hover:border-indigo-400 dark:hover:border-sky-400`}
            >
              <div className={`font-mono text-2xl font-extrabold tabular-nums ${stat.tone}`}>
                {stat.value}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                {stat.label}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Core Principles */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {PILLARS.map((pillar, idx) => {
          const Icon = pillar.icon;
          return (
            <div
              key={pillar.code}
              className={`lg-pressable lg-enter lg-stagger-${idx + 1} border border-slate-950 dark:border-slate-700 border-t-4 ${pillar.accent} bg-white dark:bg-[#0F172A] p-5 space-y-2.5 hover:shadow-[4px_4px_0px_#0F172A] dark:hover:shadow-[4px_4px_0px_#38BDF8]`}
            >
              <div className="flex items-center justify-between">
                <Icon className={`w-5 h-5 ${pillar.iconColor}`} />
                <span className="font-mono text-[10px] font-bold text-slate-400">{pillar.code}</span>
              </div>
              <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                {pillar.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {pillar.description}
              </p>
            </div>
          );
        })}
      </section>

      {/* Who We Help */}
      <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-6 space-y-4">
        <div className="space-y-1">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Who It&rsquo;s For
          </div>
          <h2 className="text-xl font-extrabold text-slate-950 dark:text-white">
            Built for everyone who clicks links daily
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {AUDIENCE.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className={`lg-pressable lg-enter lg-stagger-${idx + 1} border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 hover:border-indigo-400 dark:hover:border-sky-400 p-4 flex items-start gap-3`}
              >
                <div className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 shrink-0">
                  <Icon className="w-4 h-4 text-indigo-600 dark:text-sky-400" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-extrabold text-slate-950 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.body}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Cross-links */}
      <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-xs text-slate-600 dark:text-slate-300">
          Want to learn how your data is protected or review usage terms?
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] font-bold uppercase">
          <Link
            to="/privacy-policy"
            className="lg-pressable border border-slate-300 dark:border-slate-700 px-3 py-1.5 hover:border-indigo-600 hover:text-indigo-600 dark:hover:text-sky-400"
          >
            Privacy Policy
          </Link>
          <Link
            to="/terms-and-conditions"
            className="lg-pressable border border-slate-300 dark:border-slate-700 px-3 py-1.5 hover:border-indigo-600 hover:text-indigo-600 dark:hover:text-sky-400"
          >
            Terms &amp; Conditions
          </Link>
        </div>
      </section>
    </div>
  );
}
