import type { NumberFormatOptions } from './authoring-types';

interface NumberFormat {
  readonly valid: boolean;
  format(value: number): string;
  /** NaN when the text is no number in this format. */
  parse(text: string): number;
}

const plain = (valid: boolean): NumberFormat => ({
  valid,
  format: String,
  parse(text) {
    const input = text.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(input)) return NaN;
    const value = Number(input);
    return Number.isFinite(value) ? value : NaN;
  },
});
// Direction marks are presentation, not number syntax. Space grouping has the
// same meaning when copied from narrow/no-break-space formatted output.
const clean = (text: string) =>
  text.replace(/[\u061c\u200e\u200f]/g, '').replace(/[\u00a0\u202f]/g, ' ');

/** A format of one language. Text that no such format can read or write stays as JavaScript has it. */
function createNumberFormat(locale: string, options: NumberFormatOptions): NumberFormat {
  const stated = Object.entries(options).filter(([, value]) => value !== undefined);
  if (!locale && !stated.length) return plain(true);
  try {
    const formatter = new Intl.NumberFormat(locale || 'en-US', {
      ...(!options.style || options.style === 'decimal' ? { maximumFractionDigits: 20 } : {}),
      ...(Object.fromEntries(stated) as Intl.NumberFormatOptions),
    });
    const resolved = formatter.resolvedOptions();
    // Numeric symbols and group widths can depend on style, not only locale:
    // fr-CH currency uses a different decimal separator, and Bengali percent
    // uses groups of three rather than its decimal 3/2 pattern. Probe the
    // selected style with an explicit fraction so display rounding cannot hide
    // the editing separator (including percent's integer-scaled probe).
    const symbols = new Intl.NumberFormat(resolved.locale, {
      style: resolved.style,
      ...(resolved.style === 'currency'
        ? {
            currency: resolved.currency,
            currencyDisplay: resolved.currencyDisplay,
            currencySign: resolved.currencySign,
          }
        : {}),
      useGrouping: true,
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    }).formatToParts(-1234567890123.45);
    const decimal = clean(symbols.find((part) => part.type === 'decimal')?.value ?? '.');
    const group = clean(symbols.find((part) => part.type === 'group')?.value ?? ',');
    const minus = clean(symbols.find((part) => part.type === 'minusSign')?.value ?? '-');
    const groups = symbols
      .filter((part) => part.type === 'integer')
      .map((part) => [...part.value].length);
    const primary = groups.at(-1) ?? 3;
    const secondary = groups.at(-2) ?? primary;
    const digitFormatter = new Intl.NumberFormat(resolved.locale, { useGrouping: false });
    const digits = new Map<string, string>();
    for (let n = 0; n < 10; n++) digits.set(clean(digitFormatter.format(n)), String(n));
    const affixes = (value: number) => {
      const parts = formatter.formatToParts(value);
      const first = parts.findIndex((part) => part.type === 'integer');
      let last = parts.length - 1;
      while (last >= 0 && !['integer', 'fraction'].includes(parts[last]!.type)) last--;
      return {
        prefix: clean(
          parts
            .slice(0, first)
            .map((part) => part.value)
            .join('')
        ),
        suffix: clean(
          parts
            .slice(last + 1)
            .map((part) => part.value)
            .join('')
        ),
      };
    };
    const parseDigits = (text: string) => {
      let result = '';
      for (const char of text) {
        const mapped = digits.get(char);
        if (mapped !== undefined) result += mapped;
        else if (char >= '\uff10' && char <= '\uff19')
          result += String(char.charCodeAt(0) - 0xff10);
        else result += char;
      }
      return result;
    };
    const numeric = (text: string): number => {
      let source = parseDigits(text);
      let negative = false;
      if (source.startsWith(minus) || source.startsWith('-') || source.startsWith('\u2212')) {
        negative = true;
        source = source.slice(source.startsWith(minus) ? minus.length : 1);
      } else if (source.startsWith('+')) {
        source = source.slice(1);
      }
      const parts = source.split(decimal);
      if (parts.length > 2) return NaN;
      const [integer, fraction] = parts;
      // String.split always supplies a first element, including for an empty string.
      const chunks = integer!.split(group);
      if (
        chunks.length > 1 &&
        (!chunks.every((chunk) => /^\d+$/.test(chunk)) ||
          chunks.at(-1)!.length !== primary ||
          chunks.slice(1, -1).some((chunk) => chunk.length !== secondary) ||
          chunks[0]!.length < 1 ||
          chunks[0]!.length > secondary)
      )
        return NaN;
      const whole = chunks.join('');
      if (!/^\d*$/.test(whole) || (fraction !== undefined && !/^\d*$/.test(fraction))) return NaN;
      if (!whole && !fraction) return NaN;
      const scaled = Number(`${negative ? '-' : ''}${whole || '0'}.${fraction ?? ''}`);
      const value = resolved.style === 'percent' ? scaled / 100 : scaled;
      return Number.isFinite(value) ? value : NaN;
    };
    return {
      valid: true,
      format: (value) => (Number.isFinite(value) ? formatter.format(value) : String(value)),
      parse(text) {
        const source = clean(text).trim();
        // Raw localized digits are useful while editing currency/percent fields.
        const raw = numeric(source);
        if (!Number.isNaN(raw)) return raw;
        const characters = [...source];
        const isDigit = (char: string) => digits.has(char) || /^[0-9\uff10-\uff19]$/.test(char);
        const first = characters.findIndex(isDigit);
        if (first < 0) return NaN;
        let last = characters.length - 1;
        while (last >= first && !isDigit(characters[last]!)) last--;
        if (last < first) return NaN;
        const result = numeric(characters.slice(first, last + 1).join(''));
        if (Number.isNaN(result)) return NaN;
        const actualPrefix = characters.slice(0, first).join('');
        const actualSuffix = characters.slice(last + 1).join('');
        // Validate the exact affixes for this value, including locale plural
        // currency names and accounting signs. Arbitrary adornments are never
        // stripped into another valid number.
        for (const sign of [1, -1]) {
          const value = sign * result;
          const expected = affixes(value);
          if (actualPrefix === expected.prefix && actualSuffix === expected.suffix) return value;
        }
        return NaN;
      },
    };
  } catch {
    return plain(false);
  }
}

/** The formats in use. Building one is expensive, and a page needs few. */
const formats = new Map<string, NumberFormat>();
function numberFormat(locale: string, options: NumberFormatOptions): NumberFormat {
  const key = JSON.stringify([locale, options]);
  let format = formats.get(key);
  if (!format) {
    if (formats.size >= 32) formats.clear();
    formats.set(key, (format = createNumberFormat(locale, options)));
  }
  return format;
}

/** `value` in the words of `locale`. Without a locale and options it is the text of JavaScript. */
export const formatNumber = (value: number, locale: string, options: NumberFormatOptions): string =>
  numberFormat(locale, options).format(value);

/** The number that `text` writes in that format, or NaN. Digits without their adornments count too. */
export const parseNumber = (text: string, locale: string, options: NumberFormatOptions): number =>
  numberFormat(locale, options).parse(text);

/** Whether there is such a format. Without one a number is written and read as JavaScript does. */
export const canFormatNumber = (locale: string, options: NumberFormatOptions): boolean =>
  numberFormat(locale, options).valid;
