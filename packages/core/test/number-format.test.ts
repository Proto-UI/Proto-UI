import { describe, expect, it } from 'vitest';
import type { NumberFormatOptions } from '../src/authoring';
import { canFormatNumber, formatNumber, parseNumber } from '../src/number-format';

const formats = (locale = '', options: NumberFormatOptions = {}) => ({
  write: (value: number) => formatNumber(value, locale, options),
  read: (text: string) => parseNumber(text, locale, options),
  known: canFormatNumber(locale, options),
});

describe('numbers in a locale', () => {
  it('retains legacy ungrouped decimals and distinguishes incomplete/empty/invalid input', () => {
    const format = formats();
    expect(format.write(1234.125)).toBe('1234.125');
    expect(format.read('3.')).toBe(3);
    expect(format.read('1e2')).toBe(100);
    expect(format.read(' ')).toBeNaN();
    for (const text of ['-', '.', '2oops', '0x20', 'Infinity', 'NaN', '1,234', '1e999'])
      expect(format.read(text), text).toBeNaN();
  });
  it.each(['en-US', 'de-DE', 'fr-FR', 'hi-IN', 'ar-EG', 'fa-IR', 'bn-BD', 'ja-JP'])(
    'round-trips standard decimals in %s',
    (locale) => {
      const format = formats(locale);
      for (const value of [0, -0.125, 1.5, -1234567.875, 98765.4321])
        expect(format.read(format.write(value)), format.write(value)).toBe(value);
    }
  );
  it.each([
    ['en-US', '1,234.5', 1234.5],
    ['de-DE', '1.234,5', 1234.5],
    ['fr-FR', '1\u202f234,5', 1234.5],
    ['fr-FR', '1 234,5', 1234.5],
    ['hi-IN', '12,34,567.5', 1234567.5],
    ['ar-EG', '١٬٢٣٤٫٥', 1234.5],
    ['fa-IR', '−۱۲۳٫۵', -123.5],
    ['ja-JP', '１２３.５', 123.5],
  ] as const)('parses %s %s', (locale, text, expected) => {
    const format = formats(locale);
    expect(format.read(text)).toBe(expected);
  });
  it.each([
    ['en-US', '12,34.5'],
    ['en-US', '1,,234'],
    ['en-US', '1,234.5.6'],
    ['de-DE', '1,234.5'],
    ['de-DE', '1.23'],
    ['fr-FR', '1 2 3'],
    ['hi-IN', '1,234,567'],
    ['en-US', '123garbage'],
    ['en-US', '--5'],
    ['en-US', '1 234'],
    ['en-US', '1%'],
    ['en-US', '$123'],
    ['en-US', '(123)'],
  ] as const)('refuses malformed %s %s', (locale, text) => {
    const format = formats(locale);
    expect(format.read(text)).toBeNaN();
  });
  it.each([
    ['en-US', { style: 'currency', currency: 'USD' }],
    ['de-DE', { style: 'currency', currency: 'EUR' }],
    ['de-AT', { style: 'currency', currency: 'EUR' }],
    ['fr-CH', { style: 'currency', currency: 'EUR' }],
    ['fr-FR', { style: 'currency', currency: 'EUR' }],
    ['ar-EG', { style: 'currency', currency: 'EGP' }],
    ['en-US', { style: 'currency', currency: 'USD', currencySign: 'accounting' }],
    ['en-IN', { style: 'currency', currency: 'EUR', currencySign: 'accounting' }],
    ['en-US', { style: 'currency', currency: 'USD', currencyDisplay: 'name' }],
    [
      'ru-RU',
      { style: 'currency', currency: 'RUB', currencyDisplay: 'name', maximumFractionDigits: 0 },
    ],
  ] as const)('round-trips %s currency affixes %j', (locale, options) => {
    const format = formats(locale, options);
    for (const value of 'maximumFractionDigits' in options && options.maximumFractionDigits === 0
      ? [0, 1, -1, 2, 5, 21, 1234]
      : [0, 1, -1, 1234.5, -1234.5, 1234567.75, -1234567.75])
      expect(format.read(format.write(value)), format.write(value)).toBe(value);
  });
  it.each([
    ['de-AT', '1.234,5', '12.34,5'],
    ['fr-CH', "1'234.5", "12'34.5"],
  ] as const)(
    'retains %s currency editing symbols when display precision hides fractions',
    (locale, input, malformed) => {
      for (const precision of [{ maximumFractionDigits: 0 }, { maximumSignificantDigits: 2 }]) {
        const format = formats(locale, {
          style: 'currency',
          currency: 'EUR',
          ...precision,
        });
        expect(format.read(input)).toBe(1234.5);
        expect(format.read(`-${input}`)).toBe(-1234.5);
        expect(format.read(malformed)).toBeNaN();
        expect(format.read(`${input} invalid currency`)).toBeNaN();
      }
    }
  );
  it.each(['en-US', 'de-DE', 'ar-EG', 'bn-BD'])(
    'parses %s percentages in display units',
    (locale) => {
      const format = formats(locale, { style: 'percent', maximumFractionDigits: 2 });
      expect(format.read(format.write(0.125))).toBe(0.125);
      expect(format.read('25')).toBe(0.25);
      expect(format.read(format.write(1234567.875))).toBe(1234567.875);
    }
  );
  it('limits rounding to presentation', () => {
    const format = formats('en-US', { maximumFractionDigits: 2 });
    expect(format.write(1234.56789)).toBe('1,234.57');
  });
  it.each([
    ['bad_locale', undefined],
    ['en-US', { style: 'currency' }],
    ['en-US', { maximumFractionDigits: -1 }],
  ])('reports invalid format configuration instead of throwing %s %j', (locale, options) => {
    const format = formats(locale as string, options as NumberFormatOptions);
    expect(format.known).toBe(false);
    expect(format.write(1234.5)).toBe('1234.5');
    expect(format.read('2.5')).toBe(2.5);
  });
});
