import { AiSiteBrief } from '../types/ai';
import { RiskAssessment, RuntimeEvent } from '../types/linkguard';

function pickTopSignals(assessment: RiskAssessment, limit = 3) {
  return [...assessment.signals]
    .filter((s) => s.scoreImpact > 0 || s.severity !== 'info')
    .sort((a, b) => b.scoreImpact - a.scoreImpact)
    .slice(0, limit);
}

/**
 * Deterministic, zero-quota on-device explanation generator grounded strictly
 * in the current LinkGuard risk signals, RDAP record, DOM scan, and runtime events.
 */
export function buildLocalSiteBrief(
  assessment: RiskAssessment,
  events: RuntimeEvent[] = []
): AiSiteBrief {
  const verdict: AiSiteBrief['verdict'] =
    assessment.level === 'high' ? 'danger' : assessment.level === 'caution' ? 'caution' : 'safe';

  const topSignals = pickTopSignals(assessment, 3);
  const hasBitb = Boolean(assessment.pageReport?.bitbAlerts?.length);
  const hasOAuth = assessment.signals.some((s) => s.id === 'url-oauth-risk');
  const hasClipboard =
    assessment.signals.some((s) => s.id === 'runtime-clipboard') ||
    events.some((e) => e.type === 'clipboard_hijack');
  const hasDoubleExt =
    assessment.signals.some((s) => s.id === 'runtime-double-ext') ||
    events.some((e) => e.type === 'download_double_ext');
  const sensitiveCount =
    (assessment.pageReport?.passwordFieldCount ?? 0) +
    (assessment.pageReport?.otpFieldCount ?? 0) +
    (assessment.pageReport?.cardFieldCount ?? 0);

  let headline = '';
  if (assessment.overrideStatus === 'blocklisted') {
    headline = `Blocked by your rule (${assessment.rootDomain})`;
  } else if (assessment.overrideStatus === 'allowlisted' && assessment.level === 'safe') {
    headline = `Trusted on your Allow List`;
  } else if (hasBitb) {
    headline = 'Fake browser login popup detected';
  } else if (hasClipboard) {
    headline = 'ClickFix / clipboard hijack caught';
  } else if (hasDoubleExt) {
    headline = 'Disguised executable download blocked';
  } else if (hasOAuth) {
    headline = 'Suspicious OAuth permission request';
  } else if (verdict === 'danger') {
    headline = `High phishing risk (${assessment.score}/100)`;
  } else if (verdict === 'caution') {
    headline = `Verify carefully before trusting (${assessment.score}/100)`;
  } else if (assessment.domainInfo.brandMatchType === 'official' && assessment.domainInfo.matchedBrand) {
    headline = `Verified official ${assessment.domainInfo.matchedBrand} site`;
  } else {
    headline = `No strong threat signals (${assessment.score}/100)`;
  }

  let plainExplanation = '';
  if (topSignals.length === 0) {
    const agePart =
      assessment.rdap?.status === 'ok' && typeof assessment.rdap.ageDays === 'number'
        ? ` Domain age is ${assessment.rdap.ageDays} days.`
        : '';
    plainExplanation = `Local checks found no spoofing, deceptive encoding, fake login overlays, or runtime hijacks on ${assessment.rootDomain}.${agePart}`;
  } else {
    const reasons = topSignals.map((s) => s.title).join('; ');
    plainExplanation = `Local heuristic checks scored ${assessment.rootDomain} at ${assessment.score}/100 based on: ${reasons}.`;
    if (assessment.rdap?.status === 'ok' && typeof assessment.rdap.ageDays === 'number') {
      plainExplanation += ` RDAP shows it is ${assessment.rdap.ageDays} days old.`;
    }
  }

  const likelyImpersonation =
    assessment.pageReport?.bitbAlerts?.[0]?.claimedBrand ||
    assessment.pageReport?.titleBrandMismatch?.claimedBrand ||
    (assessment.domainInfo.brandMatchType && assessment.domainInfo.brandMatchType !== 'official'
      ? `${assessment.domainInfo.matchedBrand ?? 'Unknown brand'} (${assessment.domainInfo.brandMatchType.replace('_', ' ')})`
      : assessment.domainInfo.brandMatchType === 'official' && assessment.domainInfo.matchedBrand
      ? `None — matches official ${assessment.domainInfo.matchedBrand} domain`
      : 'None detected by local brand rules');

  let recommendedAction = '';
  if (verdict === 'danger') {
    recommendedAction =
      hasClipboard
        ? 'Do not paste into Run/Terminal. Close this tab immediately.'
        : hasDoubleExt
        ? 'Delete the paused file and leave this page.'
        : 'Close this tab and do not enter passwords, OTP codes, or card details.';
  } else if (verdict === 'caution') {
    recommendedAction =
      sensitiveCount > 0
        ? 'Double-check the root domain before entering credentials or approving sign-in.'
        : 'Proceed carefully and avoid downloading installers or granting browser permissions.';
  } else {
    recommendedAction = 'Normal browsing looks fine — still verify the URL before sensitive actions.';
  }

  const safetyTips: string[] = [];
  if (hasBitb) {
    safetyTips.push('Real browser popups can be dragged outside the tab frame; fake BitB modals cannot.');
  }
  if (hasClipboard) {
    safetyTips.push('Never press Win+R or paste website commands into PowerShell, Command Prompt, or Terminal.');
  }
  if (hasOAuth) {
    safetyTips.push('Check the OAuth scopes and redirect host before granting mail, file, or device-code access.');
  }
  if (sensitiveCount > 0 && verdict !== 'safe') {
    safetyTips.push(`This page has ${sensitiveCount} sensitive form field${sensitiveCount === 1 ? '' : 's'} — use a password manager so autofill won't fire on lookalikes.`);
  }
  if (assessment.domainInfo.isPunycode || assessment.domainInfo.homographChars.length > 0) {
    safetyTips.push(`Encoded host decodes to "${assessment.domainInfo.decodedHostname}". Navigate via a bookmark instead.`);
  }
  if (safetyTips.length < 2) {
    safetyTips.push(`Confirm the real root domain is "${assessment.rootDomain}" before signing in.`);
  }
  if (safetyTips.length < 3) {
    safetyTips.push('This explanation ran locally on your device using 0 AI quota.');
  }

  // Deterministic confidence reflects signal clarity (never fabricated AI certainty)
  const confidence =
    assessment.signals.length >= 2 || assessment.domainInfo.brandMatchType === 'official'
      ? 88
      : assessment.signals.length === 1
      ? 74
      : 68;

  return {
    verdict,
    headline,
    plainExplanation,
    likelyImpersonation,
    recommendedAction,
    confidence,
    safetyTips: safetyTips.slice(0, 3),
    source: 'local_fallback',
  };
}

