import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateRisk,
  inspectDownloadFilename,
  matchesDomainPattern,
  validateDomainPattern,
} from '../src/engine/riskEngine.ts';
import { findBrandInTitle } from '../src/engine/brands.ts';

describe('LinkGuard Risk Engine — Detection', () => {
  it('flags Punycode homograph mimicking Apple', () => {
    const res = evaluateRisk({ url: 'https://xn--80ak6aa92e.com' });
    assert.ok(res.score >= 70, `Expected >= 70, got ${res.score}`);
    assert.equal(res.level, 'high');
    assert.ok(res.signals.some((s) => s.id === 'url-homograph'));
  });

  it('flags subdomain spoofing of Amazon', () => {
    const res = evaluateRisk({ url: 'https://amazon.com.secure-login.xyz' });
    assert.ok(res.score >= 60, `Expected >= 60, got ${res.score}`);
    assert.equal(res.rootDomain, 'secure-login.xyz');
    assert.ok(res.signals.some((s) => s.id === 'url-subdomain-spoof'));
  });

  it('flags @ userinfo deception', () => {
    const res = evaluateRisk({ url: 'https://amazon.com@evil-login.net' });
    assert.ok(res.domainInfo.hasUserinfoAt);
    assert.equal(res.rootDomain, 'evil-login.net');
    assert.ok(res.score >= 55);
  });

  it('detects double-extension download decoys', () => {
    const res = inspectDownloadFilename('movie.mp4.exe');
    assert.equal(res.isRisky, true);
    assert.equal(res.isDoubleExtension, true);
    assert.equal(res.matchedExtension, '.exe');
  });

  it('passes benign document downloads', () => {
    const res = inspectDownloadFilename('quarterly-report.pdf');
    assert.equal(res.isRisky, false);
    assert.equal(res.isDoubleExtension, false);
  });
});

describe('LinkGuard Risk Engine — False-Positive Regressions', () => {
  it('does not over-match short words like "live", "citi", or "meta"', () => {
    for (const url of [
      'https://olive.com',
      'https://citizentimes.com',
      'https://metadata.io',
      'https://delivery.com',
      'https://instagrammer-tips.example',
    ]) {
      const res = evaluateRisk({ url });
      assert.equal(
        res.score < 30,
        true,
        `Expected safe score (<30) for ${url}, got ${res.score}: ${res.signals.map((s) => s.title).join(', ')}`
      );
    }
  });

  it('keeps clean sites on modern TLDs (.xyz, .zip) in the Safe band', () => {
    for (const url of ['https://myblog.xyz', 'https://release-notes.zip']) {
      const res = evaluateRisk({ url });
      assert.ok(res.score < 30, `Expected <30 for ${url}, got ${res.score}`);
      assert.equal(res.level, 'safe');
    }
  });

  it('does not flag official brand domains', () => {
    const res = evaluateRisk({ url: 'https://github.com/vishal11u/LinkGuard' });
    assert.equal(res.score, 0);
    assert.equal(res.level, 'safe');
  });

  it('uses word-boundary matching in page title brand checks', () => {
    assert.equal(findBrandInTitle('Manage your metadata account settings', 'notes.io'), undefined);
    assert.equal(findBrandInTitle('PayPal — Sign in to your account', 'evil.example')?.name, 'PayPal');
  });

  it('treats a single generic "account suspended" phrase gently', () => {
    const res = evaluateRisk({
      url: 'https://helpcenter.example.org',
      pageReport: {
        url: 'https://helpcenter.example.org',
        title: 'Help Center FAQ',
        passwordFieldCount: 0,
        otpFieldCount: 0,
        cardFieldCount: 0,
        crossDomainForms: [],
        scarewareMatches: ['account suspended'],
        clickjackOverlays: [],
        scannedAt: Date.now(),
      },
    });
    assert.ok(res.score < 30, `Expected single FAQ phrase <30, got ${res.score}`);
  });
});

