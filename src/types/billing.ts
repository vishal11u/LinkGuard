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
