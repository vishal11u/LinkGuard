export type ShortcutActionId = 'open-popup' | 'trigger-deep-scan' | 'open-rules';

export interface LinkGuardShortcut {
  id: ShortcutActionId;
  chromeCommand: string;
  keyCode: 'KeyL' | 'KeyD' | 'KeyR';
  defaultKeys: string;
  macKeys: string;
  label: string;
  description: string;
}

export const LINKGUARD_SHORTCUTS: LinkGuardShortcut[] = [
  {
    id: 'open-popup',
    chromeCommand: '_execute_action',
    keyCode: 'KeyL',
    defaultKeys: 'Alt + Shift + L',
    macKeys: 'Ctrl + Shift + L',
    label: 'Open Popup',
    description: 'Jump straight to the LinkGuard security popup',
  },
  {
    id: 'trigger-deep-scan',
    chromeCommand: 'trigger-deep-scan',
    keyCode: 'KeyD',
    defaultKeys: 'Alt + Shift + D',
    macKeys: 'Ctrl + Shift + D',
    label: 'Deep Scan',
    description: 'Run a VirusTotal Deep Scan on the current page',
  },
  {
    id: 'open-rules',
    chromeCommand: 'open-rules',
    keyCode: 'KeyR',
    defaultKeys: 'Alt + Shift + R',
    macKeys: 'Ctrl + Shift + R',
    label: 'Open Rules',
    description: 'Open Allow & Block List wildcard rules',
  },
];

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const plat = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    || navigator.platform
    || navigator.userAgent
    || '';
  return /mac|iphone|ipad|ipod/i.test(plat);
}

export function formatShortcutKeys(shortcut: LinkGuardShortcut): string {
  return isMacPlatform() ? shortcut.macKeys : shortcut.defaultKeys;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return Boolean(target.isContentEditable || target.closest('[contenteditable="true"]'));
}

export function matchLinkGuardShortcut(event: KeyboardEvent): ShortcutActionId | null {
  if (event.repeat || event.metaKey) return null;
  if (!event.shiftKey) return null;

  const isAltShift = event.altKey && !event.ctrlKey;
  const isCtrlShiftMac = isMacPlatform() && event.ctrlKey && !event.altKey;
  if (!isAltShift && !isCtrlShiftMac) return null;

  const match = LINKGUARD_SHORTCUTS.find((s) => s.keyCode === event.code);
  return match ? match.id : null;
}
