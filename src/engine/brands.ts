import { HomographCharInfo } from '../types/linkguard';

export interface BrandEntry {
  name: string;
  keywords: string[];
  officialDomains: string[];
}

export const TARGET_BRANDS: BrandEntry[] = [
  {
    name: 'Amazon',
    keywords: ['amazon', 'amzn', 'primevideo'],
    officialDomains: [
      'amazon.com',
      'amazon.co.uk',
      'amazon.in',
      'amazon.de',
      'amazon.ca',
      'amazon.fr',
      'amazon.co.jp',
      'amazon.com.au',
      'aws.amazon.com',
      'primevideo.com',
    ],
  },
  {
    name: 'Google',
    keywords: ['google', 'gmail', 'gdrive', 'youtube'],
    officialDomains: ['google.com', 'google.co.uk', 'google.co.in', 'gmail.com', 'youtube.com', 'accounts.google.com'],
  },
  {
    name: 'Apple',
    keywords: ['apple', 'icloud', 'itunes', 'appstore'],
    officialDomains: ['apple.com', 'icloud.com', 'appleid.apple.com', 'itunes.com'],
  },
  {
    name: 'Microsoft',
    keywords: ['microsoft', 'office365', 'outlook', 'onedrive', 'sharepoint'],
    officialDomains: ['microsoft.com', 'live.com', 'outlook.com', 'office.com', 'microsoftonline.com', 'azure.com'],
  },
  {
    name: 'PayPal',
    keywords: ['paypal', 'ppal'],
    officialDomains: ['paypal.com', 'paypalobjects.com'],
  },
  {
    name: 'Netflix',
    keywords: ['netflix', 'nflx'],
    officialDomains: ['netflix.com'],
  },
  {
    name: 'Meta / Facebook',
    keywords: ['facebook', 'messenger'],
    officialDomains: ['facebook.com', 'fb.com', 'meta.com', 'messenger.com'],
  },
  {
    name: 'Instagram',
    keywords: ['instagram'],
    officialDomains: ['instagram.com'],
  },
  {
    name: 'WhatsApp',
    keywords: ['whatsapp'],
    officialDomains: ['whatsapp.com', 'web.whatsapp.com'],
  },
  {
    name: 'Chase Bank',
    keywords: ['chase', 'jpmorgan'],
    officialDomains: ['chase.com', 'jpmorganchase.com'],
  },
  {
    name: 'Bank of America',
    keywords: ['bankofamerica', 'bofa'],
    officialDomains: ['bankofamerica.com', 'bofa.com'],
  },
  {
    name: 'Wells Fargo',
    keywords: ['wellsfargo'],
    officialDomains: ['wellsfargo.com'],
  },
  {
    name: 'Citibank',
    keywords: ['citibank'],
    officialDomains: ['citi.com', 'citibank.com'],
  },
  {
    name: 'HSBC',
    keywords: ['hsbc'],
    officialDomains: ['hsbc.com', 'hsbc.co.uk'],
  },
  {
    name: 'HDFC Bank',
    keywords: ['hdfcbank', 'hdfc'],
    officialDomains: ['hdfcbank.com'],
  },
  {
    name: 'ICICI Bank',
    keywords: ['icicibank', 'icici'],
    officialDomains: ['icicibank.com'],
  },
  {
    name: 'State Bank of India',
    keywords: ['onlinesbi', 'sbicard'],
    officialDomains: ['onlinesbi.sbi', 'sbi.co.in', 'sbicard.com'],
  },
  {
    name: 'Stripe',
    keywords: ['stripe'],
    officialDomains: ['stripe.com'],
  },
  {
    name: 'Coinbase',
    keywords: ['coinbase'],
    officialDomains: ['coinbase.com'],
  },
  {
    name: 'Binance',
    keywords: ['binance'],
    officialDomains: ['binance.com', 'binance.us'],
  },
  {
    name: 'MetaMask',
    keywords: ['metamask'],
    officialDomains: ['metamask.io'],
  },
  {
    name: 'GitHub',
    keywords: ['github'],
    officialDomains: ['github.com', 'github.io'],
  },
  {
    name: 'LinkedIn',
    keywords: ['linkedin'],
    officialDomains: ['linkedin.com'],
  },
  {
    name: 'Dropbox',
    keywords: ['dropbox'],
    officialDomains: ['dropbox.com'],
  },
  {
    name: 'Adobe',
    keywords: ['adobe', 'acrobat'],
    officialDomains: ['adobe.com'],
  },
  {
    name: 'Steam',
    keywords: ['steamcommunity', 'steampowered'],
    officialDomains: ['steampowered.com', 'steamcommunity.com'],
  },
  {
    name: 'Discord',
    keywords: ['discord', 'discordapp'],
    officialDomains: ['discord.com', 'discordapp.com', 'discord.gg'],
  },
  {
    name: 'FedEx',
    keywords: ['fedex'],
    officialDomains: ['fedex.com'],
  },
  {
    name: 'DHL',
    keywords: ['dhl'],
    officialDomains: ['dhl.com'],
  },
  {
    name: 'USPS',
    keywords: ['usps'],
    officialDomains: ['usps.com'],
  },
  {
    name: 'Spotify',
    keywords: ['spotify'],
    officialDomains: ['spotify.com'],
  },
  {
    name: 'Slack',
    keywords: ['slack'],
    officialDomains: ['slack.com'],
  },
  {
    name: 'Zoom',
    keywords: ['zoomus'],
    officialDomains: ['zoom.us', 'zoom.com'],
  },
  {
    name: 'Shopify',
    keywords: ['shopify'],
    officialDomains: ['shopify.com', 'myshopify.com'],
  },
  {
    name: 'eBay',
    keywords: ['ebay'],
    officialDomains: ['ebay.com', 'ebay.co.uk'],
  },
  {
    name: 'Walmart',
    keywords: ['walmart'],
    officialDomains: ['walmart.com'],
  },
  {
    name: 'Airbnb',
    keywords: ['airbnb'],
    officialDomains: ['airbnb.com'],
  },
  {
    name: 'Booking.com',
    keywords: ['booking'],
    officialDomains: ['booking.com'],
  },
];

