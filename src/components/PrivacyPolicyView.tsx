import { Link } from 'react-router-dom';
import { ArrowRight, Database, EyeOff, Lock, Server, Shield, Trash2 } from 'lucide-react';
import { PixelAccentStrip } from './PixelAssets';
import { handleSpotlightMove } from '../utils/spotlight';

const SECTIONS = [
  {
    id: 'local-first',
    icon: Shield,
    title: '1. Local-First Browser Protection',
    points: [
      'Core URL structure checks, Punycode/homograph detection, brand-impersonation scoring, DOM trap detection, and risky download inspection run locally inside your browser.',
      'We do not sell, rent, or monetize your browsing history, and we do not track you across unrelated websites with advertising pixels.',
    ],
  },
  {
    id: 'data-collected',
    icon: Database,
    title: '2. Information Stored When You Use LinkGuard',
    points: [
      'Guest mode (no sign-in): Only minimal local preferences and your free-check usage counter are stored in your browser so you can try up to 5 active checks.',
      'Signed-in Google account: When you voluntarily sign in with Google, we store your basic profile details (name, email, avatar) alongside your synced scan history, runtime activity logs, custom Allowlist/Blocklist wildcard rules, protection preferences, saved filters, and 7-day heatmap buckets.',
    ],
  },
  {
    id: 'ai-processing',
    icon: Server,
    title: '3. AI Analysis & External Lookups',
    points: [
      'When you explicitly click AI Explain, ask the AI Advisor, or scan a message in Scam Check, the relevant scan context or pasted text is sent securely through our server-side proxy to generate a plain-English response. Requests are processed without storing private API keys in your browser.',
      'Optional RDAP domain-age checks query public registration records only for the domain being inspected. Optional VirusTotal deep scans only run if you supply your own personal key.',
    ],
  },
  {
    id: 'isolation',
    icon: Lock,
    title: '4. Data Security & Account Isolation',
    points: [
      'Cloud records are isolated per authenticated user ID using enforced database security rules so no other user can read, modify, or delete your personal history, logs, or custom rules.',
      'We apply input validation and safe bounded queries to protect both your account and service stability.',
    ],
  },
  {
    id: 'no-tracking',
    icon: EyeOff,
    title: '5. No Sensitive Credential Harvesting',
    points: [
      'LinkGuard checks pages to detect whether password, OTP, or card fields appear on suspicious or cross-domain forms—but it never reads, logs, transmits, or saves the actual values you type into form fields.',
    ],
  },
  {
    id: 'user-control',
    icon: Trash2,
    title: '6. Your Choices & Control',
    points: [
      'You can pause protection, remove custom rules, export your scan history/logs to CSV, delete individual records, or clear your saved history and activity logs at any time from the History page.',
      'You can sign out at any time and continue using core local protections in your browser without cloud sync.',
    ],
  },
];

export function PrivacyPolicyView() {
  return (
    <div className="space-y-6">
      {/* Header Band */}
      <section
        onPointerMove={handleSpotlightMove}
        className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[6px_6px_0px_#10B981] overflow-hidden"
      >
        <div className="p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-5 bg-gradient-to-r from-emerald-50/60 via-white to-sky-50/50 dark:from-[#0F172A] dark:via-slate-900 dark:to-emerald-950/30">
          <div className="space-y-2 max-w-2xl">
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Legal · Last Updated December 2026
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              Privacy Policy
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Your browsing safety should never come at the cost of your privacy. This policy explains plainly what LinkGuard checks, what stays on your device, what syncs when you sign in, and how you stay in full control.
            </p>
          </div>
          <Link
            to="/terms-and-conditions"
            className="lg-pressable inline-flex items-center gap-1.5 border border-slate-950 dark:border-slate-500 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-4 py-2.5 font-mono text-xs font-bold uppercase shrink-0"
          >
            View Terms
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        <PixelAccentStrip height={8} animated />
      </section>

      {/* Policy Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: 'On-Device Checks', detail: 'URL, DOM & download scans stay in your browser.' },
          { label: 'Zero Ad Tracking', detail: 'No data brokers, ad pixels, or history resale.' },
          { label: 'Owner-Only Cloud', detail: 'Synced records are locked to your verified login.' },
        ].map((item, idx) => (
          <div
            key={item.label}
            className={`lg-pressable lg-enter lg-stagger-${idx + 1} border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-4 space-y-1 hover:shadow-[4px_4px_0px_#10B981]`}
          >
            <div className="font-mono text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
              {item.label}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">{item.detail}</p>
          </div>
        ))}
      </section>

      {/* Quick Jump Anchor Strip */}
      <nav
        aria-label="Privacy policy sections"
        className="flex flex-wrap items-center gap-2 border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0F172A]/80 px-4 py-2.5"
      >
        <span className="font-mono text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mr-1">
          Jump to:
        </span>
        {SECTIONS.map((sec) => (
          <a
            key={sec.id}
            href={`#${sec.id}`}
            className="lg-pressable border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-slate-700 dark:text-slate-300"
          >
            {sec.title.replace(/^\d+\.\s*/, '')}
          </a>
        ))}
      </nav>

      {/* Detailed Sections */}
      <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] divide-y divide-slate-200 dark:divide-slate-800">
        {SECTIONS.map((sec, idx) => {
          const Icon = sec.icon;
          return (
            <div
              key={sec.id}
              id={sec.id}
              className={`lg-enter lg-stagger-${idx + 1} scroll-mt-24 p-6 space-y-3 hover:bg-emerald-50/40 dark:hover:bg-slate-800/35 transition-colors`}
            >
              <div className="flex items-center gap-2.5">
                <Icon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h2 className="text-base sm:text-lg font-extrabold text-slate-950 dark:text-white">
                  {sec.title}
                </h2>
              </div>
              <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed pl-6 list-disc">
                {sec.points.map((pt) => (
                  <li key={pt}>{pt}</li>
                ))}
              </ul>
            </div>
          );
        })}

        <div className="p-6 space-y-2 bg-slate-50/70 dark:bg-slate-900/50">
          <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
            7. Contact &amp; Updates
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            If we make meaningful changes to how LinkGuard handles data, we will update this page and its effective date. Questions, privacy concerns, or security reports can be submitted through our open-source repository at{' '}
            <a
              href="https://github.com/vishal11u/LinkGuard"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-indigo-700 dark:text-sky-400 hover:underline"
            >
              github.com/vishal11u/LinkGuard
            </a>
            .
          </p>
        </div>
      </section>

      {/* Bottom Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Link
          to="/about"
          className="font-mono text-xs font-bold uppercase text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-sky-400"
        >
          ← About Us
        </Link>
        <Link
          to="/"
          className="font-mono text-xs font-bold uppercase text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-sky-400"
        >
          Back to Live Popup →
        </Link>
      </div>
    </div>
  );
}
