import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDnrCondition, compileBlockListDnrRules } from '../src/engine/dnrRules.ts';

function matchesCondition(cond: NonNullable<ReturnType<typeof buildDnrCondition>>, url: string): boolean {
  if (cond.regexFilter) {
    return new RegExp(cond.regexFilter, 'i').test(url);
  }
  if (cond.urlFilter) {
    // Emulate Chrome DNR "||host^" matching semantics for unit verification
    const m = cond.urlFilter.match(/^\|\|([a-z0-9.-]+)\^$/i);
    if (!m) return false;
    const host = m[1].toLowerCase();
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const h = parsed.hostname.toLowerCase();
      return h === host || h.endsWith(`.${host}`);
    } catch {
      return false;
    }
  }
  return false;
}

describe('declarativeNetRequest Wildcard Rule Compiler', () => {
  it('compiles exact domains to urlFilter ||domain^', () => {
    const cond = buildDnrCondition('evil.com');
    assert.ok(cond);
    assert.equal(cond.urlFilter, '||evil.com^');
    assert.equal(cond.regexFilter, undefined);
    assert.equal(cond.isUrlFilterCaseSensitive, false);
    assert.deepEqual(cond.resourceTypes, ['main_frame']);
    assert.equal(matchesCondition(cond, 'https://evil.com/login'), true);
    assert.equal(matchesCondition(cond, 'https://sub.evil.com/'), true);
    assert.equal(matchesCondition(cond, 'https://not-evil.com/'), false);
  });

  it('compiles *.domain.com and *.*.domain.com to valid DNR ||domain.com^', () => {
    for (const pattern of ['*.domain.com', '*.*.domain.com', 'https://*.DOMAIN.COM/path']) {
      const cond = buildDnrCondition(pattern);
      assert.ok(cond, `Expected condition for ${pattern}`);
      assert.equal(cond.urlFilter, '||domain.com^');
      assert.equal(cond.regexFilter, undefined);
      assert.equal(matchesCondition(cond, 'https://domain.com/'), true);
      assert.equal(matchesCondition(cond, 'https://app.domain.com/auth'), true);
      assert.equal(matchesCondition(cond, 'http://a.b.domain.com:8080/x'), true);
      assert.equal(matchesCondition(cond, 'https://mydomain.com/'), false);
      assert.equal(matchesCondition(cond, 'https://domain.com.evil.org/'), false);
    }
  });

  it('compiles TLD wildcards like *.xyz into RE2 regexFilter (not broken ||xyz^)', () => {
    const cond = buildDnrCondition('*.xyz');
    assert.ok(cond);
    assert.equal(cond.urlFilter, undefined);
    assert.ok(cond.regexFilter);
    assert.equal(matchesCondition(cond, 'https://scam.xyz/'), true);
    assert.equal(matchesCondition(cond, 'https://a.b.scam.xyz/login'), true);
    assert.equal(matchesCondition(cond, 'https://xyz.com/'), false);
    assert.equal(matchesCondition(cond, 'https://example.com/file.xyz'), false);
    assert.equal(matchesCondition(cond, 'https://example.com?next=foo.xyz'), false);
  });

  it('compiles infix and prefix wildcards into host-scoped RE2 regexFilter', () => {
    const prefix = buildDnrCondition('login-*.xyz');
    assert.ok(prefix?.regexFilter);
    assert.equal(matchesCondition(prefix, 'https://login-paypal.xyz/'), true);
    assert.equal(matchesCondition(prefix, 'https://www.login-bank.xyz/auth'), true);
    assert.equal(matchesCondition(prefix, 'https://safe.com/login-test.xyz'), false);

    const infix = buildDnrCondition('pay.*.example.com');
    assert.ok(infix?.regexFilter);
    assert.equal(matchesCondition(infix, 'https://pay.us.example.com/'), true);
    assert.equal(matchesCondition(infix, 'https://pay.eu.example.com/checkout'), true);
    assert.equal(matchesCondition(infix, 'https://pay.example.com/'), false);
  });

  it('rejects invalid or overly broad wildcard patterns', () => {
    assert.equal(buildDnrCondition('*'), null);
    assert.equal(buildDnrCondition('*.*'), null);
    assert.equal(buildDnrCondition('*.'), null);
    assert.equal(buildDnrCondition('not a domain'), null);
  });

  it('deduplicates, skips invalid items, and assigns sequential rule IDs', () => {
    const rules = compileBlockListDnrRules([
      '*.domain.com',
      'https://*.DOMAIN.COM/foo',
      '*.*',
      'login-*.xyz',
      '*.top',
    ]);
    assert.equal(rules.length, 3);
    assert.deepEqual(
      rules.map((r) => r.id),
      [1000, 1001, 1002]
    );
    assert.equal(rules[0].condition.urlFilter, '||domain.com^');
    assert.ok(rules[1].condition.regexFilter);
    assert.ok(rules[2].condition.regexFilter);
    assert.equal(rules[0].action.type, 'redirect');
    assert.ok(rules[0].action.redirect?.extensionPath?.includes(encodeURIComponent('*.domain.com')));
  });
});
