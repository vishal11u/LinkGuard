import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Scale,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { PixelAccentStrip } from './PixelAssets';
import { handleSpotlightMove } from '../utils/spotlight';

const CLAUSES = [
  {
    icon: CheckCircle2,
    title: '1. Acceptance of Terms',
    body: 'By accessing the LinkGuard web workbench or installing the LinkGuard browser extension, you agree to these Terms & Conditions. If you do not agree, please discontinue use of the service.',
  },
  {
    icon: ShieldAlert,
    title: '2. Nature of Security Scores & AI Guidance',
    body: 'LinkGuard provides automated risk scores (0–100), heuristic warnings, and AI-assisted explanations as informational safety aids. While we work to catch phishing, homograph lookalikes, and deceptive traps accurately, no security tool can guarantee 100% detection of every threat or eliminate occasional false positives. Always exercise independent judgment before sharing sensitive information or downloading files.',
  },
  {
    icon: UserCheck,
    title: '3. Guest Quota & User Accounts',
    body: 'Visitors may run up to 5 free active checks without signing in. Signing in with Google unlocks unlimited checks and cloud sync for your history, logs, filters, and custom wildcard domain rules. You are responsible for maintaining the security of your own Google account and browser profile.',
  },
  {
    icon: FileText,
    title: '4. Acceptable Use & Custom Rules',
    body: 'You agree not to misuse LinkGuard to probe systems unlawfully, bypass rate limits, disrupt backend services, or submit harmful automated traffic. Custom Allowlist and Blocklist wildcard rules are configured at your own discretion; overriding a warning for a risky site is done at your own risk.',
  },
  {
    icon: Scale,
    title: '5. Open-Source License & Third-Party Services',
    body: 'LinkGuard is maintained as an open-source project on GitHub. Optional integrations—including Google Sign-In, cloud sync, public RDAP domain-age lookups, and user-supplied VirusTotal scans—remain subject to the terms and availability of their respective providers.',
  },
  {
    icon: AlertTriangle,
    title: '6. Disclaimer of Warranties & Limitation of Liability',
    body: 'LinkGuard is provided "as is" and "as available" without warranties of any kind, express or implied. To the fullest extent permitted by law, LinkGuard and its contributors are not liable for any direct, indirect, incidental, or consequential losses resulting from reliance on scan scores, AI responses, or temporary service interruptions.',
  },
];

export function TermsView() {
  return (
    <div className="space-y-6">
      {/* Header Band */}
      <section
        onPointerMove={handleSpotlightMove}
        className="lg-spotlight border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[6px_6px_0px_#6366F1] overflow-hidden"
      >
        <div className="p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-5 bg-gradient-to-r from-indigo-50/60 via-white to-sky-50/50 dark:from-[#0F172A] dark:via-slate-900 dark:to-indigo-950/35">
          <div className="space-y-2 max-w-2xl">
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Legal · Last Updated December 2026
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              Terms &amp; Conditions
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Clear, straightforward terms governing your use of the LinkGuard website, browser extension, AI analysis features, and optional cloud sync.
            </p>
          </div>
          <Link
            to="/privacy-policy"
            className="lg-pressable inline-flex items-center gap-1.5 border border-slate-950 dark:border-slate-500 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-4 py-2.5 font-mono text-xs font-bold uppercase shrink-0"
          >
            Privacy Policy
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        <PixelAccentStrip height={8} animated />
      </section>

      {/* Clauses Grid */}
      <section className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] divide-y divide-slate-200 dark:divide-slate-800">
        {CLAUSES.map((clause, idx) => {
          const Icon = clause.icon;
          return (
            <div
              key={clause.title}
              className={`lg-enter lg-stagger-${idx + 1} p-6 space-y-2.5 hover:bg-indigo-50/40 dark:hover:bg-slate-800/35 transition-colors`}
            >
              <div className="flex items-center gap-2.5">
                <Icon className="w-4 h-4 text-indigo-600 dark:text-sky-400 shrink-0" />
                <h2 className="text-base sm:text-lg font-extrabold text-slate-950 dark:text-white">
                  {clause.title}
                </h2>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed pl-6">
                {clause.body}
              </p>
            </div>
          );
        })}

        <div className="p-6 space-y-2 bg-slate-50/70 dark:bg-slate-900/50">
          <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
            7. Changes &amp; Questions
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            We may revise these terms as LinkGuard evolves. Continued use after updates constitutes acceptance of the revised terms. For feedback, issues, or contribution guidelines, visit{' '}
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
