// LinkGuard Layer 2 — Isolated Content Script
// Scans live DOM for phishing forms, brand/title mismatches, scareware, and clickjacking overlays.
// Injects Shadow-DOM isolated warning modal and non-intrusive toast alerts using safe textContent bindings.

import { extractDomainParts, findBrandInTitle } from '../engine/brands';
import {
  WEB_APP_SYNC_CHANNEL,
  isTrustedWebAppOrigin,
  isValidExtensionToken,
} from '../engine/extensionAuth';
import { SCAREWARE_PHRASES } from '../engine/riskEngine';
import { BitbAlert, PageScanReport, RiskAssessment } from '../types/linkguard';

const CHANNEL = '__LINKGUARD_PAGEGUARD__';
let scanTimer: ReturnType<typeof setTimeout> | null = null;
let neutralizeEnabled = true;
let toastHost: HTMLDivElement | null = null;
let modalHost: HTMLDivElement | null = null;

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const LEGIT_UI_HINT_RE =
  /\b(cookie|consent|gdpr|privacy|onetrust|cmp|banner|modal|dialog|drawer|popover|tooltip|toast|player|video|controls|overlay-ui|menu|dropdown)\b/i;

function isLikelyLegitimateUi(el: HTMLElement): boolean {
  const role = (el.getAttribute('role') || '').toLowerCase();
  if (role === 'dialog' || role === 'alertdialog' || role === 'menu' || role === 'tooltip' || role === 'status') {
    return true;
  }
  if (el.getAttribute('aria-modal') === 'true') return true;
  if (el.tagName === 'DIALOG' || el.tagName === 'VIDEO') return true;
  if (el.querySelector('video, [role="dialog"], [aria-modal="true"]')) return true;

  const marker = `${el.id} ${typeof el.className === 'string' ? el.className : ''}`;
  if (LEGIT_UI_HINT_RE.test(marker)) return true;
  return false;
}

function scanClickjackOverlays(shouldNeutralize: boolean): PageScanReport['clickjackOverlays'] {
  const results: PageScanReport['clickjackOverlays'] = [];
  const vw = Math.max(window.innerWidth, 1);
  const vh = Math.max(window.innerHeight, 1);
  const candidates = document.querySelectorAll<HTMLElement>('div, a, section, iframe');

  candidates.forEach((el) => {
    if (el.id === 'linkguard-modal-host' || el.id === 'linkguard-toast-host') return;
    if (el.dataset.lgNeutralized === 'true') {
      results.push({ widthPct: 100, heightPct: 100, zIndex: 9999, opacity: 0, neutralized: true });
      return;
    }

    const style = window.getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'absolute') return;
    if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return;

    const zIndex = parseInt(style.zIndex || '0', 10);
    if (Number.isNaN(zIndex) || zIndex < 500) return;

    if (isLikelyLegitimateUi(el)) return;

    const opacity = parseFloat(style.opacity || '1');
    const bgTransparent =
      style.backgroundColor === 'rgba(0, 0, 0, 0)' || style.backgroundColor === 'transparent';
    const textLen = (el.innerText || '').trim().length;
    const isNearlyInvisible = !Number.isNaN(opacity) && opacity <= 0.12;
    const isEmptyTransparentCover = bgTransparent && textLen === 0 && el.children.length === 0;
    const isSingleLinkCover =
      bgTransparent &&
      textLen <= 4 &&
      (el.tagName === 'A' || (el.children.length === 1 && el.firstElementChild?.tagName === 'A'));

    if (!isNearlyInvisible && !isEmptyTransparentCover && !isSingleLinkCover) return;

    // Never hide containers displaying substantial visible UI content at normal opacity
    if (!isNearlyInvisible && textLen > 20) return;

    const rect = el.getBoundingClientRect();
    const widthPct = (rect.width / vw) * 100;
    const heightPct = (rect.height / vh) * 100;

    if (widthPct >= 50 && heightPct >= 40) {
      let neutralized = false;
      if (shouldNeutralize) {
        el.style.pointerEvents = 'none';
        el.style.display = 'none';
        el.dataset.lgNeutralized = 'true';
        neutralized = true;
      }
      results.push({
        widthPct,
        heightPct,
        zIndex,
        opacity: Number.isNaN(opacity) ? 1 : opacity,
        neutralized,
      });
    }
  });

  return results;
}