/**
 * Answers common security follow-up questions locally using live assessment telemetry
 * when offline, unconfigured, or out of daily cloud AI quota.
 */
export function answerLocalQuestion(
  question: string,
  assessment: RiskAssessment | null,
  events: RuntimeEvent[] = []
): string {
  const q = question.trim().toLowerCase();

  if (!assessment) {
    return 'Scan a webpage first so I can evaluate its real root domain, forms, and runtime signals locally (0 AI quota used).';
  }

  const topSignals = pickTopSignals(assessment, 3);
  const sensitiveCount =
    (assessment.pageReport?.passwordFieldCount ?? 0) +
    (assessment.pageReport?.otpFieldCount ?? 0) +
    (assessment.pageReport?.cardFieldCount ?? 0);
  const hasBitb = Boolean(assessment.pageReport?.bitbAlerts?.length);
  const hasClipboard =
    assessment.signals.some((s) => s.id === 'runtime-clipboard') ||
    events.some((e) => e.type === 'clipboard_hijack');
  const hasDoubleExt =
    assessment.signals.some((s) => s.id === 'runtime-double-ext') ||
    events.some((e) => e.type === 'download_double_ext');
  const hasOAuth = assessment.signals.some((s) => s.id === 'url-oauth-risk');

  if (/\b(password|login|sign\s?in|card|otp|2fa|safe to enter|credit)\b/.test(q)) {
    if (assessment.level === 'high' || hasBitb) {
      return `No — do not enter credentials on ${assessment.rootDomain} (score ${assessment.score}/100). ${
        hasBitb
          ? 'A fake browser-style login popup (BitB) was detected.'
          : topSignals[0]
          ? `Top trigger: ${topSignals[0].title}.`
          : 'High-risk signals are active.'
      }`;
    }
    if (assessment.level === 'caution' || hasOAuth) {
      return `Be careful before signing in to ${assessment.rootDomain} (score ${assessment.score}/100). ${
        topSignals[0] ? `Watch out for: ${topSignals[0].title}. ` : ''
      }Open the official site directly from your bookmark if unsure.`;
    }
    return `Local checks show low risk for ${assessment.rootDomain} (${assessment.score}/100)${
      sensitiveCount > 0 ? ` with ${sensitiveCount} sensitive input field(s)` : ''
    }. Verify your password manager recognizes the domain before submitting.`;
  }

  if (/\b(why|flag|score|reason|detect|signal)\b/.test(q)) {
    if (topSignals.length === 0) {
      return `${assessment.rootDomain} scored ${assessment.score}/100 because no spoofing, suspicious forms, overlays, OAuth hijacks, or risky downloads were detected.`;
    }
    const list = topSignals
      .map((s) => `${s.title} (+${s.scoreImpact})`)
      .join(', ');
    return `${assessment.rootDomain} scored ${assessment.score}/100 due to: ${list}.`;
  }

  if (/\b(clicked|entered|pasted|downloaded|opened|already|compromis)\b/.test(q)) {
    const steps: string[] = [];
    if (hasClipboard) {
      steps.push('Do not paste anything from your clipboard — clear it by copying harmless text.');
    }
    if (hasDoubleExt) {
      steps.push('Delete the downloaded file without opening it and run an OS malware scan.');
    }
    if (hasOAuth) {
      steps.push('Revoke any recently approved app permissions in your Google or Microsoft account security settings.');
    }
    if (assessment.level !== 'safe' || sensitiveCount > 0) {
      steps.push('If you entered a password, change it immediately from the official site and enable MFA.');
    }
    if (steps.length === 0) {
      steps.push(`No active compromise signals were caught on ${assessment.rootDomain}. If anything felt off, close the tab and monitor your account activity.`);
    }
    return steps.join(' ');
  }

  if (topSignals.length === 0) {
    return `${assessment.rootDomain} looks clear locally (${assessment.score}/100, ${assessment.label}). No URL spoofing, BitB popups, OAuth risks, or runtime traps were found.`;
  }

  return `${assessment.rootDomain} is rated ${assessment.label} (${assessment.score}/100). Main signal: ${topSignals[0].title} — ${topSignals[0].detail}`;
}