// Multi-part public suffixes commonly abused in subdomain spoofing
const MULTI_PART_TLDS = new Set([
  'co.uk',
  'org.uk',
  'gov.uk',
  'ac.uk',
  'co.in',
  'net.in',
  'org.in',
  'gov.in',
  'com.au',
  'net.au',
  'org.au',
  'co.jp',
  'ne.jp',
  'or.jp',
  'com.br',
  'com.mx',
  'com.sg',
  'com.hk',
  'com.cn',
  'com.tr',
  'co.nz',
  'co.za',
  'co.kr',
  'co.id',
  'com.ar',
  'eu.org',
  'uk.com',
]);

// Visual homoglyph mapping from non-Latin scripts to closest ASCII character
const CONFUSABLE_MAP: Record<string, { looksLike: string; script: string }> = {
  // Cyrillic
  '\u0430': { looksLike: 'a', script: 'Cyrillic' },
  '\u0410': { looksLike: 'A', script: 'Cyrillic' },
  '\u0435': { looksLike: 'e', script: 'Cyrillic' },
  '\u0415': { looksLike: 'E', script: 'Cyrillic' },
  '\u043E': { looksLike: 'o', script: 'Cyrillic' },
  '\u041E': { looksLike: 'O', script: 'Cyrillic' },
  '\u0440': { looksLike: 'p', script: 'Cyrillic' },
  '\u0420': { looksLike: 'P', script: 'Cyrillic' },
  '\u0441': { looksLike: 'c', script: 'Cyrillic' },
  '\u0421': { looksLike: 'C', script: 'Cyrillic' },
  '\u0443': { looksLike: 'y', script: 'Cyrillic' },
  '\u0423': { looksLike: 'Y', script: 'Cyrillic' },
  '\u0445': { looksLike: 'x', script: 'Cyrillic' },
  '\u0425': { looksLike: 'X', script: 'Cyrillic' },
  '\u0456': { looksLike: 'i', script: 'Cyrillic' },
  '\u0406': { looksLike: 'I', script: 'Cyrillic' },
  '\u0455': { looksLike: 's', script: 'Cyrillic' },
  '\u0458': { looksLike: 'j', script: 'Cyrillic' },
  '\u043A': { looksLike: 'k', script: 'Cyrillic' },
  '\u043C': { looksLike: 'm', script: 'Cyrillic' },
  '\u0442': { looksLike: 't', script: 'Cyrillic' },
  '\u0432': { looksLike: 'b', script: 'Cyrillic' },
  '\u043D': { looksLike: 'h', script: 'Cyrillic' },
  '\u04CF': { looksLike: 'l', script: 'Cyrillic' },
  '\u0501': { looksLike: 'd', script: 'Cyrillic' },
  '\u051B': { looksLike: 'q', script: 'Cyrillic' },
  // Greek
  '\u03B1': { looksLike: 'a', script: 'Greek' },
  '\u03BF': { looksLike: 'o', script: 'Greek' },
  '\u039F': { looksLike: 'O', script: 'Greek' },
  '\u0391': { looksLike: 'A', script: 'Greek' },
  '\u0392': { looksLike: 'B', script: 'Greek' },
  '\u0395': { looksLike: 'E', script: 'Greek' },
  '\u0397': { looksLike: 'H', script: 'Greek' },
  '\u0399': { looksLike: 'I', script: 'Greek' },
  '\u039A': { looksLike: 'K', script: 'Greek' },
  '\u039C': { looksLike: 'M', script: 'Greek' },
  '\u039D': { looksLike: 'N', script: 'Greek' },
  '\u03A1': { looksLike: 'P', script: 'Greek' },
  '\u03A4': { looksLike: 'T', script: 'Greek' },
  '\u03A7': { looksLike: 'X', script: 'Greek' },
  '\u03BD': { looksLike: 'v', script: 'Greek' },
  '\u03C1': { looksLike: 'p', script: 'Greek' },
  '\u03B5': { looksLike: 'e', script: 'Greek' },
  '\u03B9': { looksLike: 'i', script: 'Greek' },
  '\u03BA': { looksLike: 'k', script: 'Greek' },
  // Latin Extended lookalikes
  '\u0131': { looksLike: 'i', script: 'Latin-Ext' },
  '\u0251': { looksLike: 'a', script: 'Latin-Ext' },
  '\u0261': { looksLike: 'g', script: 'Latin-Ext' },
  '\u01C0': { looksLike: 'l', script: 'Latin-Ext' },
  '\u0142': { looksLike: 'l', script: 'Latin-Ext' },
  '\u00E0': { looksLike: 'a', script: 'Latin-Ext' },
  '\u00E1': { looksLike: 'a', script: 'Latin-Ext' },
  '\u00E9': { looksLike: 'e', script: 'Latin-Ext' },
  '\u00F3': { looksLike: 'o', script: 'Latin-Ext' },
  // Armenian
  '\u0570': { looksLike: 'h', script: 'Armenian' },
  '\u0578': { looksLike: 'n', script: 'Armenian' },
  '\u057D': { looksLike: 'u', script: 'Armenian' },
  '\u0581': { looksLike: 'g', script: 'Armenian' },
  '\u0585': { looksLike: 'o', script: 'Armenian' },
};

