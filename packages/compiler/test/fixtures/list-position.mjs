/** One authored part with every list operation by position, and what it reports on each host. */
import { authoredSource } from './authoring-source.mjs';

export const listPosition = () =>
  authoredSource(
    new URL('./authoring-list-position/positions.proto.ts.txt', import.meta.url),
    'ListPosition',
    'default'
  );

const full = { values: [1.5, 2, 4], labels: ['a', 'b', 'c'] };
const empty = { values: [], labels: [] };
const kept = 'with 3(1.5 2 4)3(a b c) without 3(1.5 2 4)3(a b c)';

export const listPositionCases = [
  [
    { ...full, index: 1, kind: 'given' },
    '2 b with 3(1.5 7 4)3(a z c) without 2(1.5 4 -1)2(a c ) sum 1.5 take 2(1.5 8 -1) twice 6 joined a, b, c',
  ],
  // -0 is the first position.
  [
    { ...full, index: 0, kind: 'negative' },
    '1.5 a with 3(7 2 4)3(z b c) without 2(2 4 -1)2(b c ) sum 0 take 1(8 -1 -1) twice 6 joined a, b, c',
  ],
  [
    { ...full, index: 1, kind: 'negative' },
    `9 none ${kept} sum 0 take 1(8 -1 -1) twice 6 joined a, b, c`,
  ],
  [
    { ...full, index: 3, kind: 'given' },
    `9 none ${kept} sum 7.5 take 4(1.5 2 4) twice 6 joined a, b, c`,
  ],
  [
    { ...full, index: 1.5, kind: 'given' },
    `9 none ${kept} sum 1.5 take 2(1.5 8 -1) twice 6 joined a, b, c`,
  ],
  [
    { ...full, index: 0, kind: 'nan' },
    `9 none ${kept} sum 0 take 1(8 -1 -1) twice 6 joined a, b, c`,
  ],
  [
    { ...empty, index: 0, kind: 'given' },
    '9 none with 0(-1 -1 -1)0(  ) without 0(-1 -1 -1)0(  ) sum 0 take 1(8 -1 -1) twice 0 joined ',
  ],
];

const f64 = (value) => value.toFixed(1);
const strings = (values) => values.map((value) => `'${value}'`).join(', ');

export const listPositionRust = () =>
  `vec![\n${listPositionCases
    .map(
      ([{ values, labels, index, kind }, expected]) =>
        `    (ListPositionProps { values: vec![${values.map(f64).join(', ')}], labels: vec![${labels
          .map((label) => `"${label}".into()`)
          .join(
            ', '
          )}], index: ${f64(index)}, zero: 0.0, kind: "${kind}".into() }, ${JSON.stringify(expected)}),`
    )
    .join('\n')}\n]\n`;

export const listPositionDart = () => `import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ledger_probe/list_position.dart';

void main() {
  testWidgets('list operations by position', (tester) async {
    final key = GlobalKey<ListPositionState>();
    Future<void> check(List<double> values, List<String> labels, double index, String kind, String expected) async {
      await tester.pumpWidget(
        Directionality(
          textDirection: TextDirection.ltr,
          child: ListPosition(key: key, values: values, labels: labels, index: index, zero: 0, kind: kind),
        ),
      );
      expect(key.currentState!.handle.report, expected);
    }
${listPositionCases
  .map(
    ([{ values, labels, index, kind }, expected]) =>
      `    await check([${values.map(f64).join(', ')}], [${strings(labels)}], ${f64(index)}, '${kind}', '${expected}');`
  )
  .join('\n')}
  });
}
`;
