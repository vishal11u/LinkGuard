import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Download,
  Pencil,
  Plus,
  Search,
  Settings2,
  ShieldBan,
  ShieldCheck,
  Sparkles,
  TestTube2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { LinkGuardSettings } from '../types/linkguard';
import {
  matchesDomainPattern,
  parseDomainInfo,
  validateDomainPattern,
} from '../engine/riskEngine';
import { PixelAccentStrip } from './PixelAssets';
import { CustomSettingsPanel } from './CustomSettingsPanel';
import { handleSpotlightMove } from '../utils/spotlight';

const MAX_RULES_PER_LIST = 50;

type RuleListKind = 'block' | 'allow';
type RuleFilterType = 'all' | 'wildcard' | 'exact';

interface DomainRulesManagerProps {
  settings: LinkGuardSettings;
  isSignedIn: boolean;
  onUpdateLists: (
    allowList: string[],
    blockList: string[],
    logEntry?: {
      type: string;
      title: string;
      detail: string;
      severity: 'info' | 'warn' | 'high';
      domain?: string;
    }
  ) => void;
  onUpdateSettings: (partial: Partial<LinkGuardSettings>) => void;
  onOpenImportDefaults: () => void;
  onResetAllBlank: () => Promise<void> | void;
  onExportFullConfig: () => Promise<void> | void;
  onImportFullConfigJson: (rawJson: string) => { ok: boolean; message: string };
}

