/** One part that writes and reads a number in a given format, and what it shows on each host. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../../src/frontend.ts';
import { produceComponentIR } from '../../src/producer.ts';

const entry = path.join(import.meta.dirname, '__number_words.proto.ts');
const source = `
  import {
    definePrototype, number, text, type NumberFormatOptions, type ReadContext,
  } from '@proto.ui/core/authoring';
  export default definePrototype({
    name: 'number-words',
    setup(def) {
      const words = { type: 'string', optional: true } as const;
      const count = { type: 'number', optional: true } as const;
      const props = def.props.define({
        value: { type: 'number', default: 0 },
        typed: { type: 'string', default: '' },
        locale: { type: 'string', default: '' },
        options: {
          type: 'object',
          optional: true,
          fields: {
            style: words,
            currency: words,
            currencyDisplay: words,
            currencySign: words,
            useGrouping: { type: 'boolean', optional: true },
            minimumIntegerDigits: count,
            minimumFractionDigits: count,
            maximumFractionDigits: count,
            minimumSignificantDigits: count,
            maximumSignificantDigits: count,
            signDisplay: words,
          },
        },
      });
      const options = (read: ReadContext): NumberFormatOptions => {
        const given = read.get(props.options);
        return given.kind === 'present' ? given.value : {};
      };
      const report = def.derive<string>('report', (read) => {
        const format = options(read);
        const locale = read.get(props.locale);
        return (
          number.format(read.get(props.value), locale, format) +
          ' ' +
          text.fromNumber(number.parse(read.get(props.typed), locale, format)) +
          (number.canFormat(locale, format) ? '' : ' unknown') +
          ' ' +
          number.format(0.256, 'en-US', { style: 'percent' })
        );
      });
      def.expose.state('report', report);
      return (r) => r.el('div', {}, [r.get(report)]);
    },
  });
`;

export function numberWords() {
  const program = createProtoProgram({
    rootNames: [entry],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: 'NumberWords' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

const usd = { style: 'currency', currency: 'USD' };
/** The number, what is typed, the format, and the text with the number read and 25.6 % after it. */
export const numberWordsCases = [
  [1234.5, '1e3', '', {}, '1234.5 1000'],
  [1234.5, '1,234.5', '', {}, '1234.5 NaN'],
  [-1234567.125, '1,234.5', 'en-US', {}, '-1,234,567.125 1234.5'],
  [1e21, '12,34', 'en-US', {}, '1,000,000,000,000,000,000,000 NaN'],
  // The shortest decimal of a number is what is rounded.
  [1.005, '.5', '', { maximumFractionDigits: 2 }, '1.01 0.5'],
  [999.995, '-$1,234.50', '', usd, '$1,000.00 -1234.5'],
  [-5, '($5.00)', '', { ...usd, currencySign: 'accounting' }, '($5.00) -5'],
  [2, 'CHF7', '', { style: 'currency', currency: 'CHF' }, 'CHF\u00a02.00 NaN'],
  [1234.5, '¥5', '', { style: 'currency', currency: 'jpy' }, '¥1,235 5'],
  [0.125, '12%', '', { style: 'percent', minimumFractionDigits: 1 }, '12.5% 0.12'],
  [98765, '１２', '', { maximumSignificantDigits: 2, useGrouping: false }, '99000 12'],
  [7, '+7', '', { minimumIntegerDigits: 3, signDisplay: 'always' }, '+007 7'],
  [0.05, '', '', { minimumSignificantDigits: 3 }, '0.0500 NaN'],
  [1234.5, '1234.5', '', { style: 'currency' }, '1234.5 1234.5 unknown'],
  [1234.5, '', 'bad_locale', {}, '1234.5 NaN unknown'],
].map(([value, typed, locale, options, report]) => [
  { value, typed, locale, options },
  `${report} 26%`,
]);

const given = (options, named) =>
  Object.entries(options).map(([name, value]) => named(name, value));

const OPTIONS = [
  ...['style', 'currency', 'currencyDisplay', 'currencySign', 'useGrouping', 'signDisplay'],
  ...['minimumIntegerDigits', 'minimumFractionDigits', 'maximumFractionDigits'],
  ...['minimumSignificantDigits', 'maximumSignificantDigits'],
];
const rust = (value) =>
  typeof value === 'undefined'
    ? 'None'
    : `Some(${typeof value === 'string' ? `"${value}".into()` : typeof value === 'number' ? `${value}f64` : value})`;

export const numberWordsRust = () =>
  `vec![\n${numberWordsCases
    .map(
      ([{ value, typed, locale, options }, expected]) =>
        `    (NumberWordsProps { value: ${value}f64, typed: ${JSON.stringify(typed)}.into(), locale: "${locale}".into(), options: Some(NumberWordsData0 { ${OPTIONS.map((name) => `${name}: ${rust(options[name])}`).join(', ')} }) }, ${JSON.stringify(expected)}),`
    )
    .join('\n')}\n]\n`;

const dart = (text) => `'${text.replaceAll('$', '\\$')}'`;
export const numberWordsDart = () => `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/number_words.dart';
import 'package:ledger_probe/proto_number.dart';

void main() {
  testWidgets('numbers in a format', (tester) async {
    final key = GlobalKey<NumberWordsState>();
    Future<void> check(double value, String typed, String locale, NumberWordsData0 options, String expected) async {
      await tester.pumpWidget(
        Directionality(
          textDirection: TextDirection.ltr,
          child: NumberWords(key: key, value: value, typed: typed, locale: locale, options: options),
        ),
      );
      expect(key.currentState!.handle.report, expected);
    }
${numberWordsCases
  .map(
    ([{ value, typed, locale, options }, expected]) =>
      `    await check(${value}, ${dart(typed)}, '${locale}', NumberWordsData0(${given(
        options,
        (name, field) => `${name}: ${typeof field === 'string' ? `'${field}'` : field}`
      ).join(', ')}), ${dart(expected)});`
  )
  .join('\n')}
    // What the application writes in its languages is also what a text is read by.
    String swap(String text) => text.split('').map((c) => switch (c) { ',' => '.', '.' => ',', _ => c }).join();
    addTearDown(() => protoNumberFormat = null);
    protoNumberFormat = (value, locale, options) => locale != 'de-DE'
        ? null
        : swap(protoNumberText(value, 'en-US', ProtoNumberOptions(
            useGrouping: options.useGrouping,
            minimumFractionDigits: options.minimumFractionDigits,
            maximumFractionDigits: options.maximumFractionDigits,
          ))) + (options.style == 'currency' ? ' €' : '');
    await check(1234.5, '-1.234,5', 'de-DE', const NumberWordsData0(), '1.234,5 -1234.5 26%');
    await check(1234.5, '1,234.5', 'de-DE', const NumberWordsData0(), '1.234,5 NaN 26%');
    const names = NumberWordsData0(style: 'currency', currency: 'EUR', currencyDisplay: 'name');
    await check(7, '8 €', 'de-DE', names, '7 € 8 26%');
    await check(7, '8', 'en-US', names, '7 8 unknown 26%');
  });
}
`;