// RFC 3492 Punycode decoder (pure TypeScript, zero dependencies)
function decodePunycodeBasic(encoded: string): string {
  const base = 36;
  const tMin = 1;
  const tMax = 26;
  const skew = 38;
  const damp = 700;
  const initialBias = 72;
  const initialN = 0x80;

  let n = initialN;
  let i = 0;
  let bias = initialBias;
  const output: number[] = [];

  const basicEnd = encoded.lastIndexOf('-');
  if (basicEnd > 0) {
    for (let j = 0; j < basicEnd; j++) {
      output.push(encoded.charCodeAt(j));
    }
  }

  let index = basicEnd > 0 ? basicEnd + 1 : 0;
  const len = encoded.length;

  const digitToBasic = (code: number): number => {
    if (code >= 48 && code <= 57) return code - 22; // 0-9 -> 26-35
    if (code >= 65 && code <= 90) return code - 65; // A-Z -> 0-25
    if (code >= 97 && code <= 122) return code - 97; // a-z -> 0-25
    return base;
  };

  const adapt = (delta: number, numPoints: number, firstTime: boolean): number => {
    let d = firstTime ? Math.floor(delta / damp) : delta >> 1;
    d += Math.floor(d / numPoints);
    let k = 0;
    while (d > ((base - tMin) * tMax) >> 1) {
      d = Math.floor(d / (base - tMin));
      k += base;
    }
    return k + Math.floor(((base - tMin + 1) * d) / (d + skew));
  };

  while (index < len) {
    const oldi = i;
    let w = 1;
    for (let k = base; ; k += base) {
      if (index >= len) return encoded;
      const digit = digitToBasic(encoded.charCodeAt(index++));
      if (digit >= base) return encoded;
      i += digit * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    const out = output.length + 1;
    bias = adapt(i - oldi, out, oldi === 0);
    n += Math.floor(i / out);
    i %= out;
    output.splice(i++, 0, n);
  }

  try {
    return String.fromCodePoint(...output);
  } catch {
    return encoded;
  }
}

export function decodePunycodeHostname(hostname: string): {
  decoded: string;
  isPunycode: boolean;
} {
  const labels = hostname.toLowerCase().split('.');
  let isPunycode = false;
  const decodedLabels = labels.map((label) => {
    if (label.startsWith('xn--')) {
      isPunycode = true;
      const payload = label.slice(4);
      return decodePunycodeBasic(payload);
    }
    return label;
  });
  return {
    decoded: decodedLabels.join('.'),
    isPunycode,
  };
}

export function detectScript(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  if (code <= 0x007f) return 'ASCII';
  if (CONFUSABLE_MAP[char]) return CONFUSABLE_MAP[char].script;
  if (code >= 0x0400 && code <= 0x04ff) return 'Cyrillic';
  if (code >= 0x0370 && code <= 0x03ff) return 'Greek';
  if (code >= 0x0530 && code <= 0x058f) return 'Armenian';
  if (code >= 0x0590 && code <= 0x05ff) return 'Hebrew';
  if (code >= 0x0600 && code <= 0x06ff) return 'Arabic';
  if (code >= 0x4e00 && code <= 0x9fff) return 'CJK';
  if (code >= 0x00c0 && code <= 0x024f) return 'Latin-Ext';
  return 'Unicode';
}

export function findHomographChars(hostname: string): HomographCharInfo[] {
  const findings: HomographCharInfo[] = [];
  const chars = Array.from(hostname);
  chars.forEach((char, index) => {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x007f) return;
    const mapped = CONFUSABLE_MAP[char];
    findings.push({
      index,
      char,
      codePoint: `U+${code.toString(16).toUpperCase().padStart(4, '0')}`,
      script: mapped ? mapped.script : detectScript(char),
      looksLike: mapped ? mapped.looksLike : char,
    });
  });
  return findings;
}