const BITB_SSO_HOST_RE =
  /\b(accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com|appleid\.apple\.com|github\.com\/login|www\.paypal\.com|paypal\.com\/signin|facebook\.com\/login|sso\.[a-z0-9-]+\.[a-z]{2,})\b/i;

const FAKE_HTTPS_URL_RE = /https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i;

function scanBitbModals(currentRootDomain: string): BitbAlert[] {
  const alerts: BitbAlert[] = [];
  const seenUrls = new Set<string>();
  const candidates = document.querySelectorAll<HTMLElement>('div, section, aside, article, dialog');

  for (const el of candidates) {
    if (alerts.length >= 3) break;
    if (el.id === 'linkguard-modal-host' || el.id === 'linkguard-toast-host') continue;
    if (el.closest('#linkguard-modal-host, #linkguard-toast-host')) continue;

    const style = window.getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'absolute') continue;
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') < 0.5) continue;

    const zIndex = parseInt(style.zIndex || '0', 10);
    if (Number.isNaN(zIndex) || zIndex < 50) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width < 220 || rect.width > 760 || rect.height < 180 || rect.height > 860) continue;

    // Must contain either a login/credential input or a realistic window-control chrome cluster
    const hasCredentialInput = Boolean(
      el.querySelector(
        'input[type="password"], input[type="email"], input[autocomplete="username"], input[autocomplete="current-password"]'
      )
    );
    const hasWindowChrome = Boolean(
      el.querySelector(
        '[aria-label*="minimize" i], [aria-label*="maximize" i], [title*="minimize" i], [title*="maximize" i]'
      )
    );
    if (!hasCredentialInput && !hasWindowChrome) continue;

    // Inspect only the upper portion (top 140px) or header bar text for spoofed address bar URLs
    const textSample = (el.innerText || '').slice(0, 600);
    const urlMatch = textSample.match(FAKE_HTTPS_URL_RE) ?? textSample.match(BITB_SSO_HOST_RE);
    if (!urlMatch) continue;

    const fakeHostRaw = (urlMatch[1] || urlMatch[0]).replace(/^https?:\/\//i, '').split(/[/?#]/)[0].toLowerCase();
    const { rootDomain: fakeRoot } = extractDomainParts(fakeHostRaw);
    if (!fakeRoot || fakeRoot === currentRootDomain) continue;

    // Avoid generic doc/code blocks that happen to contain URLs without a credential form
    const hasLockOrChromeText = /[\u{1F512}\u{1F510}]|secure\s*connection|\b(close|minimize|maximize)\b/iu.test(
      textSample
    );
    if (!hasCredentialInput && !hasWindowChrome && !hasLockOrChromeText) continue;

    // Require strong BitB pairing: fake foreign URL inside floating modal + credential input or chrome controls
    const fakeUrl = urlMatch[0].startsWith('http') ? urlMatch[0].slice(0, 90) : `https://${fakeHostRaw}`;
    if (seenUrls.has(fakeUrl)) continue;
    seenUrls.add(fakeUrl);

    const claimedBrand = findBrandInTitle(`${fakeHostRaw} sign in`, currentRootDomain)?.name;
    alerts.push({
      claimedBrand,
      fakeUrl,
      reason: hasCredentialInput
        ? `Floating overlay displays "${fakeUrl}" with credential inputs while hosted on "${currentRootDomain}".`
        : `Floating overlay mimics browser window chrome for "${fakeUrl}" on "${currentRootDomain}".`,
    });
  }

  return alerts;
}

