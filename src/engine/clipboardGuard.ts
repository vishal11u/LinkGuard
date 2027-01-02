export interface ClipboardPatternRule {
  pattern: RegExp;
  label: string;
  /** Shell/ClickFix payloads always warn; crypto wallet addresses only warn on silent copies without a recent user gesture. */
  alwaysAlert: boolean;
}

export interface ClipboardEvaluation {
  flagged: boolean;
  label?: string;
  detail?: string;
  evidence?: string;
}

export const SILENT_CLIPBOARD_GESTURE_WINDOW_MS = 3000;
export const SILENT_CLIPBOARD_MIN_LENGTH = 16;

export const SUSPICIOUS_CLIPBOARD_PATTERNS: ClipboardPatternRule[] = [
  {
    pattern: /powershell(\.exe)?\s+(-w|-enc|-ep|-nop|-command|-c)\b/i,
    label: 'PowerShell command injection',
    alwaysAlert: true,
  },
  {
    pattern: /\bmshta(\.exe)?\s+https?:/i,
    label: 'mshta remote script payload',
    alwaysAlert: true,
  },
  {
    pattern: /\bcmd(\.exe)?\s+\/c\s+/i,
    label: 'Windows command runner payload',
    alwaysAlert: true,
  },
  {
    pattern: /\bcertutil(\.exe)?\s+-urlcache/i,
    label: 'certutil downloader payload',
    alwaysAlert: true,
  },
  {
    pattern: /\bosascript\s+-e\s+.*(do\s+shell\s+script|curl\s+|python)/i,
    label: 'macOS osascript shell payload',
    alwaysAlert: true,
  },
  {
    pattern: /\bcurl\s+[^|]+\|\s*(sh|bash|zsh)\b/i,
    label: 'Remote shell pipe payload',
    alwaysAlert: true,
  },
  {
    pattern: /\biex\s*\(\s*iwr|irm\s+https?:/i,
    label: 'Remote invoke-expression payload',
    alwaysAlert: true,
  },
  {
    pattern: /\bpowershell(\.exe)?\s+.*\b(start-process|downloadstring|frombase64string)\b/i,
    label: 'PowerShell download/execute payload',
    alwaysAlert: true,
  },
  {
    pattern: /^(0x[a-fA-F0-9]{40}|bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/,
    label: 'Cryptocurrency wallet address',
    alwaysAlert: false,
  },
];

export function evaluateClipboardWrite(
  text: unknown,
  lastUserGestureAt: number,
  now = Date.now()
): ClipboardEvaluation {
  const payload = typeof text === 'string' ? text.trim() : '';
  if (!payload) return { flagged: false };

  const hasRecentGesture =
    lastUserGestureAt > 0 && now - lastUserGestureAt <= SILENT_CLIPBOARD_GESTURE_WINDOW_MS;

  const matched = SUSPICIOUS_CLIPBOARD_PATTERNS.find((rule) => rule.pattern.test(payload));

  if (matched) {
    if (matched.alwaysAlert) {
      return {
        flagged: true,
        label: matched.label,
        detail: `Detected ${matched.label} written to clipboard.`,
        evidence: payload.slice(0, 90),
      };
    }
    if (!hasRecentGesture) {
      return {
        flagged: true,
        label: matched.label,
        detail: `Detected silent ${matched.label} clipboard overwrite without a recent user click.`,
        evidence: payload.slice(0, 90),
      };
    }
    return { flagged: false };
  }

  if (payload.length >= SILENT_CLIPBOARD_MIN_LENGTH && !hasRecentGesture) {
    return {
      flagged: true,
      detail: 'Site attempted to silently overwrite your clipboard without a user action.',
      evidence: payload.slice(0, 64),
    };
  }

  return { flagged: false };
}
