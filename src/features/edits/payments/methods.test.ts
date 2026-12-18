// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { setAppLanguage } from '../../../lib/language.ts';
import {
  bilingualName,
  fold,
  localNameIn,
  isMethodKey,
  methodById,
  methodOfKey,
  nameIn,
  nameOfKey,
  offered,
  rawKey,
  searchMethods,
  titleOfKey,
  usedIn,
} from './methods.ts';

const ids = (methods: readonly { id: string }[]) => methods.map((m) => m.id);

describe('methodOfKey', () => {
  it('finds a method by its id or by another spelling', () => {
    expect(methodOfKey('payment:visa')?.id).toBe('visa');
    expect(methodOfKey('payment:checks')?.id).toBe('cheque');
    expect(methodOfKey('payment:android_pay')?.id).toBe('google_pay');
    expect(methodOfKey('payment:coop_supercard')).toBeUndefined();
    expect(methodOfKey('visa')).toBeUndefined();
  });
});

describe('isMethodKey', () => {
  it('leaves out modifiers and the keys about all methods', () => {
    expect(isMethodKey('payment:visa')).toBe(true);
    expect(isMethodKey('payment:coop_supercard')).toBe(true);
    expect(isMethodKey('payment:cash:denominations')).toBe(false);
    expect(isMethodKey('payment:others')).toBe(false);
    expect(isMethodKey('payment:none')).toBe(false);
    expect(isMethodKey('payment:')).toBe(false);
    expect(isMethodKey('fee')).toBe(false);
  });
});

describe('nameIn', () => {
  const alipay = methodById('alipay')!.name;
  it('falls back from the reader’s tag to its script, then its language', () => {
    expect(nameIn(alipay, ['zh-TW'])).toBe('支付寶');
    expect(nameIn(alipay, ['zh-CN'])).toBe('支付宝');
    expect(nameIn(alipay, ['de-CH', 'en'])).toBe('Alipay');
    expect(nameIn(alipay, [])).toBe('Alipay');
    expect(nameIn(alipay, ['not a tag'])).toBe('Alipay');
  });

  it('is in the app’s language, not the browser’s', () => {
    expect(nameIn(alipay)).toBe('Alipay');
    setAppLanguage('zh-TW', undefined);
    try {
      expect(nameIn(alipay)).toBe('支付寶');
      expect(nameOfKey('payment:alipay', undefined, 'CN')).toBe('支付寶 · 支付宝');
    } finally {
      setAppLanguage(undefined, undefined);
    }
  });
});

describe('titleOfKey', () => {
  it('turns an unknown key into words', () => {
    expect(titleOfKey('payment:coop_supercard')).toBe('Coop Supercard');
    expect(nameOfKey('payment:coop_supercard')).toBe('Coop Supercard');
    expect(nameOfKey('payment:visa', ['en'])).toBe('Visa');
  });
});

describe('usedIn and offered', () => {
  it('knows the European Union', () => {
    const sepa = methodById('sepa')!;
    expect(sepa.regions).toContain('EU');
    expect(usedIn(sepa, 'AT')).toBe(true);
    expect(usedIn(sepa, 'US')).toBe(false);
    expect(usedIn(methodById('visa')!, undefined)).toBe(true);
  });

  it('puts the country’s own methods first', () => {
    expect(ids(offered('mobile_wallet', 'CH'))[0]).toBe('twint');
    expect(ids(offered('mobile_wallet', 'CH'))).not.toContain('paypay');
    // Elsewhere, the world's methods by use.
    expect(ids(offered('mobile_wallet', undefined))).not.toContain('twint');
    expect(ids(offered('card_network', undefined)).slice(0, 2)).toEqual(['visa', 'mastercard']);
  });

  it('never offers deprecated methods', () => {
    expect(ids(offered('card_network', 'DE'))).not.toContain('visa_electron');
  });
});

describe('fold', () => {
  it('ignores case, accents and compatibility forms', () => {
    expect(fold(' Chèque ')).toBe('cheque');
    expect(fold('ＣＨＥＱＵＥ')).toBe('cheque');
  });
});

describe('searchMethods', () => {
  it('finds by name, other names and key, in any language', () => {
    expect(ids(searchMethods('chèque', 'FR'))[0]).toBe('cheque');
    expect(ids(searchMethods('checks', 'US'))).toContain('cheque');
    expect(ids(searchMethods('PayPass', 'CH'))).toContain('mastercard_contactless');
    expect(ids(searchMethods('支付', 'CN'))).toContain('alipay');
    expect(ids(searchMethods('payment:apple', undefined))[0]).toBe('apple_pay');
  });

  it('ranks names that start with the query first, then words that do', () => {
    const found = ids(searchMethods('pay', 'CH'));
    expect(found.indexOf('paypal')).toBeGreaterThanOrEqual(0);
    expect(found.indexOf('paypal')).toBeLessThan(found.indexOf('apple_pay'));
  });

  it('finds deprecated methods only for places that have them', () => {
    expect(ids(searchMethods('visa electron', 'DE'))).not.toContain('visa_electron');
    expect(ids(searchMethods('visa electron', 'DE', new Set(['visa_electron'])))).toContain('visa_electron');
  });

  it('finds nothing for nothing', () => {
    expect(searchMethods('  ', 'CH')).toEqual([]);
  });
});

describe('rawKey', () => {
  it('takes only well-formed payment: keys', () => {
    expect(rawKey('payment:foo_bar')).toBe('payment:foo_bar');
    expect(rawKey(' payment:coop_supercard ')).toBe('payment:coop_supercard');
    expect(rawKey('Foo Bar')).toBeUndefined();
    expect(rawKey('foo_bar')).toBeUndefined();
    expect(rawKey('payment:Foo')).toBeUndefined();
    expect(rawKey('payment:foo bar')).toBeUndefined();
    expect(rawKey('payment:foo__bar')).toBeUndefined();
    expect(rawKey('payment:cash:denominations')).toBeUndefined();
    expect(rawKey('payment:lightning:operator')).toBeUndefined();
    expect(rawKey('payment:others')).toBeUndefined();
    expect(rawKey('payment:')).toBeUndefined();
  });
});

describe('localNameIn and bilingualName', () => {
  const mir = methodById('mir')!.name;
  const alipay = methodById('alipay')!.name;
  const voucher = methodById('meal_voucher')!.name;

  it('finds the name in the country’s official languages', () => {
    expect(localNameIn(mir, 'RU')).toBe('Мир');
    expect(localNameIn(alipay, 'TW')).toBe('支付寶');
    // zh in China is written in Simplified Chinese.
    expect(localNameIn(alipay, 'CN')).toBe('支付宝');
    // Switzerland's most-spoken official language first.
    expect(localNameIn(voucher, 'CH')).toBe('Essensgutschein');
    expect(localNameIn(mir, 'CH')).toBeUndefined();
    expect(localNameIn(mir, undefined)).toBeUndefined();
  });

  it('adds the local name after the reader’s, if it is different', () => {
    expect(bilingualName(mir, 'RU', ['en'])).toBe('Mir · Мир');
    expect(bilingualName(alipay, 'HK', ['de-CH'])).toBe('Alipay · 支付寶');
    expect(bilingualName(mir, 'RU', ['ru'])).toBe('Мир');
    expect(bilingualName(mir, 'DE', ['en'])).toBe('Mir');
    expect(nameOfKey('payment:troika', ['en'], 'RU')).toBe('Troika · Тройка');
    expect(nameOfKey('payment:troika', ['en'])).toBe('Troika');
  });
});
