// LinkGuard Layer 3 — MAIN World Permission & Clipboard Guard
// Runs at document_start in the page context to detect suspicious
// Notification.requestPermission() prompts and silent clipboard hijacks ("ClickFix" / wallet swaps).

import { evaluateClipboardWrite } from '../engine/clipboardGuard';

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
      const check = evaluateClipboardWrite(text, lastUserGestureAt, Date.now());
      if (check.flagged && check.detail) {
        emit('clipboard_hijack', check.detail, check.evidence);
      }
      return originalWriteText(text);
    };
  }
})();