function collectPageReport(): PageScanReport {
  const { rootDomain } = extractDomainParts(window.location.hostname);

  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input'));
  let passwordFieldCount = 0;
  let otpFieldCount = 0;
  let cardFieldCount = 0;

  inputs.forEach((input) => {
    const type = (input.getAttribute('type') || 'text').toLowerCase();
    const auto = (input.getAttribute('autocomplete') || '').toLowerCase();
    const hint = `${input.name} ${input.id} ${input.placeholder}`.toLowerCase();

    if (type === 'password') {
      passwordFieldCount += 1;
    } else if (
      auto === 'one-time-code' ||
      /\b(otp|2fa|totp|mfa|verification\s?code|security\s?code)\b/.test(hint)
    ) {
      otpFieldCount += 1;
    } else if (
      auto.startsWith('cc-') ||
      /\b(cardnumber|card_number|credit\s?card|cvv|cvc|expiry|iban)\b/.test(hint)
    ) {
      cardFieldCount += 1;
    }
  });

  // Cross-domain form hijacking check
  const crossDomainForms: PageScanReport['crossDomainForms'] = [];
  const forms = Array.from(document.querySelectorAll<HTMLFormElement>('form'));
  forms.forEach((form) => {
    const rawAction = form.getAttribute('action')?.trim();
    if (!rawAction || rawAction === '#' || rawAction.startsWith('/')) return;
    if (!isSafeHttpUrl(rawAction)) return;
    try {
      const actionUrl = new URL(rawAction, window.location.href);
      const { rootDomain: actionRoot } = extractDomainParts(actionUrl.hostname);
      if (actionRoot && rootDomain && actionRoot !== rootDomain) {
        const hasSensitiveInput = Boolean(
          form.querySelector('input[type="password"], input[autocomplete*="cc-"], input[autocomplete="one-time-code"]')
        );
        crossDomainForms.push({
          action: actionUrl.href.slice(0, 120),
          actionRootDomain: actionRoot,
          hasSensitiveInput,
        });
      }
    } catch {
      // ignore malformed form action
    }
  });

  // Title / brand mismatch
  const matchedBrand = findBrandInTitle(document.title || '', rootDomain);
  const titleBrandMismatch = matchedBrand
    ? { claimedBrand: matchedBrand.name, actualRootDomain: rootDomain }
    : undefined;

  // Scareware phrase scan
  const bodySample = (document.body?.innerText || '').slice(0, 20000).toLowerCase();
  const scarewareMatches = SCAREWARE_PHRASES.filter((phrase) => bodySample.includes(phrase));

  // Clickjacking overlay check
  const clickjackOverlays = scanClickjackOverlays(neutralizeEnabled);

  // Browser-in-the-Browser (BitB) fake popup scan
  const bitbAlerts = scanBitbModals(rootDomain);

  return {
    url: window.location.href,
    title: document.title || '',
    passwordFieldCount,
    otpFieldCount,
    cardFieldCount,
    crossDomainForms,
    titleBrandMismatch,
    scarewareMatches,
    clickjackOverlays,
    bitbAlerts,
    scannedAt: Date.now(),
  };
}

function sendPageScan(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
  try {
    const report = collectPageReport();
    chrome.runtime.sendMessage({ type: 'LG_PAGE_SCAN', report }).catch(() => {
      // Service worker may be waking up
    });
  } catch {
    // ignore DOM access errors
  }
}

function scheduleRescan(): void {
  if (scanTimer) return;
  scanTimer = setTimeout(() => {
    scanTimer = null;
    sendPageScan();
  }, 1500);
}

function showToast(title: string, detail: string, severity: 'info' | 'warn' | 'high'): void {
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.id = 'linkguard-toast-host';
    toastHost.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483646;pointer-events:auto;';
    const shadow = toastHost.attachShadow({ mode: 'open' });
    const container = document.createElement('div');
    container.id = 'lg-toast-stack';
    container.style.cssText = 'display:flex;flex-direction:column;gap:10px;max-width:340px;font-family:system-ui,-apple-system,sans-serif;';
    shadow.appendChild(container);
    document.documentElement.appendChild(toastHost);
  }

  const stack = toastHost.shadowRoot?.getElementById('lg-toast-stack');
  if (!stack) return;

  const tagBg = severity === 'high' ? '#FFE4E6' : severity === 'warn' ? '#FEF3C7' : '#D1FAE5';
  const tagLabel = severity === 'high' ? 'HIGH RISK' : severity === 'warn' ? 'CAUTION' : 'SAFE';
  const card = document.createElement('div');
  card.style.cssText = `
    background:#FFFFFF;color:#0F172A;border:1.5px solid #0F172A;border-radius:0px;
    padding:0;display:flex;flex-direction:column;font-size:12px;line-height:1.4;
    box-shadow:4px 4px 0px #0F172A;
  `;

  const topRow = document.createElement('div');
  topRow.style.cssText = `
    display:flex;align-items:center;justify-content:space-between;gap:10px;
    padding:6px 10px;border-bottom:1.5px solid #0F172A;background:${tagBg};
  `;

  const heading = document.createElement('strong');
  heading.textContent = `${tagLabel} · ${title}`;
  heading.style.cssText = 'color:#0F172A;font-size:11px;font-weight:800;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;text-transform:uppercase;';

  const closeBtn = document.createElement('button');
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Dismiss alert');
  closeBtn.style.cssText = 'border:1px solid #0F172A;background:#FFFFFF;color:#0F172A;cursor:pointer;font-size:13px;font-weight:700;padding:0 5px;line-height:1.2;border-radius:0px;';
  closeBtn.addEventListener('click', () => card.remove());

  topRow.appendChild(heading);
  topRow.appendChild(closeBtn);

  const body = document.createElement('div');
  body.textContent = detail;
  body.style.cssText = 'color:#0F172A;font-size:12px;padding:10px;font-weight:500;';

  card.appendChild(topRow);
  card.appendChild(body);
  stack.appendChild(card);

  setTimeout(() => {
    card.remove();
  }, 6500);
}