function HighlightedPattern({ pattern }: { pattern: string }) {
  const parts = pattern.split(/(\*)/g);
  return (
    <span className="font-mono text-xs font-bold break-all">
      {parts.map((part, i) =>
        part === '*' ? (
          <span
            key={i}
            className="bg-indigo-600 text-white dark:bg-sky-400 dark:text-slate-950 px-1 mx-[1px] font-extrabold"
          >
            *
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </span>
  );
}

export function DomainRulesManager({
  settings,
  isSignedIn,
  onUpdateLists,
  onUpdateSettings,
  onOpenImportDefaults,
  onResetAllBlank,
  onExportFullConfig,
  onImportFullConfigJson,
}: DomainRulesManagerProps) {
  const [sectionTab, setSectionTab] = useState<'rules' | 'custom'>('rules');
  const [targetList, setTargetList] = useState<RuleListKind>('block');
  const [inputValue, setInputValue] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [testInput, setTestInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<RuleFilterType>('all');

  const [editing, setEditing] = useState<{ list: RuleListKind; original: string; value: string } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const [showImport, setShowImport] = useState(false);
  const [importTarget, setImportTarget] = useState<RuleListKind>('block');
  const [importText, setImportText] = useState('');

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2600);
  };

  const handleAddRule = (rawOverride?: string, listOverride?: RuleListKind) => {
    const list = listOverride ?? targetList;
    const raw = rawOverride ?? inputValue;
    const check = validateDomainPattern(raw);

    if (!check.valid) {
      setFormError(check.error ?? 'Invalid domain pattern.');
      return;
    }

    const currentList = list === 'block' ? settings.blockList : settings.allowList;
    const otherList = list === 'block' ? settings.allowList : settings.blockList;

    if (currentList.includes(check.normalized)) {
      setFormError(`"${check.normalized}" is already in your ${list === 'block' ? 'Blocklist' : 'Allowlist'}.`);
      return;
    }

    if (currentList.length >= MAX_RULES_PER_LIST) {
      setFormError(`Maximum of ${MAX_RULES_PER_LIST} rules reached for ${list === 'block' ? 'Blocklist' : 'Allowlist'}.`);
      return;
    }

    const nextCurrent = [check.normalized, ...currentList];
    const nextOther = otherList.filter((d) => d !== check.normalized);

    onUpdateLists(
      list === 'allow' ? nextCurrent : nextOther,
      list === 'block' ? nextCurrent : nextOther,
      {
        type: list === 'block' ? 'rule_block_added' : 'rule_allow_added',
        title: `Added ${check.isWildcard ? 'wildcard ' : ''}${list === 'block' ? 'block' : 'allow'} rule`,
        detail: `Pattern "${check.normalized}" saved to ${list === 'block' ? 'Blocklist' : 'Allowlist'}.`,
        severity: list === 'block' ? 'warn' : 'info',
        domain: check.normalized,
      }
    );

    if (!rawOverride) setInputValue('');
    setFormError(null);
    flashNotice(`Added "${check.normalized}" to ${list === 'block' ? 'Blocklist' : 'Allowlist'}`);
  };

  const handleRemoveRule = (list: RuleListKind, pattern: string) => {
    const nextAllow = list === 'allow' ? settings.allowList.filter((d) => d !== pattern) : settings.allowList;
    const nextBlock = list === 'block' ? settings.blockList.filter((d) => d !== pattern) : settings.blockList;
    onUpdateLists(nextAllow, nextBlock, {
      type: 'rule_removed',
      title: `Removed ${list === 'block' ? 'block' : 'allow'} rule`,
      detail: `Pattern "${pattern}" removed from ${list === 'block' ? 'Blocklist' : 'Allowlist'}.`,
      severity: 'info',
      domain: pattern,
    });
    flashNotice(`Removed "${pattern}"`);
  };

  const handleMoveRule = (from: RuleListKind, pattern: string) => {
    const to: RuleListKind = from === 'block' ? 'allow' : 'block';
    const destList = to === 'block' ? settings.blockList : settings.allowList;
    if (destList.length >= MAX_RULES_PER_LIST && !destList.includes(pattern)) {
      flashNotice(`${to === 'block' ? 'Blocklist' : 'Allowlist'} is full (${MAX_RULES_PER_LIST} max)`);
      return;
    }
    const nextAllow =
      to === 'allow'
        ? Array.from(new Set([pattern, ...settings.allowList]))
        : settings.allowList.filter((d) => d !== pattern);
    const nextBlock =
      to === 'block'
        ? Array.from(new Set([pattern, ...settings.blockList]))
        : settings.blockList.filter((d) => d !== pattern);

    onUpdateLists(nextAllow, nextBlock, {
      type: 'rule_moved',
      title: `Moved rule to ${to === 'block' ? 'Blocklist' : 'Allowlist'}`,
      detail: `Pattern "${pattern}" moved from ${from === 'block' ? 'Blocklist' : 'Allowlist'}.`,
      severity: to === 'block' ? 'warn' : 'info',
      domain: pattern,
    });
    flashNotice(`Moved "${pattern}" to ${to === 'block' ? 'Blocklist' : 'Allowlist'}`);
  };

  const handleSaveEdit = () => {
    if (!editing) return;
    const check = validateDomainPattern(editing.value);
    if (!check.valid) {
      setEditError(check.error ?? 'Invalid pattern.');
      return;
    }
    const currentList = editing.list === 'block' ? settings.blockList : settings.allowList;
    if (check.normalized !== editing.original && currentList.includes(check.normalized)) {
      setEditError('That pattern already exists in this list.');
      return;
    }
    const updatedList = currentList.map((item) =>
      item === editing.original ? check.normalized : item
    );
    const otherList = (editing.list === 'block' ? settings.allowList : settings.blockList).filter(
      (d) => d !== check.normalized
    );

    onUpdateLists(
      editing.list === 'allow' ? updatedList : otherList,
      editing.list === 'block' ? updatedList : otherList,
      {
        type: 'rule_edited',
        title: `Updated ${editing.list === 'block' ? 'block' : 'allow'} rule`,
        detail: `Changed "${editing.original}" to "${check.normalized}".`,
        severity: 'info',
        domain: check.normalized,
      }
    );
    setEditing(null);
    setEditError(null);
    flashNotice(`Updated rule to "${check.normalized}"`);
  };

  const handleClearList = (list: RuleListKind) => {
    if (list === 'block') {
      if (settings.blockList.length === 0) return;
      onUpdateLists(settings.allowList, [], {
        type: 'rules_cleared',
        title: 'Cleared Blocklist rules',
        detail: `Removed ${settings.blockList.length} blocklist patterns.`,
        severity: 'warn',
      });
      flashNotice('Blocklist cleared');
    } else {
      if (settings.allowList.length === 0) return;
      onUpdateLists([], settings.blockList, {
        type: 'rules_cleared',
        title: 'Cleared Allowlist rules',
        detail: `Removed ${settings.allowList.length} allowlist patterns.`,
        severity: 'info',
      });
      flashNotice('Allowlist cleared');
    }
  };

  const handleBulkImport = () => {
    const tokens = importText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    const existing = importTarget === 'block' ? [...settings.blockList] : [...settings.allowList];
    const other = importTarget === 'block' ? [...settings.allowList] : [...settings.blockList];
    const added: string[] = [];
    let skipped = 0;

    for (const token of tokens) {
      if (existing.length >= MAX_RULES_PER_LIST) {
        skipped += 1;
        continue;
      }
      const check = validateDomainPattern(token);
      if (!check.valid || existing.includes(check.normalized)) {
        skipped += 1;
        continue;
      }
      existing.push(check.normalized);
      added.push(check.normalized);
    }

    const cleanedOther = other.filter((d) => !added.includes(d));
    if (added.length > 0) {
      onUpdateLists(
        importTarget === 'allow' ? existing : cleanedOther,
        importTarget === 'block' ? existing : cleanedOther,
        {
          type: 'rules_imported',
          title: `Imported ${added.length} ${importTarget === 'block' ? 'block' : 'allow'} rule${added.length === 1 ? '' : 's'}`,
          detail: `Bulk import added: ${added.slice(0, 5).join(', ')}${added.length > 5 ? '…' : ''}.`,
          severity: 'info',
        }
      );
    }

    setImportText('');
    setShowImport(false);
    flashNotice(`Imported ${added.length} rule${added.length === 1 ? '' : 's'}${skipped > 0 ? ` (${skipped} skipped)` : ''}`);
  };

  const handleExport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      blockList: settings.blockList,
      allowList: settings.allowList,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = 'linkguard-wildcard-rules.json';
    a.click();
    URL.revokeObjectURL(href);
  };

  const filterList = (items: string[]) => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const isWild = item.includes('*');
      if (typeFilter === 'wildcard' && !isWild) return false;
      if (typeFilter === 'exact' && isWild) return false;
      if (q && !item.toLowerCase().includes(q)) return false;
      return true;
    });
  };

  const filteredBlock = useMemo(() => filterList(settings.blockList), [settings.blockList, searchQuery, typeFilter]);
  const filteredAllow = useMemo(() => filterList(settings.allowList), [settings.allowList, searchQuery, typeFilter]);

  const testResult = useMemo(() => {
    if (!testInput.trim()) return null;
    const info = parseDomainInfo(testInput);
    const blockMatch = settings.blockList.find((p) =>
      matchesDomainPattern(p, info.decodedHostname, info.rootDomain)
    );
    const allowMatch = settings.allowList.find((p) =>
      matchesDomainPattern(p, info.decodedHostname, info.rootDomain)
    );
    return { info, blockMatch, allowMatch };
  }, [testInput, settings.blockList, settings.allowList]);

  const liveValidation = inputValue.trim() ? validateDomainPattern(inputValue) : null;

  const renderRuleList = (listKind: RuleListKind, items: string[], totalCount: number) => {
    const isBlock = listKind === 'block';
    const Icon = isBlock ? ShieldBan : ShieldCheck;
    const accentHeader = isBlock
      ? 'border-t-4 border-t-rose-500'
      : 'border-t-4 border-t-emerald-500';
    const wildcardCount = (isBlock ? settings.blockList : settings.allowList).filter((d) =>
      d.includes('*')
    ).length;

    const fillPct = Math.min(100, Math.round((totalCount / MAX_RULES_PER_LIST) * 100));

    return (
      <div
        className={`border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] ${accentHeader} flex flex-col transition-shadow duration-200 hover:shadow-[4px_4px_0px_#0F172A] dark:hover:shadow-[4px_4px_0px_#38BDF8]`}
      >
        <div className="px-4 pt-3 pb-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Icon className={`w-4 h-4 shrink-0 ${isBlock ? 'text-rose-500' : 'text-emerald-600'}`} />
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-950 dark:text-white">
                {isBlock ? 'Blocklist' : 'Allowlist'}
              </h3>
              <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                {totalCount}/{MAX_RULES_PER_LIST} · {wildcardCount} wildcard
              </span>
            </div>
            <button
              type="button"
              disabled={totalCount === 0}
              onClick={() => handleClearList(listKind)}
              className="lg-pressable font-mono text-[10px] font-bold uppercase text-slate-500 hover:text-rose-600 disabled:opacity-35 cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden" aria-hidden="true">
            <div
              className={`h-full transition-all duration-300 ease-out ${
                isBlock ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${fillPct}%` }}
            />
          </div>
        </div>

        <div className="min-h-[180px] max-h-[380px] overflow-y-auto lg-scroll">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-1">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {totalCount === 0
                  ? `No ${isBlock ? 'blocklist' : 'allowlist'} rules yet`
                  : 'No rules match your filter'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {totalCount === 0
                  ? isBlock
                    ? 'Add exact domains or wildcards like *.xyz or login-*.top.'
                    : 'Add trusted domains or wildcards like *.company.org.'
                  : 'Try clearing the search box or switching to All.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {items.map((pattern, idx) => {
                const isWild = pattern.includes('*');
                const isEditingThis =
                  editing?.list === listKind && editing.original === pattern;
                const stagger = idx < 6 ? `lg-enter lg-stagger-${idx + 1}` : '';

                return (
                  <li
                    key={pattern}
                    className={`${stagger} px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-sky-50/60 dark:hover:bg-slate-800/50 transition-all duration-150`}
                  >
                    {isEditingThis ? (
                      <div className="flex-1 flex flex-col gap-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editing.value}
                            onChange={(e) => {
                              setEditing({ ...editing, value: e.target.value });
                              setEditError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveEdit();
                              if (e.key === 'Escape') {
                                setEditing(null);
                                setEditError(null);
                              }
                            }}
                            autoFocus
                            className="flex-1 min-w-0 border border-indigo-500 bg-white dark:bg-slate-900 px-2 py-1 font-mono text-xs focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleSaveEdit}
                            className="p-1 bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
                            aria-label="Save rule"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(null);
                              setEditError(null);
                            }}
                            className="p-1 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                            aria-label="Cancel edit"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {editError && (
                          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                            {editError}
                          </span>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`border px-1.5 py-[1px] font-mono text-[9px] font-bold uppercase shrink-0 ${
                              isWild
                                ? 'border-indigo-300 bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-500/40'
                                : 'border-slate-300 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {isWild ? 'Wild' : 'Exact'}
                          </span>
                          <HighlightedPattern pattern={pattern} />
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditing({ list: listKind, original: pattern, value: pattern });
                              setEditError(null);
                            }}
                            title="Edit rule"
                            aria-label={`Edit ${pattern}`}
                            className="lg-pressable p-1 text-slate-400 hover:text-indigo-600 dark:hover:text-sky-400 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveRule(listKind, pattern)}
                            title={`Move to ${isBlock ? 'Allowlist' : 'Blocklist'}`}
                            aria-label={`Move ${pattern} to ${isBlock ? 'Allowlist' : 'Blocklist'}`}
                            className="lg-pressable p-1 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveRule(listKind, pattern)}
                            title="Delete rule"
                            aria-label={`Delete ${pattern}`}
                            className="lg-pressable p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <PixelAccentStrip height={6} />
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Sub-tab switcher: Domain Rules vs Custom Settings & Detection Lists */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-3">
        <div className="inline-flex border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 gap-0.5">
          <button
            type="button"
            onClick={() => setSectionTab('rules')}
            className={`lg-pressable inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer ${
              sectionTab === 'rules'
                ? 'bg-slate-950 text-white dark:bg-sky-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            <ShieldBan className="w-3.5 h-3.5" />
            Domain Rules ({settings.blockList.length + settings.allowList.length})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('custom')}
            className={`lg-pressable inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer ${
              sectionTab === 'custom'
                ? 'bg-slate-950 text-white dark:bg-sky-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            Custom Settings &amp; Lists
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenImportDefaults}
          className="lg-pressable lg-btn-shine inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Import Defaults
        </button>
      </div>

      {sectionTab === 'custom' ? (
        <CustomSettingsPanel
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          onOpenImportDefaults={onOpenImportDefaults}
          onResetAllBlank={onResetAllBlank}
          onExportFullConfig={onExportFullConfig}
          onImportFullConfigJson={onImportFullConfigJson}
        />
      ) : (
        <>
      {/* Top Composer + Live Tester Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Add Wildcard Rule Composer */}
        <section
          onPointerMove={handleSpotlightMove}
          className="lg-spotlight lg:col-span-7 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#6366F1] overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-slate-950 dark:text-white">
              Custom Wildcard Domain Rules
            </div>
            <span className="font-mono text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
              {isSignedIn ? 'Cloud Synced' : 'Saved Locally'}
            </span>
          </div>

          <div className="p-5 space-y-4">
            {/* List Target Toggle */}
            <div className="grid grid-cols-2 border border-slate-950 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => {
                  setTargetList('block');
                  setFormError(null);
                }}
                className={`py-2 px-3 font-mono text-xs font-bold uppercase inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  targetList === 'block'
                    ? 'bg-rose-500 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <ShieldBan className="w-3.5 h-3.5" />
                Add to Blocklist
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetList('allow');
                  setFormError(null);
                }}
                className={`py-2 px-3 font-mono text-xs font-bold uppercase inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  targetList === 'allow'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Add to Allowlist
              </button>
            </div>

            {/* Pattern Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddRule();
              }}
              className="space-y-2"
            >
              <div className="flex border border-slate-950 dark:border-slate-600">
                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => {
                    setInputValue(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={
                    targetList === 'block'
                      ? 'e.g. *.phishing-site.xyz or login-*.top'
                      : 'e.g. *.company.org or docs.github.com'
                  }
                  className="flex-1 min-w-0 bg-white dark:bg-slate-900 px-3.5 py-2.5 font-mono text-sm text-slate-950 dark:text-white placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className={`lg-pressable lg-btn-shine border-l border-slate-950 dark:border-slate-600 px-4 py-2.5 font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    targetList === 'block'
                      ? 'bg-rose-500 text-white hover:bg-rose-600'
                      : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  Add Rule
                </button>
              </div>

              {formError ? (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{formError}</p>
              ) : liveValidation?.valid ? (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Normalized as{' '}
                  <code className="font-mono font-bold text-slate-950 dark:text-white">
                    {liveValidation.normalized}
                  </code>{' '}
                  ({liveValidation.isWildcard ? 'wildcard pattern' : 'exact domain & subdomains'})
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Use <code className="font-mono font-bold">*</code> to match any characters. Example:{' '}
                  <code className="font-mono">*.example.com</code> matches both{' '}
                  <code className="font-mono">example.com</code> and{' '}
                  <code className="font-mono">login.example.com</code>.
                </p>
              )}
            </form>

            {/* Opt-in defaults callout instead of hardcoded static presets */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Starts empty for your own rules. Need starter patterns?
              </span>
              <button
                type="button"
                onClick={onOpenImportDefaults}
                className="lg-pressable inline-flex items-center gap-1 border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-indigo-700 dark:text-sky-300 hover:bg-indigo-100 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                Import Defaults
              </button>
            </div>

            {notice && (
              <div
                key={notice}
                className="lg-pop border border-emerald-500 bg-[#BEF264] px-3 py-1.5 font-mono text-[11px] font-bold text-slate-950 uppercase"
              >
                {notice}
              </div>
            )}
          </div>
          <PixelAccentStrip height={8} animated />
        </section>

        {/* Live Wildcard Pattern Tester */}
        <section
          onPointerMove={handleSpotlightMove}
          className="lg-spotlight lg:col-span-5 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#0EA5E9] overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 font-mono text-xs font-bold uppercase text-slate-950 dark:text-white">
            <TestTube2 className="w-4 h-4 text-sky-500" />
            Live Rule Tester
          </div>
          <div className="p-5 space-y-3.5">
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Test any URL or hostname to verify which rule matches immediately.
            </p>
            <input
              type="text"
              value={testInput}
              onChange={(e) => setTestInput(e.target.value)}
              placeholder="https://sub.example.xyz/login"
              className="w-full border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-xs focus:outline-none focus:border-sky-500"
            />
            {testResult && (
              <div
                key={`${testResult.info.decodedHostname}-${testResult.blockMatch ?? ''}-${testResult.allowMatch ?? ''}`}
                className={`lg-pop border p-3.5 space-y-1.5 transition-colors ${
                  testResult.blockMatch
                    ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/35'
                    : testResult.allowMatch
                    ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/35'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60'
                }`}
              >
                <div className="font-mono text-[10px] font-bold uppercase">
                  {testResult.blockMatch ? (
                    <span className="text-rose-700 dark:text-rose-300">
                      Blocked (Score forced to 100)
                    </span>
                  ) : testResult.allowMatch ? (
                    <span className="text-emerald-700 dark:text-emerald-300">
                      Allowed (Score forced to 0)
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      No custom rule matched
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-800 dark:text-slate-200 break-all">
                  Host:{' '}
                  <code className="font-mono font-bold">{testResult.info.decodedHostname}</code>
                </div>
                {(testResult.blockMatch || testResult.allowMatch) && (
                  <div className="text-xs text-slate-700 dark:text-slate-300">
                    Matched rule:{' '}
                    <code className="font-mono font-bold px-1 py-0.5 bg-white/80 dark:bg-slate-950/60 border border-slate-300 dark:border-slate-700">
                      {testResult.blockMatch ?? testResult.allowMatch}
                    </code>
                  </div>
                )}
              </div>
            )}
            <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Note: If a domain matches both lists, <strong>Blocklist</strong> takes priority.
            </div>
          </div>
          <PixelAccentStrip height={8} animated />
        </section>
      </div>

      {/* Filter, Search, Bulk Import & Export Bar */}
      <div className="border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search saved rules..."
              className="w-full border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 py-1.5 font-mono text-xs focus:outline-none focus:border-sky-500"
            />
          </div>

          <div className="inline-flex border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'wildcard', label: 'Wild *' },
                { id: 'exact', label: 'Exact' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTypeFilter(opt.id)}
                className={`px-2.5 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer transition-colors ${
                  typeFilter === opt.id
                    ? 'bg-slate-950 text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowImport((v) => !v)}
            className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-mono text-[11px] font-bold uppercase hover:border-indigo-500 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Bulk Import
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-mono text-[11px] font-bold uppercase hover:border-sky-500 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      {/* Collapsible Bulk Import Panel */}
      {showImport && (
        <div className="border border-indigo-400 dark:border-indigo-500/50 bg-indigo-50/60 dark:bg-indigo-950/30 p-4 space-y-3 lg-enter">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-mono text-xs font-bold uppercase text-indigo-800 dark:text-indigo-200">
              Bulk Import Patterns (comma or newline separated)
            </span>
            <select
              value={importTarget}
              onChange={(e) => setImportTarget(e.target.value as RuleListKind)}
              className="border border-indigo-300 dark:border-indigo-500/50 bg-white dark:bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold"
            >
              <option value="block">Import into Blocklist</option>
              <option value="allow">Import into Allowlist</option>
            </select>
          </div>
          <textarea
            rows={4}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={'*.scam-site.xyz\nlogin-*.top\n*.trusted-org.com'}
            className="w-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 font-mono text-xs focus:outline-none focus:border-indigo-500"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleBulkImport}
              className="lg-pressable lg-btn-shine bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer"
            >
              Import Rules
            </button>
          </div>
        </div>
      )}

      {/* Side-by-Side Blocklist & Allowlist Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {renderRuleList('block', filteredBlock, settings.blockList.length)}
        {renderRuleList('allow', filteredAllow, settings.allowList.length)}
      </div>
        </>
      )}
    </div>
  );
}
