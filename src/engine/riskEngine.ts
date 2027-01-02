import {
  CheckCardData,
  CheckStatus,
  CustomBrandRule,
  DEFAULT_SETTINGS,
  DomainInfo,
  LinkGuardSettings,
  PageScanReport,
  RdapInfo,
  RiskAssessment,
  RiskLevel,
  RiskSignal,
  RuntimeEvent,
  Sensitivity,
  VirusTotalResult,
} from '../types/linkguard';
import {
  checkBrandImpersonation,
  decodePunycodeHostname,
  extractDomainParts,
  findHomographChars,
} from './brands';

export const RISKY_TLDS = new Set([
  'xyz',
  'top',
  'zip',
  'mov',
  'click',
  'loan',
  'gq',
  'tk',
  'ml',
  'cf',
  'ga',
  'work',
  'support',
  'buzz',
  'rest',
  'quest',
  'icu',
  'cyou',
  'cfd',
  'sbs',
  'surf',
  'bar',
  'cam',
  'monster',
]);

export const RISKY_EXTENSIONS = [
  '.exe',
  '.msi',
  '.apk',
  '.bat',
  '.ps1',
  '.vbs',
  '.scr',
  '.hta',
  '.cmd',
  '.jar',
  '.pif',
  '.com',
  '.reg',
  '.iso',
];

export const BENIGN_MEDIA_OR_DOC_EXTENSIONS = [
  '.mp4',
  '.mkv',
  '.avi',
  '.mov',
  '.mp3',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.jpg',
  '.jpeg',
  '.png',
  '.zip',
  '.txt',
  '.srt',
];

export const SCAREWARE_PHRASES = [
  'pc is infected',
  'computer is infected',
  'virus detected',
  'your device is infected',
  'account suspended',
  'account has been suspended',
  'verify kyc immediately',
  'verify your identity immediately',
  'urgent action required',
  'unauthorized login attempt',
  'windows defender alert',
  'call microsoft support',
  'claim your prize',
  'your wallet is compromised',
  'human verification required',
  'press win + r',
  'ctrl + v',
  'update your browser to watch',
  'install codec to play',
  'bank account locked',
  'final warning',
];

const HIGH_PRIV_OAUTH_SCOPES = [
  'mail.readwrite',
  'mail.read',
  'mail.send',
  'files.readwrite.all',
  'sites.readwrite.all',
  'directory.readwrite.all',
  'user.readwrite.all',
  'offline_access',
  'gmail.modify',
  'gmail.send',
  'https://mail.google.com',
  'drive.full',
  'rolemanagement.readwrite',
  'app.readwrite.all',
];

export interface OAuthInspectionResult {
  flagged: boolean;
  severity: 'warn' | 'high';
  title: string;
  detail: string;
  evidence?: string;
  scoreImpact: number;
}

