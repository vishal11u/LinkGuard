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