export function toConfusableSkeleton(input: string): string {
  return Array.from(input.toLowerCase())
    .map((ch) => {
      if (CONFUSABLE_MAP[ch]) return CONFUSABLE_MAP[ch].looksLike.toLowerCase();
      // Common ASCII visual substitutions
      return ch;
    })
    .join('')
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')
    .replace(/0/g, 'o')
    .replace(/1/g, 'l');
}

export function extractDomainParts(hostname: string): {
  subdomain: string;
  rootDomain: string;
  tld: string;
  isIpAddress: boolean;
} {
  const clean = hostname.toLowerCase().replace(/\.$/, '');
  const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
  const ipv6Regex = /^\[?[0-9a-f:]+\]?$/i;

  if (ipv4Regex.test(clean) || (clean.includes(':') && ipv6Regex.test(clean))) {
    return {
      subdomain: '',
      rootDomain: clean,
      tld: '',
      isIpAddress: true,
    };
  }

  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 1) {
    return {
      subdomain: '',
      rootDomain: clean,
      tld: '',
      isIpAddress: false,
    };
  }

  const lastTwo = parts.slice(-2).join('.');
  if (parts.length >= 3 && MULTI_PART_TLDS.has(lastTwo)) {
    return {
      subdomain: parts.slice(0, -3).join('.'),
      rootDomain: parts.slice(-3).join('.'),
      tld: lastTwo,
      isIpAddress: false,
    };
  }

  return {
    subdomain: parts.slice(0, -2).join('.'),
    rootDomain: parts.slice(-2).join('.'),
    tld: parts[parts.length - 1],
    isIpAddress: false,
  };
}

