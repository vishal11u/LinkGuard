// LinkGuard Layer 3 — MAIN World Permission & Clipboard Guard
// Runs at document_start in the page context to detect suspicious
// Notification.requestPermission() prompts and silent clipboard hijacks ("ClickFix" / wallet swaps).

(() => {
  const FLAG = '__LINKGUARD_PAGE_GUARD_INSTALLED__';
  if ((window as unknown as Record<string, unknown>)[FLAG]) return;
  (window as unknown as Record<string, unknown>)[FLAG] = true;

  const CHANNEL = '__LINKGUARD_PAGEGUARD__';
  let lastUserGestureAt = 0;
  const lastEmitAt: Record<'notification_prompt' | 'clipboard_hijack', number> = {
    notification_prompt: 0,
    clipboard_hijack: 0,
  };

  const recordGesture = () => {
    lastUserGestureAt = Date.now();
  };

  window.addEventListener('pointerdown', recordGesture, { capture: true, passive: true });
  window.addEventListener('keydown', recordGesture, { capture: true, passive: true });

  const emit = (kind: 'notification_prompt' | 'clipboard_hijack', detail: string, evidence?: string) => {
    const now = Date.now();
    if (now - lastEmitAt[kind] < 3500) return;
    lastEmitAt[kind] = now;
    try {
      window.postMessage(
        {
          source: CHANNEL,
          kind,
          detail,
          evidence: evidence ? evidence.slice(0, 140) : undefined,
          url: window.location.href,
          timestamp: now,
        },
        window.location.origin
      );
    } catch {
      // ignore cross-origin or restricted frame posting errors
    }
  };

  // Detect ClickFix shell payloads or suspicious crypto wallet swaps
  const SUSPICIOUS_CLIPBOARD_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
    { pattern: /powershell(\.exe)?\s+(-w|-enc|-ep|-nop|-command|-c)\b/i, label: 'PowerShell command injection' },
    { pattern: /\bmshta(\.exe)?\s+https?:/i, label: 'mshta remote script payload' },
    { pattern: /\bcmd(\.exe)?\s+\/c\s+/i, label: 'Windows command runner payload' },
    { pattern: /\bcertutil(\.exe)?\s+-urlcache/i, label: 'certutil downloader payload' },
    { pattern: /\bcurl\s+[^|]+\|\s*(sh|bash|zsh)\b/i, label: 'Remote shell pipe payload' },
    { pattern: /\biex\s*\(\s*iwr|irm\s+https?:/i, label: 'Remote invoke-expression payload' },
    { pattern: /^(0x[a-fA-F0-9]{40}|bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/, label: 'Cryptocurrency wallet address' },
  ];

  // 1. Monitor Notification.requestPermission()
  if (typeof window.Notification === 'function' && typeof window.Notification.requestPermission === 'function') {
    const originalRequest = window.Notification.requestPermission.bind(window.Notification);
    window.Notification.requestPermission = function (...args: unknown[]) {
      const sinceGesture = Date.now() - lastUserGestureAt;
      if (lastUserGestureAt === 0 || sinceGesture > 1800) {
        emit(
          'notification_prompt',
          'Site requested push notification permission without a recent user click.',
          'Notification.requestPermission()'
        );
      }
      return originalRequest(...(args as [NotificationPermissionCallback?]));
    };
  }

  // 2. Monitor navigator.clipboard.writeText()
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    const originalWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = function (text: string): Promise<void> {
      const payload = typeof text === 'string' ? text.trim() : '';
      const sinceGesture = Date.now() - lastUserGestureAt;
      const matched = SUSPICIOUS_CLIPBOARD_PATTERNS.find((p) => p.pattern.test(payload));

      if (matched) {
        emit(
          'clipboard_hijack',
          `Detected ${matched.label} written to clipboard.`,
          payload.slice(0, 90)
        );
      } else if (payload.length >= 16 && (lastUserGestureAt === 0 || sinceGesture > 3000)) {
        emit(
          'clipboard_hijack',
          'Site attempted to silently overwrite your clipboard without a user action.',
          payload.slice(0, 64)
        );
      }

      return originalWriteText(text);
    };
  }
})();
