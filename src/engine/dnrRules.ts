import { validateDomainPattern } from './riskEngine';

export interface DnrRuleCondition {
  urlFilter?: string;
  regexFilter?: string;
  isUrlFilterCaseSensitive?: boolean;
  resourceTypes: string[];
}

export interface DnrRule {
  id: number;
  priority: number;
  action: {
    type: 'redirect' | 'allow' | 'block';
    redirect?: { extensionPath?: string; url?: string };
  };
  condition: DnrRuleCondition;
}

const MAX_DNR_RULES = 50;
// Chrome declarativeNetRequest enforces a 2KB limit on each regexFilter string (RE2 syntax).
const MAX_REGEX_FILTER_LENGTH = 512;

function escapeRe2Literal(text: string): string {
  return text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compiles a single LinkGuard domain or wildcard pattern into a valid Chrome MV3
 * declarativeNetRequest rule condition (mutually exclusive urlFilter OR regexFilter).
 *
 * Supported patterns:
 * - Exact domain:      "evil.com"           -> urlFilter: "||evil.com^"
 * - Subdomain wildcard:"*.domain.com"       -> urlFilter: "||domain.com^" (apex + all subdomains)
 * - Multi leading "*": "*.*.domain.com"     -> urlFilter: "||domain.com^"
 * - TLD wildcard:      "*.xyz"              -> regexFilter: "^https?://([^/?#:]+\\.)+xyz([:/?#]|$)"
 * - Partial / infix:   "login-*.xyz"        -> regexFilter: "^https?://([^/?#:]+\\.)?login-[a-z0-9-]*\\.xyz([:/?#]|$)"
 */
export function buildDnrCondition(rawPattern: string): DnrRuleCondition | null {
  const validation = validateDomainPattern(rawPattern);
  if (!validation.valid || !validation.normalized) return null;

  const clean = validation.normalized;

  // 1. Exact domain (no wildcard)
  if (!clean.includes('*')) {
    return {
      urlFilter: `||${clean}^`,
      isUrlFilterCaseSensitive: false,
      resourceTypes: ['main_frame'],
    };
  }

  // 2. Leading wildcard prefix(es): "*.domain.com", "*.*.domain.com", "*.xyz"
  let stripped = clean;
  while (stripped.startsWith('*.')) {
    stripped = stripped.slice(2);
  }
  if (stripped && !stripped.includes('*')) {
    // If the remaining suffix has a dot (e.g. "domain.com", "co.uk" edge guarded by >= 2 labels):
    // DNR's "||domain.com^" matches domain.com and all subdomains natively.
    if (stripped.includes('.')) {
      return {
        urlFilter: `||${stripped}^`,
        isUrlFilterCaseSensitive: false,
        resourceTypes: ['main_frame'],
      };
    }

    // Single-label TLD wildcard (e.g. "*.xyz"): must use RE2 regexFilter so it matches
    // "foo.xyz" and "a.b.xyz" without accidentally matching "xyz.com" or "/path/xyz".
    const tldRegex = `^https?://([^/?#:]+\\.)+${escapeRe2Literal(stripped)}([:/?#]|$)`;
    if (tldRegex.length > MAX_REGEX_FILTER_LENGTH) return null;
    return {
      regexFilter: tldRegex,
      isUrlFilterCaseSensitive: false,
      resourceTypes: ['main_frame'],
    };
  }

  // 3. General wildcard patterns (e.g. "login-*.xyz", "*-bank.com", "pay.*.example.com", "*scam*.top")
  // Compile label-by-label so "*" matches host characters safely and never crosses "/", "?", or "#".
  const labelRegexes = clean.split('.').map((label) => {
    if (label === '*') return '[a-z0-9-]+';
    return escapeRe2Literal(label).replace(/\*/g, '[a-z0-9-]*');
  });

  // Allow optional arbitrary subdomains before the compiled host pattern
  const hostBody = labelRegexes.join('\\.');
  const regexFilter = `^https?://([^/?#:]+\\.)?${hostBody}([:/?#]|$)`;
  if (regexFilter.length > MAX_REGEX_FILTER_LENGTH) return null;

  // Sanity-check pattern compiles cleanly as a standard regex
  try {
    new RegExp(regexFilter, 'i');
  } catch {
    return null;
  }

  return {
    regexFilter,
    isUrlFilterCaseSensitive: false,
    resourceTypes: ['main_frame'],
  };
}

/**
 * Generates Chrome MV3 declarativeNetRequest dynamic rules for the user's Block List
 * (priority 1 redirects to the warning interstitial), deduplicating normalized entries.
 */
export function compileBlockListDnrRules(blockList: string[], startId = 1000): DnrRule[] {
  const seen = new Set<string>();
  const rules: DnrRule[] = [];

  for (const raw of blockList) {
    if (rules.length >= MAX_DNR_RULES) break;
    const validation = validateDomainPattern(raw);
    if (!validation.valid || !validation.normalized) continue;
    if (seen.has(validation.normalized)) continue;

    const condition = buildDnrCondition(validation.normalized);
    if (!condition) continue;

    seen.add(validation.normalized);
    rules.push({
      id: startId + rules.length,
      priority: 1,
      action: {
        type: 'redirect',
        redirect: {
          extensionPath: `/src/warning/warning.html?domain=${encodeURIComponent(
            validation.normalized
          )}&reason=blocklist`,
        },
      },
      condition,
    });
  }

  return rules;
}