export function levenshteinDistance(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (s.length === 0) return t.length;
  if (t.length === 0) return s.length;

  const prev = new Array<number>(t.length + 1);
  const curr = new Array<number>(t.length + 1);

  for (let j = 0; j <= t.length; j++) prev[j] = j;

  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j];
  }
  return prev[t.length];
}

export function isOfficialBrandDomain(rootDomain: string, brand: BrandEntry): boolean {
  const normalized = rootDomain.toLowerCase();
  return brand.officialDomains.some(
    (d) => normalized === d.toLowerCase() || normalized.endsWith(`.${d.toLowerCase()}`)
  );
}

export function isAnyOfficialDomain(rootDomain: string): BrandEntry | undefined {
  return TARGET_BRANDS.find((brand) => isOfficialBrandDomain(rootDomain, brand));
}

export interface BrandCheckResult {
  matchedBrand?: string;
  matchType?: 'official' | 'typosquat' | 'combosquat' | 'subdomain_spoof' | 'homograph';
  editDistance?: number;
  explanation?: string;
}

export function checkBrandImpersonation(
  decodedHostname: string,
  subdomain: string,
  rootDomain: string,
  hasHomograph: boolean,
  customBrands: BrandEntry[] = [],
  includeBuiltIn = true
): BrandCheckResult {
  const activeBrands = includeBuiltIn ? [...customBrands, ...TARGET_BRANDS] : [...customBrands];
  const official = activeBrands.find((brand) => isOfficialBrandDomain(rootDomain, brand));
  if (official && !hasHomograph) {
    return { matchedBrand: official.name, matchType: 'official' };
  }

  const rootParts = rootDomain.split('.');
  const sld = rootParts[0] ?? '';
  const skeletonSld = toConfusableSkeleton(sld);
  const skeletonSub = toConfusableSkeleton(subdomain);
  const lowerSub = subdomain.toLowerCase();

  // 1. Homograph impersonation of a known brand (e.g., аpple.com -> apple)
  if (hasHomograph) {
    for (const brand of activeBrands) {
      for (const kw of brand.keywords) {
        if (kw.length < 4) continue;
        if (skeletonSld === kw || levenshteinDistance(skeletonSld, kw) <= 1) {
          return {
            matchedBrand: brand.name,
            matchType: 'homograph',
            editDistance: levenshteinDistance(skeletonSld, kw),
            explanation: `Uses lookalike Unicode characters to mimic "${brand.name}" (${brand.officialDomains[0]}).`,
          };
        }
      }
    }
  }

  // 2. Subdomain spoofing (e.g., amazon.com.secure-login.xyz)
  if (subdomain) {
    for (const brand of activeBrands) {
      if (isOfficialBrandDomain(rootDomain, brand)) continue;
      for (const officialDomain of brand.officialDomains) {
        if (
          lowerSub.includes(officialDomain) ||
          skeletonSub.includes(officialDomain)
        ) {
          return {
            matchedBrand: brand.name,
            matchType: 'subdomain_spoof',
            explanation: `Embeds "${officialDomain}" inside the subdomain while the real site is "${rootDomain}".`,
          };
        }
      }
    }
  }

  // 3. Typosquatting via Levenshtein distance (1-2 edits) on the root SLD
  for (const brand of activeBrands) {
    if (isOfficialBrandDomain(rootDomain, brand)) continue;
    for (const kw of brand.keywords) {
      if (kw.length < 4) continue;
      const dist = levenshteinDistance(sld.replace(/-/g, ''), kw);
      const skeletonDist = levenshteinDistance(skeletonSld.replace(/-/g, ''), kw);
      const bestDist = Math.min(dist, skeletonDist);

      if (bestDist === 0 && !isOfficialBrandDomain(rootDomain, brand)) {
        // Same SLD on different TLD (e.g. paypal.xyz or amazon.support)
        return {
          matchedBrand: brand.name,
          matchType: 'typosquat',
          editDistance: 0,
          explanation: `Uses the exact brand name "${kw}" on an unofficial root domain "${rootDomain}".`,
        };
      }
      const maxEdits = kw.length >= 6 ? 2 : 1;
      if (bestDist >= 1 && bestDist <= maxEdits) {
        // Avoid matching completely different common short words on established domains
        if (Math.abs(sld.length - kw.length) <= 2) {
          return {
            matchedBrand: brand.name,
            matchType: 'typosquat',
            editDistance: bestDist,
            explanation: `"${rootDomain}" is ${bestDist} character edit${bestDist === 1 ? '' : 's'} away from "${brand.name}" (${brand.officialDomains[0]}).`,
          };
        }
      }
    }
  }

  // 4. Combosquatting (brand keyword + suspicious action words on unofficial domain)
  const lureWords = [
    'login',
    'signin',
    'sign-in',
    'verify',
    'secure',
    'account',
    'update',
    'billing',
    'support',
    'help',
    'kyc',
    'wallet',
    'claim',
    'reward',
    'auth',
    'portal',
    'banking',
    'security',
    'reset',
    'unlock',
    'confirm',
    'recover',
  ];
  const combinedHost = `${skeletonSub}.${skeletonSld}`;

  for (const brand of activeBrands) {
    if (isOfficialBrandDomain(rootDomain, brand)) continue;
    for (const kw of brand.keywords) {
      if (kw.length < 5) continue;
      const foundLure = lureWords.find((w) => combinedHost.includes(w));
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const tokenInSld = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(skeletonSld);
      const tokenInSub = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(skeletonSub);

      if (tokenInSld || (foundLure && skeletonSld.includes(kw))) {
        return {
          matchedBrand: brand.name,
          matchType: 'combosquat',
          explanation: foundLure
            ? `Combines "${brand.name}" with "${foundLure}" on an unofficial domain "${rootDomain}".`
            : `Contains "${brand.name}" inside an unofficial root domain "${rootDomain}".`,
        };
      }
      if ((tokenInSub || skeletonSub.includes(kw)) && foundLure) {
        return {
          matchedBrand: brand.name,
          matchType: 'subdomain_spoof',
          explanation: `Places "${brand.name}" and "${foundLure}" in the subdomain to disguise "${rootDomain}".`,
        };
      }
    }
  }

  return {};
}

export function findBrandInTitle(title: string, rootDomain: string): BrandEntry | undefined {
  if (!title || title.trim().length < 3) return undefined;
  const lower = title.toLowerCase();
  const authContext =
    /sign\s?in|log\s?in|verify|password|account|security|kyc|wallet|payment|suspended|confirm|checkout|billing/i.test(
      lower
    );
  if (!authContext) return undefined;

  for (const brand of TARGET_BRANDS) {
    if (isOfficialBrandDomain(rootDomain, brand)) continue;
    const hit = brand.keywords.some((kw) => {
      if (kw.length < 5) return false;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'i').test(lower);
    });
    const brandNameEscaped = brand.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (hit || new RegExp(`\\b${brandNameEscaped}\\b`, 'i').test(title)) {
      return brand;
    }
  }
  return undefined;
}
