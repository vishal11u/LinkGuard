export type RiskLevel = 'safe' | 'caution' | 'high';
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'pending' | 'info';
export type Sensitivity = 'relaxed' | 'balanced' | 'strict';
export type DefenseLayer = 1 | 2 | 3;

export interface RiskSignal {
  id: string;
  layer: DefenseLayer;
  category: 'url' | 'rdap' | 'form' | 'trap' | 'runtime';
  title: string;
  detail: string;
  scoreImpact: number;
  severity: 'info' | 'warn' | 'high';
  timestamp: number;
  evidence?: string;
}

export interface HomographCharInfo {
  index: number;
  char: string;
  codePoint: string;
  script: string;
  looksLike: string;
}

export interface DomainInfo {
  rawUrl: string;
  protocol: string;
  hostname: string;
  decodedHostname: string;
  subdomain: string;
  rootDomain: string;
  tld: string;
  hasUserinfoAt: boolean;
  userinfoPrefix?: string;
  isPunycode: boolean;
  isIpAddress: boolean;
  homographChars: HomographCharInfo[];
  matchedBrand?: string;
  brandMatchType?: 'official' | 'typosquat' | 'combosquat' | 'subdomain_spoof' | 'homograph';
  editDistance?: number;
}

export interface RdapInfo {
  domain: string;
  registeredAt?: string;
  ageDays?: number;
  registrar?: string;
  checkedAt: number;
  status: 'ok' | 'unavailable' | 'skipped';
}

export interface BitbAlert {
  claimedBrand?: string;
  fakeUrl: string;
  reason: string;
}

export interface PageScanReport {
  url: string;
  title: string;
  passwordFieldCount: number;
  otpFieldCount: number;
  cardFieldCount: number;
  crossDomainForms: Array<{
    action: string;
    actionRootDomain: string;
    hasSensitiveInput: boolean;
  }>;
  titleBrandMismatch?: {
    claimedBrand: string;
    actualRootDomain: string;
  };
  scarewareMatches: string[];
  clickjackOverlays: Array<{
    widthPct: number;
    heightPct: number;
    zIndex: number;
    opacity: number;
    neutralized: boolean;
  }>;
  bitbAlerts?: BitbAlert[];
  scannedAt: number;
}

export interface RuntimeEvent {
  id: string;
  type:
    | 'download_risky'
    | 'download_double_ext'
    | 'notification_prompt'
    | 'clipboard_hijack'
    | 'clickjack_neutralized'
    | 'bitb_detected'
    | 'oauth_risk'
    | 'high_risk_blocked'
    | 'virustotal_hit'
    | 'site_trusted'
    | 'site_blocked'
    | 'rdap_checked'
    | 'scan_completed';
  title: string;
  detail: string;
  severity: 'info' | 'warn' | 'high';
  timestamp: number;
  evidence?: string;
  scoreImpact?: number;
}

export interface VirusTotalResult {
  domainOrUrl: string;
  malicious: number;
  suspicious: number;
  harmless: number;
  undetected: number;
  checkedAt: number;
  permalink?: string;
  error?: string;
}

export interface CheckCardData {
  id: 'url' | 'rdap' | 'form' | 'trap' | 'runtime';
  title: string;
  summary: string;
  status: CheckStatus;
  layer: DefenseLayer;
  details: string[];
  highlights?: string[];
}

export interface RiskAssessment {
  url: string;
  rootDomain: string;
  score: number;
  level: RiskLevel;
  label: string;
  domainInfo: DomainInfo;
  rdap?: RdapInfo;
  pageReport?: PageScanReport;
  virusTotal?: VirusTotalResult;
  signals: RiskSignal[];
  checks: CheckCardData[];
  overrideStatus?: 'allowlisted' | 'blocklisted' | null;
  evaluatedAt: number;
}

export interface CachedDomainEntry {
  key: string;
  assessment: RiskAssessment;
  expiresAt: number;
}

export interface CustomBrandRule {
  name: string;
  keywords: string[];
  officialDomains: string[];
}

export interface LinkGuardSettings {
  enabled: boolean;
  sensitivity: Sensitivity;
  notificationsEnabled: boolean;
  soundAlertsEnabled?: boolean;
  rdapLookupEnabled: boolean;
  neutralizeClickjack: boolean;
  autoBlockHighRisk: boolean;
  allowList: string[];
  blockList: string[];
  virusTotalApiKey: string;
  theme: 'light' | 'dark' | 'system';
  cautionThreshold?: number;
  highRiskThreshold?: number;
  customRiskyTlds?: string[];
  customRiskyExtensions?: string[];
  customScarewarePhrases?: string[];
  customBrands?: CustomBrandRule[];
  useBuiltInDetectors?: boolean;
}

export interface TabSecurityState {
  tabId: number;
  url: string;
  assessment: RiskAssessment;
  events: RuntimeEvent[];
  updatedAt: number;
}

export const DEFAULT_SETTINGS: LinkGuardSettings = {
  enabled: true,
  sensitivity: 'balanced',
  notificationsEnabled: true,
  soundAlertsEnabled: true,
  rdapLookupEnabled: true,
  neutralizeClickjack: true,
  autoBlockHighRisk: false,
  allowList: [],
  blockList: [],
  virusTotalApiKey: '',
  theme: 'system',
  cautionThreshold: 30,
  highRiskThreshold: 70,
  customRiskyTlds: [],
  customRiskyExtensions: [],
  customScarewarePhrases: [],
  customBrands: [],
  useBuiltInDetectors: false,
};

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
