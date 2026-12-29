import { CustomBrandRule, LinkGuardSettings } from '../types/linkguard';
import { TEST_SCENARIOS, TestScenario } from './scenarios';

export interface MessageTemplate {
  id: string;
  label: string;
  text: string;
}

export const DEFAULT_RULE_PACK = {
  blockList: ['*.xyz', '*.top', 'login-*.com', '*-verify.click', '*.secure-kyc.*'],
  allowList: ['*.github.com', '*.google.com', 'docs.*.edu'],
};

export const DEFAULT_CUSTOM_TLDS: string[] = [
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
];

export const DEFAULT_CUSTOM_EXTENSIONS: string[] = [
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

export const DEFAULT_CUSTOM_PHRASES: string[] = [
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

export const DEFAULT_CUSTOM_BRANDS: CustomBrandRule[] = [
  { name: 'PayPal', keywords: ['paypal', 'ppal'], officialDomains: ['paypal.com', 'paypalobjects.com'] },
  { name: 'Google', keywords: ['google', 'gmail', 'youtube'], officialDomains: ['google.com', 'gmail.com', 'youtube.com'] },
  { name: 'Apple', keywords: ['apple', 'icloud'], officialDomains: ['apple.com', 'icloud.com'] },
  { name: 'Amazon', keywords: ['amazon', 'amzn'], officialDomains: ['amazon.com', 'amazon.co.uk', 'amazon.in'] },
  { name: 'Microsoft', keywords: ['microsoft', 'outlook', 'onedrive'], officialDomains: ['microsoft.com', 'outlook.com', 'live.com'] },
];

export const DEFAULT_RECOMMENDED_SETTINGS: Partial<LinkGuardSettings> = {
  enabled: true,
  sensitivity: 'balanced',
  notificationsEnabled: true,
  rdapLookupEnabled: true,
  neutralizeClickjack: true,
  autoBlockHighRisk: true,
  cautionThreshold: 30,
  highRiskThreshold: 70,
  useBuiltInDetectors: true,
};

export const DEFAULT_MESSAGE_TEMPLATES: MessageTemplate[] = [
  {
    id: 'default-bank-kyc',
    label: 'Fake Bank KYC SMS',
    text: 'URGENT: Your Chase bank account has been suspended due to missing KYC. Verify immediately within 2 hours at https://chase.secure-kyc-update.xyz or your funds will be frozen.',
  },
  {
    id: 'default-delivery',
    label: 'Fake Delivery Text',
    text: 'USPS Notice: Your package could not be delivered (incomplete address). Pay a $1.99 redelivery fee now: https://usps-redelivery-fee.top/confirm',
  },
  {
    id: 'default-clickfix',
    label: 'ClickFix Verify Trap',
    text: 'Unusual traffic detected. To prove you are human, press Win + R, then Ctrl + V, and press Enter to run the verification script.',
  },
];

export function getDefaultScenarios(): TestScenario[] {
  return TEST_SCENARIOS.map((s) => ({ ...s }));
}
