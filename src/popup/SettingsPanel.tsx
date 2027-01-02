import { useState } from 'react';
import { Eye, EyeOff, Keyboard, Loader2, Monitor, Moon, Plus, Sun, Trash2 } from 'lucide-react';
import { LinkGuardSettings, Sensitivity } from '../types/linkguard';
import { validateDomainPattern } from '../engine/riskEngine';
import { LINKGUARD_SHORTCUTS, formatShortcutKeys } from '../engine/shortcuts';
import { ApiKeyHealthCard } from '../components/ApiKeyHealthCard';

const MAX_RULES_PER_LIST = 50;

interface SettingsPanelProps {
  settings: LinkGuardSettings;
  onUpdate: (partial: Partial<LinkGuardSettings>) => void;
  onClearCache: () => Promise<void> | void;
  onOpenFullRules?: () => void;
  onOpenImportDefaults?: () => void;
  importingDefaults?: boolean;
}

export function SettingsPanel({
  settings,
  onUpdate,
  onClearCache,
  onOpenFullRules,
  onOpenImportDefaults,
  importingDefaults = false,
}: SettingsPanelProps) {
  const [newAllow, setNewAllow] = useState('');
  const [newBlock, setNewBlock] = useState('');
  const [allowError, setAllowError] = useState<string | null>(null);
  const [blockError, setBlockError] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheCleared, setCacheCleared] = useState(false);

  const addAllow = () => {
    const check = validateDomainPattern(newAllow);
    if (!check.valid) {
      setAllowError(check.error ?? 'Invalid pattern.');
      return;
    }
    if (settings.allowList.length >= MAX_RULES_PER_LIST && !settings.allowList.includes(check.normalized)) {
      setAllowError(`Max ${MAX_RULES_PER_LIST} allowlist rules reached.`);
      return;
    }
    const allowList = Array.from(new Set([...settings.allowList, check.normalized]));
    const blockList = settings.blockList.filter((d) => d !== check.normalized);
    onUpdate({ allowList, blockList });
    setNewAllow('');
    setAllowError(null);
  };

  const addBlock = () => {
    const check = validateDomainPattern(newBlock);
    if (!check.valid) {
      setBlockError(check.error ?? 'Invalid pattern.');
      return;
    }
    if (settings.blockList.length >= MAX_RULES_PER_LIST && !settings.blockList.includes(check.normalized)) {
      setBlockError(`Max ${MAX_RULES_PER_LIST} blocklist rules reached.`);
      return;
    }
    const blockList = Array.from(new Set([...settings.blockList, check.normalized]));
    const allowList = settings.allowList.filter((d) => d !== check.normalized);
    onUpdate({ allowList, blockList });
    setNewBlock('');
    setBlockError(null);
  };

  const handleClearCache = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    try {
      await onClearCache();
      setCacheCleared(true);
      setTimeout(() => setCacheCleared(false), 1800);
    } finally {
      setClearingCache(false);
    }
  };

  return (
    <div className="divide-y divide-slate-200 dark:divide-slate-800 text-slate-950 dark:text-slate-100 bg-white dark:bg-[#0F172A]">
      {onOpenImportDefaults && (
        <div className="px-3.5 py-2.5 bg-indigo-50/70 dark:bg-indigo-950/30 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-indigo-900 dark:text-indigo-200">
            Add your own rules below or load starter defaults.
          </span>
          <button
            type="button"
            disabled={importingDefaults}
            onClick={onOpenImportDefaults}
            className="inline-flex items-center gap-1 border border-indigo-600 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed text-white px-2 py-1 font-mono text-[9px] font-bold uppercase cursor-pointer whitespace-nowrap shrink-0"
          >
            {importingDefaults && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
            {importingDefaults ? 'Importing...' : 'Import Defaults'}
          </button>
        </div>
      )}

      {/* Appearance / Theme */}
      <div className="px-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Theme
          </span>
          <span className="font-mono text-[10px] font-semibold uppercase text-indigo-600 dark:text-sky-400">
            {settings.theme}
          </span>
        </div>
        <div className="grid grid-cols-3 border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 gap-0.5">
          {(
            [
              { id: 'light', label: 'Light', icon: Sun },
              { id: 'dark', label: 'Dark', icon: Moon },
              { id: 'system', label: 'System', icon: Monitor },
            ] as const
          ).map((option) => {
            const Icon = option.icon;
            const active = settings.theme === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdate({ theme: option.id })}
                className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  active
                    ? 'bg-slate-950 text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Alert Sensitivity */}
      <div className="px-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Sensitivity
          </span>
          <span className="font-mono text-[10px] font-semibold uppercase text-indigo-600 dark:text-indigo-400">
            {settings.sensitivity}
          </span>
        </div>
        <div className="grid grid-cols-3 border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 gap-0.5">
          {(['relaxed', 'balanced', 'strict'] as Sensitivity[]).map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => onUpdate({ sensitivity: level })}
              className={`py-1.5 px-2 font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer whitespace-nowrap ${
                settings.sensitivity === level
                  ? 'bg-slate-950 text-white dark:bg-sky-500 dark:text-slate-950'
                  : 'text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {level}
            </button>
          ))}
        </div>
      </div>

      {/* Defense Layer Toggles */}
      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {(
          [
            {
              key: 'rdapLookupEnabled',
              code: 'RDAP',
              title: 'Domain age lookup',
              desc: 'Flag newly registered domains (<30d)',
            },
            {
              key: 'neutralizeClickjack',
              code: 'DOM',
              title: 'Neutralize clickjacks',
              desc: 'Disable invisible full-page traps',
            },
            {
              key: 'notificationsEnabled',
              code: 'PUSH',
              title: 'Browser notifications',
              desc: 'Alert on risky files & clipboards',
            },
            {
              key: 'autoBlockHighRisk',
              code: 'GATE',
              title: 'Auto-block warning page',
              desc: 'Redirect 70–100 score destinations',
            },
          ] as const
        ).map((item) => {
          const checked = settings[item.key];
          return (
            <div key={item.key} className="grid grid-cols-[48px_1fr_auto] items-center gap-2.5 px-3.5 py-2.5">
              <span className="font-mono text-[10px] font-bold text-slate-500 dark:text-slate-400">
                {item.code}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold leading-tight">{item.title}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">{item.desc}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                onClick={() => onUpdate({ [item.key]: !checked })}
                className={`border px-2 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors whitespace-nowrap ${
                  checked
                    ? 'border-emerald-600 bg-emerald-500 text-slate-950 dark:border-emerald-400'
                    : 'border-slate-300 bg-white text-slate-500 hover:border-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
                }`}
              >
                {checked ? 'ON' : 'OFF'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Allow List */}
      <div className="px-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Allow List
          </span>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] tabular-nums text-slate-500">
              {settings.allowList.length}/{MAX_RULES_PER_LIST}
            </span>
            {onOpenFullRules && (
              <button
                type="button"
                onClick={onOpenFullRules}
                className="font-mono text-[9px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline cursor-pointer"
              >
                Manage →
              </button>
            )}
          </div>
        </div>
        <div className="flex border border-slate-300 dark:border-slate-700">
          <input
            type="text"
            value={newAllow}
            onChange={(e) => {
              setNewAllow(e.target.value);
              if (allowError) setAllowError(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && addAllow()}
            placeholder="*.example.com"
            className="flex-1 min-w-0 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={addAllow}
            className="inline-flex items-center justify-center border-l border-slate-300 dark:border-slate-700 bg-emerald-500 px-2.5 text-slate-950 hover:bg-emerald-400 cursor-pointer shrink-0 transition-colors"
            aria-label="Add trusted domain or wildcard"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
        {allowError && (
          <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">{allowError}</p>
        )}
        {settings.allowList.length > 0 && (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {settings.allowList.map((domain) => (
              <li key={domain} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  {domain.includes('*') && (
                    <span className="border border-emerald-400 bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200 px-1 font-mono text-[9px] font-bold shrink-0">
                      *
                    </span>
                  )}
                  <span className="font-mono font-medium truncate">{domain}</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdate({ allowList: settings.allowList.filter((d) => d !== domain) })
                  }
                  className="text-slate-400 hover:text-rose-500 p-0.5 cursor-pointer shrink-0"
                  aria-label={`Remove ${domain}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Block List */}
      <div className="px-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Block List
          </span>
          <span className="font-mono text-[10px] tabular-nums text-slate-500">
            {settings.blockList.length}/{MAX_RULES_PER_LIST}
          </span>
        </div>
        <div className="flex border border-slate-300 dark:border-slate-700">
          <input
            type="text"
            value={newBlock}
            onChange={(e) => {
              setNewBlock(e.target.value);
              if (blockError) setBlockError(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && addBlock()}
            placeholder="*.xyz or phish-*.top"
            className="flex-1 min-w-0 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={addBlock}
            className="inline-flex items-center justify-center border-l border-slate-300 dark:border-slate-700 bg-rose-500 px-2.5 text-white hover:bg-rose-400 cursor-pointer shrink-0 transition-colors"
            aria-label="Add blocked domain or wildcard"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
        {blockError && (
          <p className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">{blockError}</p>
        )}
        {settings.blockList.length > 0 && (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {settings.blockList.map((domain) => (
              <li key={domain} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  {domain.includes('*') && (
                    <span className="border border-rose-400 bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200 px-1 font-mono text-[9px] font-bold shrink-0">
                      *
                    </span>
                  )}
                  <span className="font-mono font-medium truncate">{domain}</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdate({ blockList: settings.blockList.filter((d) => d !== domain) })
                  }
                  className="text-slate-400 hover:text-rose-500 p-0.5 cursor-pointer shrink-0"
                  aria-label={`Remove ${domain}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Optional VirusTotal API v3 Key */}
      <div className="px-3.5 py-3 space-y-2">
        <div className="font-mono text-[11px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
          VirusTotal v3 (Extension)
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
          Optional key stored locally in <span className="font-mono">chrome.storage.local</span> for Deep Scan lookups.
        </p>
        <div className="flex border border-slate-300 dark:border-slate-700">
          <input
            type={showKey ? 'text' : 'password'}
            value={settings.virusTotalApiKey}
            onChange={(e) => onUpdate({ virusTotalApiKey: e.target.value })}
            placeholder="Paste VirusTotal key"
            autoComplete="off"
            className="flex-1 min-w-0 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowKey((s) => !s)}
            className="inline-flex items-center justify-center border-l border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer"
            aria-label={showKey ? 'Hide key' : 'Show key'}
          >
            {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Gemini API Key Quick Validation */}
      <ApiKeyHealthCard compact />

      {/* Keyboard Shortcuts */}
      <div className="px-3.5 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            <Keyboard className="w-3.5 h-3.5 text-indigo-600 dark:text-sky-400" />
            Shortcuts
          </span>
          {typeof chrome !== 'undefined' && Boolean(chrome.tabs?.create) && (
            <button
              type="button"
              onClick={() => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch(() => {})}
              className="font-mono text-[9px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Customize →
            </button>
          )}
        </div>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
          {LINKGUARD_SHORTCUTS.map((shortcut) => (
            <li
              key={shortcut.id}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
            >
              <span className="font-medium text-slate-700 dark:text-slate-200">{shortcut.label}</span>
              <kbd className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                {formatShortcutKeys(shortcut)}
              </kbd>
            </li>
          ))}
        </ul>
      </div>

      {/* Clear 24h Cache */}
      <div className="flex items-center justify-between gap-3 px-3.5 py-3">
        <div>
          <div className="font-mono text-[11px] font-bold uppercase">24h Cache</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Clear RDAP &amp; score cache</div>
        </div>
        <button
          type="button"
          disabled={clearingCache}
          onClick={() => void handleClearCache()}
          className={`inline-flex items-center gap-1 border px-3 py-1.5 font-mono text-[10px] font-bold uppercase disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer transition-colors whitespace-nowrap ${
            cacheCleared
              ? 'border-emerald-600 bg-emerald-500 text-slate-950'
              : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-950 hover:text-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-sky-500 dark:hover:text-slate-950'
          }`}
        >
          {clearingCache && <Loader2 className="w-3 h-3 animate-spin" />}
          {clearingCache ? 'Clearing...' : cacheCleared ? 'Cleared' : 'Clear'}
        </button>
      </div>
    </div>
  );
}
