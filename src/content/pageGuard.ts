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

  const inspectClipboard = (text: unknown, viaLegacyApi = false) => {
    const check = evaluateClipboardWrite(text, lastUserGestureAt, Date.now());
    if (check.flagged && check.detail) {
      const detail = viaLegacyApi ? `${check.detail} (via legacy copy hook)` : check.detail;
      emit('clipboard_hijack', detail, check.evidence);
    }
  };

  // 2. Monitor navigator.clipboard.writeText()
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    const originalWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = function (text: string): Promise<void> {
      inspectClipboard(text, false);
      return originalWriteText(text);
    };
  }

  // 3. Monitor DataTransfer.prototype.setData() (catches copy event hijacks using clipboardData.setData)
  if (typeof window.DataTransfer === 'function' && typeof window.DataTransfer.prototype?.setData === 'function') {
    const originalSetData = window.DataTransfer.prototype.setData;
    let inCopyEvent = false;

    window.addEventListener(
      'copy',
      () => {
        inCopyEvent = true;
        queueMicrotask(() => {
          inCopyEvent = false;
        });
      },
      { capture: true }
    );

    window.DataTransfer.prototype.setData = function (format: string, data: string): void {
      const fmt = String(format || '').toLowerCase();
      if (inCopyEvent && (fmt === 'text/plain' || fmt === 'text')) {
        inspectClipboard(data, true);
      }
      return originalSetData.call(this, format, data);
    };
  }

  // 4. Monitor document.execCommand('copy') for silent ClickFix clipboard writes
  if (typeof document.execCommand === 'function') {
    const originalExecCommand = document.execCommand.bind(document);
    document.execCommand = function (commandId: string, showUI?: boolean, value?: string): boolean {
      if (String(commandId || '').toLowerCase() === 'copy') {
        const selectionText = typeof window.getSelection === 'function' ? window.getSelection()?.toString() ?? '' : '';
        if (selectionText) {
          inspectClipboard(selectionText, true);
        }
      }
      return originalExecCommand(commandId, showUI, value);
    };
  }
})();