export function inspectOAuthPhishing(
  rawUrl: string,
  rootDomain: string,
  activeRiskyTlds: Set<string> = RISKY_TLDS,
  isOfficialBrand = false
): OAuthInspectionResult | null {
  let parsed: URL;
  try {
    parsed = new URL(/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
  } catch {
    return null;
  }

  const pathname = parsed.pathname.toLowerCase();
  const params = parsed.searchParams;
  const hasOAuthPath = /\/(oauth2?|authorize|consent|login\/device|devicecode|device)\b/i.test(pathname);
  const hasOAuthParams =
    (params.has('client_id') && (params.has('redirect_uri') || params.has('scope') || params.has('response_type'))) ||
    params.has('user_code') ||
    params.has('device_code');

  if (!hasOAuthPath && !hasOAuthParams) return null;

  const scopeRaw = `${params.get('scope') ?? ''} ${params.get('scopes') ?? ''}`.toLowerCase();
  const matchedScopes = HIGH_PRIV_OAUTH_SCOPES.filter((s) => scopeRaw.includes(s));
  const redirectRaw = params.get('redirect_uri') ?? '';
  let redirectMismatchHost: string | null = null;
  let redirectIsRisky = false;

  if (redirectRaw) {
    try {
      const rUrl = new URL(redirectRaw);
      const isLocal = rUrl.hostname === 'localhost' || rUrl.hostname === '127.0.0.1';
      const { rootDomain: rRoot, tld: rTld, isIpAddress: rIsIp } = extractDomainParts(rUrl.hostname);
      if (!isLocal && rRoot && rootDomain && rRoot !== rootDomain) {
        redirectMismatchHost = rRoot;
      }
      if (!isLocal && (rUrl.protocol === 'http:' || rIsIp || (rTld && activeRiskyTlds.has(rTld)))) {
        redirectIsRisky = true;
      }
    } catch {
      redirectMismatchHost = redirectRaw.slice(0, 48);
      redirectIsRisky = true;
    }
  }

  const isDeviceCodeFlow =
    params.has('user_code') ||
    params.has('device_code') ||
    /\/(devicecode|login\/device|device)\b/i.test(pathname);

  if (isDeviceCodeFlow && !isOfficialBrand) {
    return {
      flagged: true,
      severity: 'high',
      title: 'Suspicious OAuth device-code sign-in page',
      detail: `Page mimics a device-code authorization flow on unofficial domain "${rootDomain}". Attackers use these links to hijack cloud tokens.`,
      evidence: params.get('user_code') ? `user_code=${params.get('user_code')?.slice(0, 16)}` : parsed.pathname.slice(0, 40),
      scoreImpact: 42,
    };
  }

  if (matchedScopes.length > 0 && (redirectMismatchHost || redirectIsRisky)) {
    return {
      flagged: true,
      severity: 'high',
      title: 'High-privilege OAuth consent hijack risk',
      detail: `Requests sensitive scope${matchedScopes.length === 1 ? '' : 's'} (${matchedScopes.slice(0, 3).join(', ')}) while redirecting to "${redirectMismatchHost ?? 'an unencrypted/risky target'}".`,
      evidence: `${matchedScopes.slice(0, 2).join(', ')} → ${redirectMismatchHost ?? 'risky redirect'}`,
      scoreImpact: 48,
    };
  }

  if (matchedScopes.length >= 2 && !isOfficialBrand) {
    return {
      flagged: true,
      severity: 'high',
      title: 'Broad OAuth permissions requested on third-party host',
      detail: `Unverified OAuth flow asks for high-privilege scopes (${matchedScopes.slice(0, 3).join(', ')}).`,
      evidence: matchedScopes.slice(0, 3).join(', '),
      scoreImpact: 34,
    };
  }

  if (redirectMismatchHost && redirectIsRisky) {
    return {
      flagged: true,
      severity: 'high',
      title: 'OAuth redirect points to risky host',
      detail: `Authorization callback redirects to "${redirectMismatchHost}" over an unencrypted, IP, or high-abuse domain.`,
      evidence: redirectMismatchHost,
      scoreImpact: 38,
    };
  }

  if (matchedScopes.length > 0 && !isOfficialBrand) {
    return {
      flagged: true,
      severity: 'warn',
      title: 'Elevated OAuth permission requested',
      detail: `Requests sensitive scope (${matchedScopes[0]}). Verify you trust "${rootDomain}" before granting access.`,
      evidence: matchedScopes[0],
      scoreImpact: 22,
    };
  }

  return null;
}

export function sanitizeExternalUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export interface DomainPatternValidation {
  valid: boolean;
  normalized: string;
  isWildcard: boolean;
  error?: string;
}

export function validateDomainPattern(entry: string): DomainPatternValidation {
  const raw = entry.trim().toLowerCase();
  if (!raw) {
    return { valid: false, normalized: '', isWildcard: false, error: 'Enter a domain or wildcard pattern.' };
  }

  // Strip protocol, path, query, hash, and port while preserving wildcard characters
  let cleaned = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  cleaned = cleaned.split(/[/?#]/)[0] ?? '';
  cleaned = cleaned.replace(/:\d+$/, '');
  cleaned = cleaned.replace(/\.$/, '');

  // Collapse repeated wildcards like **.example.com -> *.example.com
  cleaned = cleaned.replace(/\*+/g, '*');

  if (!cleaned) {
    return { valid: false, normalized: '', isWildcard: false, error: 'Enter a valid domain name.' };
  }

  if (cleaned.length > 120) {
    return { valid: false, normalized: '', isWildcard: cleaned.includes('*'), error: 'Pattern must be 120 characters or fewer.' };
  }

  if (/\s/.test(cleaned)) {
    return { valid: false, normalized: '', isWildcard: cleaned.includes('*'), error: 'Patterns cannot contain spaces.' };
  }

  const isWildcard = cleaned.includes('*');

  if (!/^[a-z0-9.*-]+$/.test(cleaned)) {
    return {
      valid: false,
      normalized: '',
      isWildcard,
      error: 'Use only letters, numbers, dots, hyphens, and * wildcards.',
    };
  }

  if (cleaned.includes('..') || cleaned.startsWith('.') || cleaned.endsWith('.')) {
    return {
      valid: false,
      normalized: '',
      isWildcard,
      error: 'Check leading, trailing, or consecutive dots.',
    };
  }

  const labels = cleaned.split('.');
  if (labels.some((l) => !l || l.startsWith('-') || l.endsWith('-'))) {
    return {
      valid: false,
      normalized: '',
      isWildcard,
      error: 'Labels cannot start or end with a hyphen.',
    };
  }
  const hasLiteralChar = cleaned.replace(/[.*-]/g, '').length >= 2;
  if (!hasLiteralChar) {
    return {
      valid: false,
      normalized: '',
      isWildcard,
      error: 'Pattern is too broad (must include at least 2 letters or digits).',
    };
  }

  if (isWildcard) {
    if (labels.length < 2) {
      return {
        valid: false,
        normalized: '',
        isWildcard,
        error: 'Include a dot or TLD, e.g. *.example.com or *.xyz.',
      };
    }
    if (labels.every((l) => l === '*')) {
      return {
        valid: false,
        normalized: '',
        isWildcard,
        error: 'Wildcard cannot match every domain on the web.',
      };
    }
    return { valid: true, normalized: cleaned, isWildcard: true };
  }

  if (labels.length < 2) {
    return {
      valid: false,
      normalized: '',
      isWildcard: false,
      error: 'Include a TLD such as example.com or *.xyz.',
    };
  }

  const { rootDomain } = extractDomainParts(cleaned);
  return { valid: true, normalized: rootDomain || cleaned, isWildcard: false };
}

export function normalizeDomainEntry(entry: string): string {
  const result = validateDomainPattern(entry);
  if (result.valid) return result.normalized;
  const trimmed = entry.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed.includes('*')) {
    return trimmed
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
      .split(/[/?#]/)[0]
      .replace(/:\d+$/, '')
      .replace(/\*+/g, '*')
      .slice(0, 120);
  }
  try {
    const withProto = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    const { rootDomain } = extractDomainParts(u.hostname);
    return rootDomain || u.hostname;
  } catch {
    return trimmed.replace(/^www\./, '').split('/')[0].slice(0, 120);
  }
}

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

export function matchesDomainPattern(
  pattern: string,
  hostname: string,
  rootDomain?: string
): boolean {
  const p = pattern.trim().toLowerCase();
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  const root = (rootDomain ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (!p || !host) return false;

  // Exact match (no wildcard)
  if (!p.includes('*')) {
    return host === p || root === p || host.endsWith(`.${p}`);
  }

  // Ergonomic "*.example.com" rule matches both subdomains and apex "example.com"
  if (p.startsWith('*.')) {
    const suffix = p.slice(2);
    if (suffix && !suffix.includes('*')) {
      return host === suffix || root === suffix || host.endsWith(`.${suffix}`);
    }
  }

  const regexStr = `^${escapeRegexLiteral(p).replace(/\*/g, '.*')}$`;
  let re: RegExp;
  try {
    re = new RegExp(regexStr, 'i');
  } catch {
    return false;
  }

  return re.test(host) || (root ? re.test(root) : false);
}

export function parseDomainInfo(
  rawUrl: string,
  customBrands: CustomBrandRule[] = [],
  includeBuiltIn = true
): DomainInfo {
  let normalizedInput = rawUrl.trim();
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(normalizedInput)) {
    normalizedInput = `https://${normalizedInput}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalizedInput);
  } catch {
    return {
      rawUrl,
      protocol: 'https:',
      hostname: rawUrl,
      decodedHostname: rawUrl,
      subdomain: '',
      rootDomain: rawUrl,
      tld: '',
      hasUserinfoAt: rawUrl.includes('@'),
      isPunycode: rawUrl.includes('xn--'),
      isIpAddress: false,
      homographChars: findHomographChars(rawUrl),
    };
  }

  const hasUserinfoAt = Boolean(parsed.username || parsed.password || /\/\/[^/?#]*@/.test(normalizedInput));
  const userinfoPrefix = parsed.username
    ? `${parsed.username}${parsed.password ? ':•••' : ''}`
    : undefined;

  const hostname = parsed.hostname.toLowerCase();
  const { decoded, isPunycode } = decodePunycodeHostname(hostname);
  const { subdomain, rootDomain, tld, isIpAddress } = extractDomainParts(decoded);
  const homographChars = findHomographChars(decoded);

  const brandCheck = checkBrandImpersonation(
    decoded,
    subdomain,
    rootDomain,
    homographChars.length > 0,
    customBrands,
    includeBuiltIn
  );

  return {
    rawUrl: parsed.href,
    protocol: parsed.protocol,
    hostname,
    decodedHostname: decoded,
    subdomain,
    rootDomain,
    tld,
    hasUserinfoAt,
    userinfoPrefix,
    isPunycode,
    isIpAddress,
    homographChars,
    matchedBrand: brandCheck.matchedBrand,
    brandMatchType: brandCheck.matchType,
    editDistance: brandCheck.editDistance,
  };
}

export function inspectDownloadFilename(
  filename: string,
  customRiskyExtensions: string[] = [],
  includeBuiltIn = true
): {
  isRisky: boolean;
  isDoubleExtension: boolean;
  matchedExtension?: string;
  lureExtension?: string;
  reason?: string;
} {
  const base = filename.split(/[/\\]/).pop()?.trim().toLowerCase() ?? '';
  if (!base) {
    return { isRisky: false, isDoubleExtension: false };
  }

  // Strip trailing whitespace/dots often used to disguise extensions
  const cleaned = base.replace(/[\s.]+$/, '');
  const parts = cleaned.split('.');
  if (parts.length < 2) {
    return { isRisky: false, isDoubleExtension: false };
  }

  const finalExt = `.${parts[parts.length - 1]}`;
  const prevExt = parts.length >= 3 ? `.${parts[parts.length - 2]}` : '';
  const activeRiskyExts = includeBuiltIn
    ? Array.from(new Set([...RISKY_EXTENSIONS, ...customRiskyExtensions]))
    : customRiskyExtensions;
  const isRiskyExt = activeRiskyExts.includes(finalExt);

  if (isRiskyExt && BENIGN_MEDIA_OR_DOC_EXTENSIONS.includes(prevExt)) {
    return {
      isRisky: true,
      isDoubleExtension: true,
      matchedExtension: finalExt,
      lureExtension: prevExt,
      reason: `Disguised double extension (${prevExt}${finalExt}) detected in "${base}".`,
    };
  }

  if (isRiskyExt) {
    return {
      isRisky: true,
      isDoubleExtension: false,
      matchedExtension: finalExt,
      reason: `Executable or script file (${finalExt}) downloaded from browser.`,
    };
  }

  return { isRisky: false, isDoubleExtension: false };
}

function sensitivityFactor(sensitivity: Sensitivity): number {
  if (sensitivity === 'strict') return 1.2;
  if (sensitivity === 'relaxed') return 0.8;
  return 1.0;
}

export function getRiskLevel(score: number, cautionThreshold = 30, highRiskThreshold = 70): RiskLevel {
  if (score >= highRiskThreshold) return 'high';
  if (score >= cautionThreshold) return 'caution';
  return 'safe';
}

export function getRiskLabel(level: RiskLevel): string {
  if (level === 'high') return 'High Risk Detected';
  if (level === 'caution') return 'Proceed with Caution';
  return 'Safe to Browse';
}

function worstStatus(statuses: CheckStatus[]): CheckStatus {
  if (statuses.includes('fail')) return 'fail';
  if (statuses.includes('warn')) return 'warn';
  if (statuses.includes('pending')) return 'pending';
  if (statuses.includes('info')) return 'info';
  return 'pass';
}

export interface EvaluateInput {
  url: string;
  settings?: Partial<LinkGuardSettings>;
  rdap?: RdapInfo;
  pageReport?: PageScanReport;
  runtimeEvents?: RuntimeEvent[];
  virusTotal?: VirusTotalResult;
}

export function evaluateRisk(input: EvaluateInput): RiskAssessment {
  const settings: LinkGuardSettings = { ...DEFAULT_SETTINGS, ...(input.settings ?? {}) };
  const includeBuiltIn =
    input.settings?.useBuiltInDetectors !== undefined
      ? input.settings.useBuiltInDetectors
      : true;
  const cautionThreshold = Math.max(10, Math.min(80, settings.cautionThreshold ?? 30));
  const highRiskThreshold = Math.max(cautionThreshold + 10, Math.min(100, settings.highRiskThreshold ?? 70));
  const activeRiskyTlds = includeBuiltIn
    ? new Set([...RISKY_TLDS, ...(settings.customRiskyTlds ?? []).map((t) => t.toLowerCase().replace(/^\.+/, ''))])
    : new Set((settings.customRiskyTlds ?? []).map((t) => t.toLowerCase().replace(/^\.+/, '')));
  const domainInfo = parseDomainInfo(input.url, settings.customBrands ?? [], includeBuiltIn);
  const root = domainInfo.rootDomain.toLowerCase();
  const signals: RiskSignal[] = [];
  const now = Date.now();
  const factor = sensitivityFactor(settings.sensitivity);

  // Override checks: Allow / Block lists (supports exact & wildcard patterns)
  const matchedAllowRule = settings.allowList.find((d) =>
    matchesDomainPattern(d, domainInfo.decodedHostname, root)
  );
  const matchedBlockRule = settings.blockList.find((d) =>
    matchesDomainPattern(d, domainInfo.decodedHostname, root)
  );
  const isAllowListed = Boolean(matchedAllowRule);
  const isBlockListed = Boolean(matchedBlockRule);

  // ── Layer 1: URL & Domain Guard ─────────────────────────────────────────
  if (domainInfo.hasUserinfoAt) {
    signals.push({
      id: 'url-userinfo-at',
      layer: 1,
      category: 'url',
      title: 'Deceptive "@" authority trick',
      detail: `Everything before "@" (${domainInfo.userinfoPrefix ?? 'fake-host'}) is ignored by the browser. The real destination is ${domainInfo.rootDomain}.`,
      scoreImpact: Math.round(58 * factor),
      severity: 'high',
      timestamp: now,
      evidence: domainInfo.rawUrl,
    });
  }

  if (domainInfo.isPunycode || domainInfo.homographChars.length > 0) {
    const uniqueScripts = Array.from(new Set(domainInfo.homographChars.map((c) => c.script)));
    const charSummary = domainInfo.homographChars
      .slice(0, 4)
      .map((c) => `"${c.char}" (${c.script} ${c.codePoint} → looks like "${c.looksLike}")`)
      .join(', ');

    signals.push({
      id: 'url-homograph',
      layer: 1,
      category: 'url',
      title: domainInfo.isPunycode
        ? 'Punycode lookalike hostname detected'
        : 'Mixed Unicode homograph characters',
      detail: domainInfo.homographChars.length > 0
        ? `Encoded hostname ${domainInfo.hostname} decodes to "${domainInfo.decodedHostname}". Deceptive characters: ${charSummary}.`
        : `Hostname uses internationalized Punycode encoding (${uniqueScripts.join(', ') || 'IDN'}) — verify carefully.`,
      scoreImpact: Math.round((domainInfo.brandMatchType === 'homograph' ? 76 : 52) * factor),
      severity: 'high',
      timestamp: now,
      evidence: `${domainInfo.hostname} → ${domainInfo.decodedHostname}`,
    });
  }

  if (domainInfo.brandMatchType === 'subdomain_spoof' && domainInfo.matchedBrand) {
    signals.push({
      id: 'url-subdomain-spoof',
      layer: 1,
      category: 'url',
      title: `Subdomain impersonating ${domainInfo.matchedBrand}`,
      detail: `The subdomain uses "${domainInfo.matchedBrand}" to disguise the real root domain: ${domainInfo.rootDomain}.`,
      scoreImpact: Math.round(54 * factor),
      severity: 'high',
      timestamp: now,
      evidence: `${domainInfo.subdomain}.${domainInfo.rootDomain}`,
    });
  } else if (domainInfo.brandMatchType === 'typosquat' && domainInfo.matchedBrand) {
    signals.push({
      id: 'url-typosquat',
      layer: 1,
      category: 'url',
      title: `Possible ${domainInfo.matchedBrand} typosquat`,
      detail:
        domainInfo.editDistance === 0
          ? `"${domainInfo.rootDomain}" reuses the ${domainInfo.matchedBrand} name on an unofficial domain extension.`
          : `"${domainInfo.rootDomain}" differs from ${domainInfo.matchedBrand} by only ${domainInfo.editDistance} character edit${domainInfo.editDistance === 1 ? '' : 's'}.`,
      scoreImpact: Math.round(48 * factor),
      severity: 'high',
      timestamp: now,
      evidence: domainInfo.rootDomain,
    });
  } else if (domainInfo.brandMatchType === 'combosquat' && domainInfo.matchedBrand) {
    signals.push({
      id: 'url-combosquat',
      layer: 1,
      category: 'url',
      title: `Combosquatting ${domainInfo.matchedBrand}`,
      detail: `"${domainInfo.rootDomain}" pairs the ${domainInfo.matchedBrand} brand name with extra keywords on an unofficial domain.`,
      scoreImpact: Math.round(44 * factor),
      severity: 'high',
      timestamp: now,
      evidence: domainInfo.rootDomain,
    });
  }

  if (domainInfo.isIpAddress) {
    signals.push({
      id: 'url-ip-host',
      layer: 1,
      category: 'url',
      title: 'Direct IP address hostname',
      detail: `This page is served directly from IP ${domainInfo.hostname} rather than a registered domain name.`,
      scoreImpact: Math.round(28 * factor),
      severity: 'warn',
      timestamp: now,
      evidence: domainInfo.hostname,
    });
  }

  if (domainInfo.tld && activeRiskyTlds.has(domainInfo.tld)) {
    signals.push({
      id: 'url-risky-tld',
      layer: 1,
      category: 'url',
      title: `Higher-abuse domain extension (.${domainInfo.tld})`,
      detail: `The .${domainInfo.tld} TLD appears more often in spam and phishing campaigns. Treated as a soft hint unless combined with other signals.`,
      scoreImpact: Math.round(10 * factor),
      severity: 'info',
      timestamp: now,
      evidence: `.${domainInfo.tld}`,
    });
  }

  if (domainInfo.protocol === 'http:' && !domainInfo.isIpAddress) {
    signals.push({
      id: 'url-insecure-http',
      layer: 1,
      category: 'url',
      title: 'Unencrypted HTTP connection',
      detail: 'Traffic between your browser and this site is not encrypted with HTTPS.',
      scoreImpact: Math.round(14 * factor),
      severity: 'warn',
      timestamp: now,
    });
  }

  const hyphenCount = (domainInfo.rootDomain.split('.')[0]?.match(/-/g) ?? []).length;
  if (hyphenCount >= 2 && domainInfo.brandMatchType !== 'official') {
    signals.push({
      id: 'url-excessive-hyphens',
      layer: 1,
      category: 'url',
      title: 'Multiple hyphens in root domain',
      detail: `Domain "${domainInfo.rootDomain}" contains ${hyphenCount} hyphens, a common pattern in disposable phishing domains.`,
      scoreImpact: Math.round(10 * factor),
      severity: 'info',
      timestamp: now,
    });
  }

  const oauthRisk = inspectOAuthPhishing(
    domainInfo.rawUrl,
    domainInfo.rootDomain,
    activeRiskyTlds,
    domainInfo.brandMatchType === 'official'
  );
  if (oauthRisk) {
    signals.push({
      id: 'url-oauth-risk',
      layer: 1,
      category: 'url',
      title: oauthRisk.title,
      detail: oauthRisk.detail,
      scoreImpact: Math.round(oauthRisk.scoreImpact * factor),
      severity: oauthRisk.severity,
      timestamp: now,
      evidence: oauthRisk.evidence,
    });
  }

  // ── Layer 1b: RDAP Domain Age ───────────────────────────────────────────
  if (input.rdap?.status === 'ok' && typeof input.rdap.ageDays === 'number') {
    if (input.rdap.ageDays < 30) {
      signals.push({
        id: 'rdap-very-new',
        layer: 1,
        category: 'rdap',
        title: `Newly registered domain (${input.rdap.ageDays} days old)`,
        detail: `Registered ${input.rdap.registeredAt?.slice(0, 10) ?? 'recently'}${input.rdap.registrar ? ` via ${input.rdap.registrar}` : ''}. Attackers frequently spin up disposable domains under 30 days old.`,
        scoreImpact: Math.round(30 * factor),
        severity: 'high',
        timestamp: input.rdap.checkedAt,
        evidence: `${input.rdap.ageDays}d old`,
      });
    } else if (input.rdap.ageDays < 180) {
      signals.push({
        id: 'rdap-young',
        layer: 1,
        category: 'rdap',
        title: `Young domain (${input.rdap.ageDays} days old)`,
        detail: `Registered within the past 6 months${input.rdap.registrar ? ` via ${input.rdap.registrar}` : ''}.`,
        scoreImpact: Math.round(12 * factor),
        severity: 'warn',
        timestamp: input.rdap.checkedAt,
        evidence: `${input.rdap.ageDays}d old`,
      });
    }
  }

  // ── Layer 2: Live Page & Piracy Trap Guard ──────────────────────────────
  const page = input.pageReport;
  const isUntrustedDomain =
    domainInfo.brandMatchType !== 'official' &&
    (signals.some((s) => s.layer === 1 && s.severity !== 'info') ||
      (input.rdap?.ageDays !== undefined && input.rdap.ageDays < 60));

  if (page) {
    const sensitiveFieldCount = page.passwordFieldCount + page.otpFieldCount + page.cardFieldCount;
    if (sensitiveFieldCount > 0 && isUntrustedDomain) {
      const parts: string[] = [];
      if (page.passwordFieldCount > 0) parts.push(`${page.passwordFieldCount} password`);
      if (page.otpFieldCount > 0) parts.push(`${page.otpFieldCount} OTP/2FA`);
      if (page.cardFieldCount > 0) parts.push(`${page.cardFieldCount} card`);
      signals.push({
        id: 'form-sensitive-untrusted',
        layer: 2,
        category: 'form',
        title: 'Sensitive credential fields on flagged domain',
        detail: `Detected ${parts.join(', ')} input field${sensitiveFieldCount === 1 ? '' : 's'} on an untrusted or newly registered site.`,
        scoreImpact: Math.round(32 * factor),
        severity: 'high',
        timestamp: page.scannedAt,
        evidence: parts.join(' · '),
      });
    }

    if (page.crossDomainForms.length > 0) {
      const highRiskForm = page.crossDomainForms.find((f) => f.hasSensitiveInput);
      signals.push({
        id: 'form-cross-domain',
        layer: 2,
        category: 'form',
        title: highRiskForm
          ? 'Cross-domain credential form hijacking'
          : 'Form submits to external domain',
        detail: `A form sends user input to "${(highRiskForm ?? page.crossDomainForms[0]).actionRootDomain}" instead of "${domainInfo.rootDomain}".`,
        scoreImpact: Math.round((highRiskForm ? 42 : 18) * factor),
        severity: highRiskForm ? 'high' : 'warn',
        timestamp: page.scannedAt,
        evidence: (highRiskForm ?? page.crossDomainForms[0]).actionRootDomain,
      });
    }

    if (page.titleBrandMismatch) {
      signals.push({
        id: 'trap-title-mismatch',
        layer: 2,
        category: 'trap',
        title: `Page title impersonates ${page.titleBrandMismatch.claimedBrand}`,
        detail: `The page title references "${page.titleBrandMismatch.claimedBrand}" while hosted on "${page.titleBrandMismatch.actualRootDomain}".`,
        scoreImpact: Math.round(34 * factor),
        severity: 'high',
        timestamp: page.scannedAt,
        evidence: page.title.slice(0, 72),
      });
    }

    if (page.scarewareMatches.length > 0) {
      const strongLure = page.scarewareMatches.some((p) =>
        /pc is infected|computer is infected|virus detected|windows defender alert|press win \+ r|install codec to play|wallet is compromised/i.test(
          p
        )
      );
      const isHigh = page.scarewareMatches.length >= 2 || strongLure;
      signals.push({
        id: 'trap-scareware',
        layer: 2,
        category: 'trap',
        title: isHigh
          ? 'Scareware or urgent lure language detected'
          : 'Potentially urgent account phrase found',
        detail: `Matched phrase${page.scarewareMatches.length === 1 ? '' : 's'}: ${page.scarewareMatches.slice(0, 3).map((m) => `"${m}"`).join(', ')}.`,
        scoreImpact: Math.round(
          (isHigh ? Math.min(36, 18 + page.scarewareMatches.length * 8) : 12) * factor
        ),
        severity: isHigh ? 'high' : 'warn',
        timestamp: page.scannedAt,
        evidence: page.scarewareMatches.slice(0, 3).join(', '),
      });
    }

    if (page.clickjackOverlays.length > 0) {
      const topOverlay = page.clickjackOverlays[0];
      signals.push({
        id: 'trap-clickjack',
        layer: 2,
        category: 'trap',
        title: topOverlay.neutralized
          ? 'Invisible clickjacking overlay neutralized'
          : 'Invisible clickjacking overlay detected',
        detail: `Found ${page.clickjackOverlays.length} transparent fixed/absolute overlay${page.clickjackOverlays.length === 1 ? '' : 's'} (up to ${Math.round(topOverlay.widthPct)}%×${Math.round(topOverlay.heightPct)}% viewport, z-index ${topOverlay.zIndex}).`,
        scoreImpact: Math.round(28 * factor),
        severity: 'high',
        timestamp: page.scannedAt,
        evidence: `z-index ${topOverlay.zIndex} · opacity ${topOverlay.opacity}`,
      });
    }

    if (page.bitbAlerts && page.bitbAlerts.length > 0) {
      const topBitb = page.bitbAlerts[0];
      signals.push({
        id: 'trap-bitb',
        layer: 2,
        category: 'trap',
        title: topBitb.claimedBrand
          ? `Fake ${topBitb.claimedBrand} popup window (BitB)`
          : 'Fake browser login popup detected (BitB)',
        detail: topBitb.reason,
        scoreImpact: Math.round(48 * factor),
        severity: 'high',
        timestamp: page.scannedAt,
        evidence: topBitb.fakeUrl,
      });
    }
  }

  // ── Layer 3: Delayed-Attack, Downloads & VirusTotal ─────────────────────
  const events = input.runtimeEvents ?? [];
  const doubleExtEvent = events.find((e) => e.type === 'download_double_ext');
  const riskyDlEvent = events.find((e) => e.type === 'download_risky');
  const clipEvent = events.find((e) => e.type === 'clipboard_hijack');
  const notifEvent = events.find((e) => e.type === 'notification_prompt');

  if (doubleExtEvent) {
    signals.push({
      id: 'runtime-double-ext',
      layer: 3,
      category: 'runtime',
      title: 'Double-extension download intercepted',
      detail: doubleExtEvent.detail,
      scoreImpact: Math.round(40 * factor),
      severity: 'high',
      timestamp: doubleExtEvent.timestamp,
      evidence: doubleExtEvent.evidence,
    });
  } else if (riskyDlEvent) {
    signals.push({
      id: 'runtime-risky-dl',
      layer: 3,
      category: 'runtime',
      title: 'Risky executable download flagged',
      detail: riskyDlEvent.detail,
      scoreImpact: Math.round(22 * factor),
      severity: 'warn',
      timestamp: riskyDlEvent.timestamp,
      evidence: riskyDlEvent.evidence,
    });
  }

  if (clipEvent) {
    signals.push({
      id: 'runtime-clipboard',
      layer: 3,
      category: 'runtime',
      title: 'Silent clipboard write attempt caught',
      detail: clipEvent.detail,
      scoreImpact: Math.round(35 * factor),
      severity: 'high',
      timestamp: clipEvent.timestamp,
      evidence: clipEvent.evidence,
    });
  }

  if (notifEvent) {
    signals.push({
      id: 'runtime-notification',
      layer: 3,
      category: 'runtime',
      title: 'Aggressive notification permission prompt',
      detail: notifEvent.detail,
      scoreImpact: Math.round(16 * factor),
      severity: 'warn',
      timestamp: notifEvent.timestamp,
    });
  }

  if (input.virusTotal && !input.virusTotal.error) {
    if (input.virusTotal.malicious > 0) {
      signals.push({
        id: 'vt-malicious',
        layer: 3,
        category: 'runtime',
        title: `VirusTotal flagged by ${input.virusTotal.malicious} engine${input.virusTotal.malicious === 1 ? '' : 's'}`,
        detail: `${input.virusTotal.malicious} malicious · ${input.virusTotal.suspicious} suspicious · ${input.virusTotal.harmless} clean.`,
        scoreImpact: Math.min(80, 45 + input.virusTotal.malicious * 6),
        severity: 'high',
        timestamp: input.virusTotal.checkedAt,
        evidence: `${input.virusTotal.malicious} malicious`,
      });
    } else if (input.virusTotal.suspicious > 0) {
      signals.push({
        id: 'vt-suspicious',
        layer: 3,
        category: 'runtime',
        title: `VirusTotal marked suspicious (${input.virusTotal.suspicious})`,
        detail: `${input.virusTotal.suspicious} engines flagged suspicious behavior.`,
        scoreImpact: 24,
        severity: 'warn',
        timestamp: input.virusTotal.checkedAt,
      });
    }
  }

  // Final score calculation with local Allow/Block overrides
  let score = signals.reduce((sum, s) => sum + s.scoreImpact, 0);
  if (
    domainInfo.brandMatchType === 'official' &&
    !page?.crossDomainForms.some((f) => f.hasSensitiveInput) &&
    !(page?.bitbAlerts && page.bitbAlerts.length > 0) &&
    oauthRisk?.severity !== 'high' &&
    !doubleExtEvent &&
    !clipEvent
  ) {
    score = Math.min(score, 12);
  }
  score = Math.max(0, Math.min(100, Math.round(score)));

  let overrideStatus: RiskAssessment['overrideStatus'] = null;
  if (isBlockListed && matchedBlockRule) {
    score = 100;
    overrideStatus = 'blocklisted';
    signals.unshift({
      id: 'override-blocked',
      layer: 1,
      category: 'url',
      title: matchedBlockRule.includes('*')
        ? `Blocked by wildcard rule "${matchedBlockRule}"`
        : 'Blocked by your personal Block List',
      detail: `${domainInfo.decodedHostname} matched rule "${matchedBlockRule}" in your Block List.`,
      scoreImpact: 100,
      severity: 'high',
      timestamp: now,
      evidence: matchedBlockRule,
    });
  } else if (isAllowListed && matchedAllowRule) {
    // Allowlist silences heuristic/reputation noise, NOT active high-confidence threats
    const CRITICAL_IDS = new Set([
      'form-cross-domain',
      'trap-bitb',
      'url-oauth-risk',
      'runtime-double-ext',
      'runtime-clipboard',
      'vt-malicious',
    ]);
    const criticalActiveSignals = signals.filter(
      (s) => CRITICAL_IDS.has(s.id) && s.severity === 'high'
    );
    overrideStatus = 'allowlisted';

    if (criticalActiveSignals.length > 0) {
      const criticalScore = criticalActiveSignals.reduce((sum, s) => sum + s.scoreImpact, 0);
      score = Math.max(0, Math.min(100, Math.round(criticalScore)));
      signals.unshift({
        id: 'override-allowed',
        layer: 1,
        category: 'url',
        title: `Allow List "${matchedAllowRule}" matched — critical alert kept`,
        detail: `${domainInfo.decodedHostname} is on your Allow List, so heuristic warnings are muted, but ${criticalActiveSignals.length} critical active threat signal${criticalActiveSignals.length === 1 ? ' remains' : 's remain'} visible.`,
        scoreImpact: 0,
        severity: 'warn',
        timestamp: now,
        evidence: matchedAllowRule,
      });
    } else {
      score = 0;
      signals.unshift({
        id: 'override-allowed',
        layer: 1,
        category: 'url',
        title: matchedAllowRule.includes('*')
          ? `Trusted by wildcard rule "${matchedAllowRule}"`
          : 'Trusted in your personal Allow List',
        detail: `${domainInfo.decodedHostname} matched rule "${matchedAllowRule}" in your Allow List. Heuristic alerts are muted (active hijack & malware checks stay on).`,
        scoreImpact: 0,
        severity: 'info',
        timestamp: now,
        evidence: matchedAllowRule,
      });
    }
  }

  const level = getRiskLevel(score, cautionThreshold, highRiskThreshold);
  const label =
    isAllowListed && score < cautionThreshold
      ? 'Trusted by You'
      : isAllowListed
      ? 'Trusted Host · Active Threat'
      : isBlockListed
      ? 'Blocked by You'
      : getRiskLabel(level);

  // Build 5 structured check cards
  const urlSignals = signals.filter((s) => s.category === 'url' && s.id !== 'override-allowed');
  const urlCard: CheckCardData = {
    id: 'url',
    title: 'URL & Homograph Check',
    layer: 1,
    status: isAllowListed
      ? 'pass'
      : urlSignals.some((s) => s.severity === 'high')
      ? 'fail'
      : urlSignals.some((s) => s.severity === 'warn')
      ? 'warn'
      : 'pass',
    summary: isAllowListed
      ? 'Explicitly trusted in your Allow List'
      : urlSignals.length === 0
      ? domainInfo.brandMatchType === 'official'
        ? `Verified official ${domainInfo.matchedBrand} domain`
        : 'No spoofing or deceptive encoding found'
      : urlSignals[0].title,
    details:
      urlSignals.length === 0
        ? [
            `Real root domain: ${domainInfo.rootDomain}`,
            domainInfo.subdomain ? `Subdomain: ${domainInfo.subdomain}` : 'No deceptive subdomain nesting',
            domainInfo.isPunycode ? 'Punycode encoding checked' : 'Pure ASCII hostname (no homograph characters)',
          ]
        : urlSignals.map((s) => `${s.title} — ${s.detail}`),
    highlights: domainInfo.homographChars.map((c) => `${c.char} (${c.script}) → ${c.looksLike}`),
  };

  const rdapSignals = signals.filter((s) => s.category === 'rdap');
  const rdapCard: CheckCardData = {
    id: 'rdap',
    title: 'Domain Age (RDAP)',
    layer: 1,
    status: !input.rdap
      ? 'pending'
      : input.rdap.status === 'skipped'
      ? 'info'
      : input.rdap.status === 'unavailable'
      ? 'info'
      : rdapSignals.some((s) => s.severity === 'high')
      ? 'fail'
      : rdapSignals.some((s) => s.severity === 'warn')
      ? 'warn'
      : 'pass',
    summary: !input.rdap
      ? 'Checking registration date...'
      : input.rdap.status === 'ok' && typeof input.rdap.ageDays === 'number'
      ? input.rdap.ageDays >= 365
        ? `Established (${(input.rdap.ageDays / 365).toFixed(1)} years old)`
        : `${input.rdap.ageDays} days old`
      : 'Registration record unavailable',
    details:
      input.rdap?.status === 'ok'
        ? [
            `Registered: ${input.rdap.registeredAt?.slice(0, 10) ?? 'Unknown'}`,
            `Age: ${input.rdap.ageDays ?? 'Unknown'} days`,
            input.rdap.registrar ? `Registrar: ${input.rdap.registrar}` : 'Registrar not disclosed by RDAP',
          ]
        : [
            input.rdap?.status === 'skipped'
              ? 'RDAP lookup is disabled in Settings.'
              : 'Registry did not return a public creation date for this TLD.',
          ],
  };

  const formSignals = signals.filter((s) => s.category === 'form');
  const formCard: CheckCardData = {
    id: 'form',
    title: 'Login / Form Safety',
    layer: 2,
    status: !page
      ? 'pending'
      : formSignals.some((s) => s.severity === 'high')
      ? 'fail'
      : formSignals.some((s) => s.severity === 'warn')
      ? 'warn'
      : 'pass',
    summary: !page
      ? 'Waiting for page DOM scan'
      : formSignals.length > 0
      ? formSignals[0].title
      : page.passwordFieldCount + page.otpFieldCount + page.cardFieldCount > 0
      ? 'Sensitive inputs verified on trusted origin'
      : 'No risky forms or credential harvesters',
    details: page
      ? formSignals.length > 0
        ? formSignals.map((s) => `${s.title} — ${s.detail}`)
        : [
            `Password inputs: ${page.passwordFieldCount}`,
            `OTP/2FA inputs: ${page.otpFieldCount}`,
            `Card inputs: ${page.cardFieldCount}`,
            `Cross-domain form targets: ${page.crossDomainForms.length}`,
          ]
      : ['Layer 2 content script inspects password, OTP, credit card, and form action targets as the page settles.'],
  };

  const trapSignals = signals.filter((s) => s.category === 'trap');
  const trapCard: CheckCardData = {
    id: 'trap',
    title: 'Clickjack & Piracy Traps',
    layer: 2,
    status: !page
      ? 'pending'
      : trapSignals.some((s) => s.severity === 'high')
      ? 'fail'
      : trapSignals.some((s) => s.severity === 'warn')
      ? 'warn'
      : 'pass',
    summary: !page
      ? 'Waiting for DOM trap inspection'
      : trapSignals.length > 0
      ? trapSignals[0].title
      : 'No invisible overlays or scareware found',
    details: page
      ? trapSignals.length > 0
        ? trapSignals.map((s) => `${s.title} — ${s.detail}`)
        : [
            `Page title matches domain context`,
            `Scareware phrase hits: 0`,
            `Invisible full-viewport overlays: 0`,
          ]
      : ['Watches dynamic DOM mutations for fake play/download overlays, title spoofing, and scareware phrases.'],
  };

  const runtimeSignals = signals.filter((s) => s.category === 'runtime');
  const runtimeCard: CheckCardData = {
    id: 'runtime',
    title: 'Download & Permission Guard',
    layer: 3,
    status: worstStatus(
      runtimeSignals.length > 0
        ? runtimeSignals.map((s) => (s.severity === 'high' ? 'fail' : s.severity === 'warn' ? 'warn' : 'info'))
        : ['pass']
    ),
    summary:
      runtimeSignals.length > 0
        ? runtimeSignals[0].title
        : 'No dangerous downloads or hijacks caught',
    details:
      runtimeSignals.length > 0
        ? runtimeSignals.map((s) => `${s.title} — ${s.detail}`)
        : [
            'Monitors double-extension files (e.g. movie.mp4.exe)',
            'Watches Notification.requestPermission() spam',
            'Blocks silent navigator.clipboard.writeText() swaps',
          ],
  };

  return {
    url: domainInfo.rawUrl,
    rootDomain: domainInfo.rootDomain,
    score,
    level,
    label,
    domainInfo,
    rdap: input.rdap,
    pageReport: input.pageReport,
    virusTotal: input.virusTotal,
    signals: signals.sort((a, b) => b.scoreImpact - a.scoreImpact),
    checks: [urlCard, rdapCard, formCard, trapCard, runtimeCard],
    overrideStatus,
    evaluatedAt: now,
  };
}
