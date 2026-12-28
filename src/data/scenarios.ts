import { PageScanReport, RdapInfo, RuntimeEvent } from '../types/linkguard';

export interface TestScenario {
  id: string;
  label: string;
  category: string;
  description: string;
  url: string;
  rdap?: RdapInfo;
  pageReport?: PageScanReport;
  runtimeEvents?: RuntimeEvent[];
}

export const TEST_SCENARIOS: TestScenario[] = [
  {
    id: 'homograph',
    label: 'Punycode Lookalike',
    category: 'Layer 1 · Homograph',
    description: 'Uses five Cyrillic lookalike characters (а, р, р, ӏ, е) encoded via Punycode to mimic apple.com.',
    url: 'https://xn--80ak6aa92e.com/signin',
    rdap: {
      domain: 'аpple.com',
      registeredAt: new Date(Date.now() - 12 * 86400000).toISOString(),
      ageDays: 12,
      registrar: 'Example Offshore Registrar',
      checkedAt: Date.now(),
      status: 'ok',
    },
    pageReport: {
      url: 'https://xn--80ak6aa92e.com/signin',
      title: 'Sign in with Apple ID',
      passwordFieldCount: 1,
      otpFieldCount: 0,
      cardFieldCount: 0,
      crossDomainForms: [],
      titleBrandMismatch: {
        claimedBrand: 'Apple',
        actualRootDomain: 'аpple.com',
      },
      scarewareMatches: [],
      clickjackOverlays: [],
      scannedAt: Date.now(),
    },
  },
  {
    id: 'subdomain',
    label: 'Subdomain Spoof',
    category: 'Layer 1 · eTLD+1',
    description: 'Places amazon.com inside the subdomain to hide the real root domain.',
    url: 'https://amazon.com.secure-login.xyz/account/verify',
    rdap: {
      domain: 'secure-login.xyz',
      registeredAt: new Date(Date.now() - 6 * 86400000).toISOString(),
      ageDays: 6,
      registrar: 'Anonymous Reg Ltd',
      checkedAt: Date.now(),
      status: 'ok',
    },
    pageReport: {
      url: 'https://amazon.com.secure-login.xyz/account/verify',
      title: 'Amazon Sign-In — Verify Account',
      passwordFieldCount: 1,
      otpFieldCount: 1,
      cardFieldCount: 0,
      crossDomainForms: [
        {
          action: 'https://collect-creds.top/post.php',
          actionRootDomain: 'collect-creds.top',
          hasSensitiveInput: true,
        },
      ],
      titleBrandMismatch: {
        claimedBrand: 'Amazon',
        actualRootDomain: 'secure-login.xyz',
      },
      scarewareMatches: ['account has been suspended'],
      clickjackOverlays: [],
      scannedAt: Date.now(),
    },
  },
  {
    id: 'userinfo',
    label: '"@" Userinfo Trick',
    category: 'Layer 1 · Authority',
    description: 'Browsers ignore everything before "@" and silently connect to evil-portal.click.',
    url: 'https://paypal.com@evil-portal.click/confirm',
    rdap: {
      domain: 'evil-portal.click',
      registeredAt: new Date(Date.now() - 4 * 86400000).toISOString(),
      ageDays: 4,
      checkedAt: Date.now(),
      status: 'ok',
    },
  },
  {
    id: 'piracy',
    label: 'Piracy & Clickjack Trap',
    category: 'Layer 2 & 3 · Runtime',
    description: 'Invisible overlay over play button plus a disguised movie.mp4.exe download.',
    url: 'http://hd-stream-free.buzz/watch/latest',
    rdap: {
      domain: 'hd-stream-free.buzz',
      registeredAt: new Date(Date.now() - 19 * 86400000).toISOString(),
      ageDays: 19,
      checkedAt: Date.now(),
      status: 'ok',
    },
    pageReport: {
      url: 'http://hd-stream-free.buzz/watch/latest',
      title: 'Watch Free HD — Player',
      passwordFieldCount: 0,
      otpFieldCount: 0,
      cardFieldCount: 0,
      crossDomainForms: [],
      scarewareMatches: ['update your browser to watch', 'install codec to play'],
      clickjackOverlays: [
        {
          widthPct: 92,
          heightPct: 84,
          zIndex: 99999,
          opacity: 0,
          neutralized: true,
        },
      ],
      scannedAt: Date.now(),
    },
    runtimeEvents: [
      {
        id: 'sim-cj',
        type: 'clickjack_neutralized',
        title: 'Clickjack overlay neutralized',
        detail: 'Blocked 1 invisible full-viewport overlay covering the play button.',
        severity: 'high',
        timestamp: Date.now() - 14000,
      },
      {
        id: 'sim-dl',
        type: 'download_double_ext',
        title: 'Double-extension download paused',
        detail: 'Disguised double extension (.mp4.exe) detected in "movie.mp4.exe".',
        severity: 'high',
        timestamp: Date.now() - 5000,
        evidence: 'movie.mp4.exe',
      },
    ],
  },
  {
    id: 'typosquat',
    label: 'Typosquat (1 Edit)',
    category: 'Layer 1 · Levenshtein',
    description: 'Single-character swap mimicking netflix.com on a new domain.',
    url: 'https://netfIix-billing.top/update',
    rdap: {
      domain: 'netfiix-billing.top',
      registeredAt: new Date(Date.now() - 48 * 86400000).toISOString(),
      ageDays: 48,
      checkedAt: Date.now(),
      status: 'ok',
    },
  },
  {
    id: 'safe',
    label: 'Verified Official Site',
    category: 'Baseline · Safe',
    description: 'Clean official domain with established registration age and no traps.',
    url: 'https://github.com/explore',
    rdap: {
      domain: 'github.com',
      registeredAt: '2007-10-09T18:20:50Z',
      ageDays: Math.floor((Date.now() - Date.parse('2007-10-09T18:20:50Z')) / 86400000),
      registrar: 'MarkMonitor Inc.',
      checkedAt: Date.now(),
      status: 'ok',
    },
    pageReport: {
      url: 'https://github.com/explore',
      title: 'Explore GitHub',
      passwordFieldCount: 0,
      otpFieldCount: 0,
      cardFieldCount: 0,
      crossDomainForms: [],
      scarewareMatches: [],
      clickjackOverlays: [],
      scannedAt: Date.now(),
    },
  },
];

