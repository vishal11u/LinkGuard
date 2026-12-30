export interface AiSiteBrief {
  verdict: 'safe' | 'caution' | 'danger';
  headline: string;
  plainExplanation: string;
  likelyImpersonation: string;
  recommendedAction: string;
  confidence: number;
  safetyTips: string[];
}

export interface AiMessageScanResult {
  riskScore: number;
  verdict: 'likely_safe' | 'suspicious' | 'likely_scam';
  headline: string;
  summary: string;
  tacticsDetected: string[];
  redFlags: string[];
  safeNextStep: string;
}

export interface AiChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  error?: boolean;
}

export type PromoPlatform = 'tiktok' | 'youtube_shorts' | 'instagram_reels' | 'both';
export type PromoTone = 'punchy' | 'story' | 'warning' | 'builder';
export type PromoFocus = 'three_layers' | 'qr_plus_layers' | 'custom_rules';

export interface AiPromoScriptRequest {
  platform: PromoPlatform;
  tone: PromoTone;
  focus: PromoFocus;
  audience?: string;
}

export interface AiPromoHook {
  title: string;
  hookLine: string;
  whyItWorks: string;
  platform: string;
}

export interface AiPromoBeat {
  timeRange: string;
  layerLabel: string;
  voiceover: string;
  onScreenText: string;
  videoPrompt: string;
}

export interface AiPromoScriptResult {
  title: string;
  durationSec: number;
  hooks: AiPromoHook[];
  beats: AiPromoBeat[];
  caption: string;
  hashtags: string[];
  ctaLine: string;
}