function showWarningModal(assessment: RiskAssessment): void {
  if (modalHost) {
    modalHost.remove();
    modalHost = null;
  }

  modalHost = document.createElement('div');
  modalHost.id = 'linkguard-modal-host';
  modalHost.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
  const shadow = modalHost.attachShadow({ mode: 'open' });

  const backdrop = document.createElement('div');
  backdrop.style.cssText = `
    position:fixed;inset:0;background:rgba(15,23,42,0.82);backdrop-filter:blur(8px);
    display:flex;align-items:center;justify-content:center;padding:24px;
    font-family:Plus Jakarta Sans,system-ui,-apple-system,Segoe UI,sans-serif;
  `;

  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.style.cssText = `
    width:100%;max-width:500px;background:#FFFFFF;color:#0F172A;border-radius:0px;
    border:1.5px solid #0F172A;padding:0;overflow:hidden;box-shadow:8px 8px 0px #F43F5E;
  `;

  const topBar = document.createElement('div');
  topBar.style.cssText = `
    display:flex;align-items:center;justify-content:space-between;
    padding:10px 18px;background:#F43F5E;color:#FFFFFF;border-bottom:1.5px solid #0F172A;
    font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:800;text-transform:uppercase;
  `;
  const brandBadge = document.createElement('span');
  brandBadge.textContent = 'LINKGUARD · BLOCKED';
  const scoreBadge = document.createElement('span');
  scoreBadge.textContent = `SCORE ${assessment.score}/100`;
  scoreBadge.style.cssText = 'background:#0F172A;color:#BEF264;padding:2px 6px;';
  topBar.appendChild(brandBadge);
  topBar.appendChild(scoreBadge);

  const inner = document.createElement('div');
  inner.style.cssText = 'padding:22px 22px 18px;';

  const title = document.createElement('h1');
  title.textContent = 'Risky site stopped';
  title.style.cssText = 'font-size:24px;font-weight:800;margin:0 0 8px;line-height:1.2;color:#000000;';

  const domainBox = document.createElement('div');
  domainBox.style.cssText = 'background:#FFFFFF;border:1.5px solid #000000;border-radius:0px;padding:12px 14px;margin:14px 0 16px;';

  const domainLabel = document.createElement('div');
  domainLabel.textContent = 'REAL ROOT DOMAIN';
  domainLabel.style.cssText = 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;font-weight:700;color:#000000;margin-bottom:3px;';

  const domainValue = document.createElement('div');
  domainValue.textContent = assessment.rootDomain;
  domainValue.style.cssText = 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:16px;font-weight:800;color:#000000;word-break:break-all;';

  domainBox.appendChild(domainLabel);
  domainBox.appendChild(domainValue);

  const list = document.createElement('div');
  list.style.cssText = 'background:#FFFFFF;border:1.5px solid #000000;margin:0;';

  assessment.signals.slice(0, 4).forEach((sig, i) => {
    const row = document.createElement('div');
    row.style.cssText = `padding:9px 12px;font-size:12px;color:#000000;line-height:1.4;${i > 0 ? 'border-top:1px solid #000000;' : ''}`;
    const strong = document.createElement('strong');
    strong.textContent = sig.title;
    const sep = document.createElement('span');
    sep.textContent = ` — ${sig.detail}`;
    row.appendChild(strong);
    row.appendChild(sep);
    list.appendChild(row);
  });

  inner.appendChild(title);
  inner.appendChild(domainBox);
  inner.appendChild(list);

  const actions = document.createElement('div');
  actions.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;border-top:1.5px solid #000000;background:#FFFFFF;';

  const backBtn = document.createElement('button');
  backBtn.textContent = 'GO BACK SAFELY';
  backBtn.style.cssText = `
    background:#000000;color:#FFFFFF;border:none;border-radius:0px;
    padding:13px 16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:800;cursor:pointer;
  `;
  backBtn.addEventListener('click', () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = 'about:blank';
    }
  });

  const trustBtn = document.createElement('button');
  trustBtn.textContent = 'TRUST THIS SITE';
  trustBtn.style.cssText = `
    background:#FFFFFF;color:#000000;border:none;border-left:1.5px solid #000000;
    border-radius:0px;padding:13px 16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:800;cursor:pointer;
  `;
  trustBtn.addEventListener('click', () => {
    chrome.runtime
      .sendMessage({ type: 'LG_TRUST_DOMAIN', domain: assessment.rootDomain })
      .catch(() => {});
    modalHost?.remove();
    modalHost = null;
  });

  actions.appendChild(backBtn);
  actions.appendChild(trustBtn);

  dialog.appendChild(topBar);
  dialog.appendChild(inner);
  dialog.appendChild(actions);
  backdrop.appendChild(dialog);
  shadow.appendChild(backdrop);

  document.documentElement.appendChild(modalHost);
}