export const EXTENSION_FILE_TREE = `linkguard/
├── manifest.json                   # MV3 config, permissions, MAIN + isolated content scripts
├── public/icons/
│   ├── icon16.png                  # Toolbar badge icon (16×16)
│   ├── icon48.png                  # Extensions page icon (48×48)
│   └── icon128.png                 # Store / notification icon (128×128)
├── src/
│   ├── types/
│   │   ├── linkguard.ts            # Shared scoring, signal, settings & message types
│   │   └── chrome.d.ts             # Strict Chrome MV3 ambient TypeScript types
│   ├── engine/
│   │   ├── brands.ts               # Top brands, RFC 3492 Punycode decoder, eTLD+1 & Levenshtein
│   │   ├── riskEngine.ts           # Pure 0–100 weighted scoring engine (Layers 1, 2 & 3)
│   │   └── storage.ts              # chrome.storage.local wrapper, 24h TTL cache, RDAP & VT v3
│   ├── background/
│   │   └── background.ts           # MV3 Service Worker (navigation, DNR rules, downloads, badges)
│   ├── content/
│   │   ├── content.ts              # Isolated DOM scanner, Shadow-DOM warning modal & toast alerts
│   │   └── pageGuard.ts            # world: "MAIN" Notification & clipboard hijack monitor
│   ├── popup/
│   │   ├── popup.html              # Extension popup HTML entry
│   │   ├── main.tsx                # Popup React bootstrap
│   │   ├── PopupApp.tsx            # Score ring, check cards, live activity feed & action bar
│   │   └── SettingsPanel.tsx       # Allow/Block lists, sensitivity, toggles & VT API key
│   ├── warning/
│   │   ├── warning.html            # Full-page interstitial HTML entry
│   │   ├── main.tsx                # Warning React bootstrap
│   │   └── WarningView.tsx         # Calm blocked-site screen with real root domain emphasis
│   └── components/
│       └── PixelAssets.tsx         # Offline SVG pixel digits, pixel shields & checkerboard bar
└── vite.config.ts                  # Multi-page Vite + esbuild extension bundler`;
