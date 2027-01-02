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

export interface BillingStatusResponse {
  configured: boolean;
  provider: 'dodo';
  signedIn: boolean;
  plans: {
    monthly: BillingPlanInfo;
    yearly: BillingPlanInfo;
  };
  subscription: SubscriptionSnapshot;
}

export const SUBSCRIPTION_REQUIRED_EVENT = 'lg:subscription-required';

export interface SubscriptionRequiredDetail {
  code: 'AUTH_REQUIRED' | 'SUBSCRIPTION_REQUIRED';
  message: string;
}
