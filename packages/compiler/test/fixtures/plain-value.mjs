/** One authored part with a value of every kind a form can hold, and what it reports on each host. */
import { authoredSource } from './authoring-source.mjs';

export const plainValue = () =>
  authoredSource(
    new URL('./authoring-plain-value/values.proto.ts.txt', import.meta.url),
    'PlainValue',
    'default'
  );

const given = { words: 'a', amount: 1, on: false, labels: ['a'], values: [1] };
const report = (empty, length, is) =>
  `empty ${empty} length ${length} same yes ${['null', 'text', 'number', 'texts', 'numbers']
    .map((kind) => `${kind} ${is.includes(kind) ? 'yes' : 'no'}`)
    .join(' ')}`;

export const plainValueCases = [
  [{ ...given, kind: 'none' }, report('yes', -1, ['null'])],
  [{ ...given, kind: 'text' }, report('no', 1, ['text'])],
  // The length counts UTF-16 units.
  [{ ...given, kind: 'text', words: '😀' }, report('no', 2, ['text'])],
  [{ ...given, kind: 'text', words: '' }, report('yes', 0, ['text'])],
  [{ ...given, kind: 'number' }, report('no', -1, ['number'])],
  // Zero is an answer, and an unticked box is none.
  [{ ...given, kind: 'number', amount: 0 }, report('no', -1, ['number'])],
  [{ ...given, kind: 'nan' }, report('no', -1, [])],
  [{ ...given, kind: 'boolean', on: true }, report('no', -1, [])],
  [{ ...given, kind: 'boolean' }, report('yes', -1, [])],
  [{ ...given, kind: 'texts', labels: ['a', ''] }, report('no', -1, ['texts'])],
  [{ ...given, kind: 'texts', labels: [] }, report('yes', -1, ['texts'])],
  [{ ...given, kind: 'numbers', values: [0, 2] }, report('no', -1, ['numbers'])],
];

const f64 = (value) => value.toFixed(1);

export const plainValueRust = () =>
  `vec![\n${plainValueCases
    .map(
      ([{ kind, words, amount, on, labels, values }, expected]) =>
        `    (PlainValueProps { kind: "${kind}".into(), words: "${words}".into(), amount: ${f64(amount)}, zero: 0.0, on: ${on}, labels: vec![${labels
          .map((label) => `"${label}".into()`)
          .join(', ')}], values: vec![${values.map(f64).join(', ')}] }, "${expected}"),`
    )
    .join('\n')}\n]\n`;

export const plainValueDart = () => `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/plain_value.dart';

void main() {
  testWidgets('a value of every kind', (tester) async {
    final key = GlobalKey<PlainValueState>();
    Future<void> check(String kind, String words, double amount, bool on, List<String> labels, List<double> values, String expected) async {
      await tester.pumpWidget(
        Directionality(
          textDirection: TextDirection.ltr,
          child: PlainValue(key: key, kind: kind, words: words, amount: amount, zero: 0, on: on, labels: labels, values: values),
        ),
      );
      expect(key.currentState!.handle.report, expected);
    }
${plainValueCases
  .map(
    ([{ kind, words, amount, on, labels, values }, expected]) =>
      `    await check('${kind}', '${words}', ${f64(amount)}, ${on}, [${labels
        .map((label) => `'${label}'`)
        .join(', ')}], [${values.map(f64).join(', ')}], '${expected}');`
  )
  .join('\n')}
  });
}
`;
