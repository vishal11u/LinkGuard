export type BillingInterval = 'monthly' | 'yearly';

export type SubscriptionStatusValue =
  | 'none'
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'incomplete';

export interface SubscriptionSnapshot {
  status: SubscriptionStatusValue;
  active: boolean;
  interval: BillingInterval | null;
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  hasCustomerPortal: boolean;
}

export interface BillingPlanInfo {
  available: boolean;
  label: string;
  interval: BillingInterval;
}

export interface AiLimitsSummary {
  dailyLimit: number;
  monthlyLimit: number;
  videoScriptsLimit: number;
  perMinuteLimit: number;
}

export interface AiQuotaSnapshot {
  dailyUsed: number;
  dailyLimit: number;
  dailyRemaining: number;
  monthlyUsed: number;
  monthlyLimit: number;
  monthlyRemaining: number;
  videoScriptsUsed: number;
  videoScriptsLimit: number;
  videoScriptsRemaining: number;
  perMinuteLimit: number;
  dayKey: string;
  monthKey: string;
}

export interface BillingStatusResponse {
  configured: boolean;
  provider: 'dodo';
  signedIn: boolean;
  plans: {
    monthly: BillingPlanInfo;
    yearly: BillingPlanInfo;
  };
  subscription: SubscriptionSnapshot;
  aiLimits?: AiLimitsSummary;
  aiQuota?: AiQuotaSnapshot | null;
}

export const SUBSCRIPTION_REQUIRED_EVENT = 'lg:subscription-required';

export interface SubscriptionRequiredDetail {
  code: 'AUTH_REQUIRED' | 'SUBSCRIPTION_REQUIRED';
  message: string;
}

export const AI_QUOTA_UPDATED_EVENT = 'lg:ai-quota-updated';

export interface AiQuotaUpdatedDetail {
  aiQuota?: AiQuotaSnapshot;
  dailyRemaining?: number;
  monthlyRemaining?: number;
  videoScriptsRemaining?: number;
}

export type WebhookEventSource = 'webhook' | 'verify_return';

export type WebhookEventOutcome =
  | 'processed'
  | 'ignored'
  | 'duplicate'
  | 'invalid_signature'
  | 'malformed_payload'
  | 'unconfigured'
  | 'error';

export interface WebhookLogEntry {
  id: string;
  webhookId: string;
  source: WebhookEventSource;
  receivedAt: number;
  eventType: string;
  outcome: WebhookEventOutcome;
  httpStatus: number;
  duplicate: boolean;
  signatureVerified: boolean;
  subscriptionId: string | null;
  customerId: string | null;
  paymentId: string | null;
  subscriptionStatus: SubscriptionStatusValue | null;
  interval: BillingInterval | null;
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean | null;
  amountDisplay: string | null;
  currency: string | null;
  customerEmailMasked: string | null;
  summary: string;
  errorReason: string | null;
}

export interface WebhookLogConfigSummary {
  configured: boolean;
  webhookKeyConfigured: boolean;
  apiKeyConfigured: boolean;
  environment: 'test_mode' | 'live_mode';
  endpointPath: string;
}

export interface WebhookLogStats {
  total: number;
  processed: number;
  ignored: number;
  duplicate: number;
  failed: number;
  invalidSignatureCount: number;
  malformedCount: number;
  lastWebhookAt: number | null;
  lastSuccessAt: number | null;
}

export interface WebhookLogResponse {
  scope: 'all' | 'account';
  config: WebhookLogConfigSummary;
  stats: WebhookLogStats;
  events: WebhookLogEntry[];
}