// Forward events from pageGuard.ts (MAIN world) to service worker
window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data) return;

  if (data.source === WEB_APP_SYNC_CHANNEL && data.type === 'LG_SYNC_ACCOUNT') {
    if (!isTrustedWebAppOrigin(window.location.origin) || event.origin !== window.location.origin) {
      return;
    }
    const extensionToken =
      data.extensionToken === null
        ? null
        : isValidExtensionToken(data.extensionToken)
        ? data.extensionToken
        : undefined;
    chrome.runtime
      .sendMessage({
        type: 'LG_SYNC_ACCOUNT',
        account: data.account ?? null,
        settings: data.settings,
        ...(extensionToken !== undefined ? { extensionToken } : {}),
      })
      .catch(() => {});
    return;
  }

  if (data.source !== CHANNEL) return;
  if (data.kind !== 'notification_prompt' && data.kind !== 'clipboard_hijack') return;

  chrome.runtime
    .sendMessage({
      type: 'LG_PAGEGUARD_EVENT',
      event: {
        kind: data.kind,
        detail: String(data.detail || ''),
        evidence: typeof data.evidence === 'string' ? data.evidence : undefined,
        timestamp: Number(data.timestamp || Date.now()),
      },
    })
    .catch(() => {});
});

// Listen for commands from background service worker
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return;

  if (message.type === 'LG_CONFIG') {
    neutralizeEnabled = message.neutralizeClickjack !== false;
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'LG_REQUEST_RESCAN') {
    sendPageScan();
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'LG_SHOW_TOAST' && message.toast) {
    showToast(
      String(message.toast.title || 'LinkGuard Alert'),
      String(message.toast.detail || ''),
      message.toast.severity === 'high' || message.toast.severity === 'warn' ? message.toast.severity : 'info'
    );
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'LG_SHOW_WARNING_MODAL' && message.assessment) {
    showWarningModal(message.assessment as RiskAssessment);
    sendResponse({ ok: true });
    return;
  }

  if (message.type === 'LG_DISMISS_MODAL') {
    modalHost?.remove();
    modalHost = null;
    sendResponse({ ok: true });
  }
});

// Initial scan & live DOM MutationObserver
sendPageScan();

if (isTrustedWebAppOrigin(window.location.origin)) {
  window.postMessage(
    { source: WEB_APP_SYNC_CHANNEL, type: 'LG_REQUEST_SYNC' },
    window.location.origin
  );
}

const observer = new MutationObserver((mutations) => {
  const relevant = mutations.some((m) => {
    const target = m.target as HTMLElement | null;
    if (target?.id === 'linkguard-modal-host' || target?.id === 'linkguard-toast-host') {
      return false;
    }
    return true;
  });
  if (relevant) scheduleRescan();
});

if (document.body) {
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['action'],
  });
}
