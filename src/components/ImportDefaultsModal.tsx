import { useState } from 'react';
import {
  Check,
  Database,
  Download,
  FileWarning,
  Globe,
  Loader2,
  MessageSquareWarning,
  Settings2,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import { PixelAccentStrip } from './PixelAssets';

export interface ImportDefaultsSelection {
  settings: boolean;
  rules: boolean;
  detectors: boolean;
  scenarios: boolean;
  messages: boolean;
  heatmap: boolean;
}

interface ImportDefaultsModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (selection: ImportDefaultsSelection) => Promise<void> | void;
}

const DEFAULT_SELECTION: ImportDefaultsSelection = {
  settings: true,
  rules: true,
  detectors: true,
  scenarios: true,
  messages: true,
  heatmap: false,
};

export function ImportDefaultsModal({
  open,
  onClose,
  onImport,
}: ImportDefaultsModalProps) {
  const [selection, setSelection] = useState<ImportDefaultsSelection>(DEFAULT_SELECTION);
  const [importing, setImporting] = useState(false);

  if (!open) return null;

  const toggle = (key: keyof ImportDefaultsSelection) => {
    setSelection((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const selectedCount = Object.values(selection).filter(Boolean).length;

  const runImport = async (override?: ImportDefaultsSelection) => {
    const target = override ?? selection;
    setImporting(true);
    try {
      await onImport(target);
      onClose();
    } finally {
      setImporting(false);
    }
  };

  const items: Array<{
    key: keyof ImportDefaultsSelection;
    title: string;
    detail: string;
    icon: typeof Settings2;
    badge: string;
  }> = [
    {
      key: 'settings',
      title: 'Default Settings & Thresholds',
      detail: 'Balanced sensitivity, RDAP age lookup, clickjack guard, auto-block, and 30 / 70 score cutoffs.',
      icon: Settings2,
      badge: 'Core',
    },
    {
      key: 'rules',
      title: 'Default Domain Rules Pack',
      detail: 'Starter Blocklist (*.xyz, *.top, login-*.com, *-verify.click, *.secure-kyc.*) and Allowlist rules.',
      icon: Shield,
      badge: '8 rules',
    },
    {
      key: 'detectors',
      title: 'Default Detection Lists',
      detail: 'Suspicious TLDs, risky download extensions, ClickFix/scareware phrases, and common brand rules.',
      icon: FileWarning,
      badge: 'Lists',
    },
    {
      key: 'scenarios',
      title: 'Starter URL Test Scenarios',
      detail: 'Load 6 example URL scenarios (homograph, subdomain spoof, userinfo, piracy trap, typosquat, safe).',
      icon: Globe,
      badge: '6 items',
    },
    {
      key: 'messages',
      title: 'Starter Scam Message Templates',
      detail: 'Add 3 example SMS/ClickFix templates to the Message Scanner.',
      icon: MessageSquareWarning,
      badge: '3 items',
    },
    {
      key: 'heatmap',
      title: 'Sample 7-Day Heatmap Data',
      detail: 'Optional demo telemetry chart (unchecked by default so your heatmap stays strictly real scans).',
      icon: Database,
      badge: 'Demo',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-defaults-title"
      onClick={() => {
        if (!importing) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-pop w-full max-w-xl border border-slate-950 dark:border-sky-400 bg-white dark:bg-[#0F172A] shadow-[8px_8px_0px_#6366F1] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-600 dark:text-sky-400" />
            <h2
              id="import-defaults-title"
              className="font-mono text-xs font-bold uppercase tracking-wider text-slate-950 dark:text-white"
            >
              Import Default Things, Settings &amp; Rules
            </h2>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            aria-label="Close import modal"
            className="p-1 text-slate-500 hover:text-slate-950 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto lg-scroll">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            LinkGuard starts clean so everything is customized by you. Choose which default starter items to import below—existing custom entries are preserved.
          </p>

          <div className="space-y-2">
            {items.map((item) => {
              const Icon = item.icon;
              const checked = selection[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={importing}
                  onClick={() => toggle(item.key)}
                  className={`w-full text-left border p-3 flex items-start gap-3 transition-all disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer ${
                    checked
                      ? 'border-indigo-600 dark:border-sky-400 bg-indigo-50/70 dark:bg-indigo-950/35'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 hover:border-slate-400'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-4 h-4 border flex items-center justify-center shrink-0 ${
                      checked
                        ? 'border-indigo-600 bg-indigo-600 text-white dark:border-sky-400 dark:bg-sky-400 dark:text-slate-950'
                        : 'border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-950'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3 stroke-[3]" />}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-950 dark:text-white">
                        <Icon className="w-3.5 h-3.5 text-indigo-600 dark:text-sky-400 shrink-0" />
                        {item.title}
                      </span>
                      <span className="font-mono text-[9px] font-bold uppercase text-slate-500 dark:text-slate-400 shrink-0">
                        {item.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                      {item.detail}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={importing}
            onClick={() =>
              runImport({
                settings: true,
                rules: true,
                detectors: true,
                scenarios: true,
                messages: true,
                heatmap: false,
              })
            }
            className="lg-pressable font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            Import Recommended All
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-[11px] font-bold uppercase text-slate-700 dark:text-slate-300 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || selectedCount === 0}
              onClick={() => runImport()}
              className="lg-pressable lg-btn-shine inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed text-white px-4 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer"
            >
              {importing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {importing ? 'Importing...' : `Import Selected (${selectedCount})`}
            </button>
          </div>
        </div>
        <PixelAccentStrip height={8} animated={importing} />
      </div>
    </div>
  );
}