describe('Wildcard Rules & Allow List Safety', () => {
  it('validates and rejects overly broad wildcard patterns', () => {
    assert.equal(validateDomainPattern('*.example.com').valid, true);
    assert.equal(validateDomainPattern('login-*.xyz').valid, true);
    assert.equal(validateDomainPattern('*.*').valid, false);
    assert.equal(validateDomainPattern('*').valid, false);
    assert.equal(validateDomainPattern('*.').valid, false);
  });

  it('matches both apex and subdomains for *.example.com', () => {
    assert.equal(matchesDomainPattern('*.example.com', 'example.com', 'example.com'), true);
    assert.equal(matchesDomainPattern('*.example.com', 'app.example.com', 'example.com'), true);
    assert.equal(matchesDomainPattern('login-*.xyz', 'login-bank.xyz', 'login-bank.xyz'), true);
    assert.equal(matchesDomainPattern('login-*.xyz', 'other.com', 'other.com'), false);
  });

  it('mutes heuristic noise on Allow List but keeps critical active attacks visible', () => {
    const benignAllow = evaluateRisk({
      url: 'https://dev-tool.xyz',
      settings: { allowList: ['*.xyz'] },
    });
    assert.equal(benignAllow.overrideStatus, 'allowlisted');
    assert.equal(benignAllow.score, 0);

    const attackedAllow = evaluateRisk({
      url: 'https://app.example.com',
      settings: { allowList: ['*.example.com'] },
      runtimeEvents: [
        {
          id: 'clip-1',
          type: 'clipboard_hijack',
          title: 'Clipboard hijack',
          detail: 'PowerShell payload injected.',
          severity: 'high',
          timestamp: Date.now(),
        },
      ],
    });
    assert.equal(attackedAllow.overrideStatus, 'allowlisted');
    assert.ok(attackedAllow.score >= 30, `Expected active threat to stay visible, got ${attackedAllow.score}`);
    assert.ok(attackedAllow.signals.some((s) => s.id === 'runtime-clipboard'));
  });
});

describe('2027 Era Guards — OAuth/Device-Code & BitB', () => {
  it('flags high-privilege OAuth consent requests with mismatched redirect host', () => {
    const res = evaluateRisk({
      url: 'https://login-check.example/oauth2/authorize?client_id=123&scope=mail.readwrite+offline_access&redirect_uri=https://collector.xyz/cb',
    });
    assert.ok(res.signals.some((s) => s.id === 'url-oauth-risk' && s.severity === 'high'));
    assert.ok(res.score >= 48, `Expected >=48 for OAuth hijack risk, got ${res.score}`);
  });

  it('flags unofficial device-code authorization pages', () => {
    const res = evaluateRisk({
      url: 'https://verify-device.top/login/device?user_code=AB12-CD34',
    });
    assert.ok(res.signals.some((s) => s.id === 'url-oauth-risk' && s.severity === 'high'));
  });

  it('scores Browser-in-the-Browser (BitB) alerts strongly even on allowlisted domains', () => {
    const res = evaluateRisk({
      url: 'https://partner.example.com/sso',
      settings: { allowList: ['*.example.com'] },
      pageReport: {
        url: 'https://partner.example.com/sso',
        title: 'Partner SSO',
        passwordFieldCount: 1,
        otpFieldCount: 0,
        cardFieldCount: 0,
        crossDomainForms: [],
        scarewareMatches: [],
        clickjackOverlays: [],
        bitbAlerts: [
          {
            claimedBrand: 'Google',
            fakeUrl: 'https://accounts.google.com',
            reason: 'Floating overlay displays "https://accounts.google.com" with credential inputs.',
          },
        ],
        scannedAt: Date.now(),
      },
    });
    assert.ok(res.signals.some((s) => s.id === 'trap-bitb' && s.severity === 'high'));
    assert.ok(res.score >= 45, `Expected BitB alert to stay high even on allowlist, got ${res.score}`);
  });
});
