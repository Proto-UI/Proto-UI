/** A whole Calendar on Flutter: its month, selection, keys and the words of its dates. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

const parts = official('base/calendar/calendar');

/** What the platform writes in English for every admitted form of a date. */
const forms = [
  ...['full', 'long', 'medium', 'short'].map((dateStyle) => ({ dateStyle })),
  ...['', 'long', 'short', 'narrow'].flatMap((weekday) =>
    ['', 'numeric', '2-digit'].flatMap((year) =>
      ['', 'numeric', '2-digit', 'long', 'short', 'narrow'].flatMap((month) =>
        ['', 'numeric', '2-digit']
          .filter((day) => (day ? !year || month : !weekday || !(year || month)))
          .map((day) =>
            Object.fromEntries(
              Object.entries({ weekday, year, month, day }).filter(([, value]) => value)
            )
          )
      )
    )
  ),
];
const englishDates = ['2026-10-05', '0999-01-31'].flatMap((civil) =>
  forms.map((options) => {
    const text = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(
      new Date(`${civil}T00:00:00Z`)
    );
    const fields = Object.entries(options).map(([name, value]) => `${name}: '${value}'`);
    return `('${civil}', ProtoDateOptions(${fields.join(', ')}), '${text}')`;
  })
);

test('a Calendar of compiled parts selects days and turns months, on Flutter', async (t) => {
  const warnings = [];
  const dart = compile(
    [
      ['Month', parts],
      ['MonthGrid', parts, 'calendarGrid'],
      ['MonthRow', parts, 'calendarRow'],
      ['MonthDay', parts, 'calendarDay'],
      ['MonthName', parts, 'calendarHeading'],
      ['DayName', parts, 'calendarWeekday'],
      ['DayNames', official('base/calendar/weekdays')],
      ['LaterMonth', official('base/calendar/next')],
    ],
    { onWarning: (warning) => warnings.push(warning.message) }
  );
  const run = project(
    t,
    'calendar',
    dart,
    `
void main() {
  final month = GlobalKey<MonthState>();
  Widget page(Widget Function(List<Widget>) root) => WidgetsApp(
        color: const Color(0xFF000000),
        builder: (_, __) => root([
          const MonthName(),
          const LaterMonth(child: Text('later')),
          MonthGrid(
            child: Column(
              children: [
                DayNames(
                  child: Row(children: [for (var i = 0; i < 7; i++) DayName(offset: i.toDouble())]),
                ),
                for (var week = 0; week < 6; week++)
                  MonthRow(
                    index: week.toDouble(),
                    child: Row(
                      children: [
                        for (var i = 0; i < 7; i++)
                          SizedBox(
                            width: 40,
                            height: 20,
                            child: MonthDay(
                              key: ValueKey(week * 7 + i),
                              offset: (week * 7 + i).toDouble(),
                            ),
                          ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ]),
      );
  Widget list(List<Widget> parts) => Column(children: parts);
  MonthDayState day(WidgetTester tester, String date) => tester
      .stateList<MonthDayState>(find.byType(MonthDay))
      .firstWhere((day) => day.handle.date == date);
  Finder at(WidgetTester tester, String date) => find.byWidget(day(tester, date).widget);

  testWidgets('a press selects, and the keys move over the edge of the month', (tester) async {
    final values = <String>[], months = <String>[];
    await tester.pumpWidget(
      page(
        (parts) => Month(
          key: month,
          defaultMonth: '2026-10',
          max: '2026-11-20',
          unavailable: const ['2026-10-31'],
          onValueChange: (change) => values.add(change.value),
          onMonthChange: (change) => months.add(change.month),
          child: list(parts),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('October 2026'), findsOneWidget);
    expect(find.text('Su'), findsOneWidget);
    expect(day(tester, '2026-09-27').handle.outside, isTrue);
    await tester.tap(at(tester, '2026-10-30'));
    await tester.pumpAndSettle();
    expect(month.currentState!.handle.value, '2026-10-30');
    expect(day(tester, '2026-10-30').handle.selected, isTrue);
    expect(values, ['2026-10-30']);

    day(tester, '2026-10-30').handle.focusSelf();
    await tester.pumpAndSettle();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await tester.pumpAndSettle();
    expect(months, ['2026-11']);
    expect(find.text('November 2026'), findsOneWidget);
    expect(day(tester, '2026-11-01').handle.focused, isTrue, reason: 'the 31st is unavailable');
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(values, ['2026-10-30', '2026-11-01']);
    await tester.tap(at(tester, '2026-11-21'));
    await tester.pumpAndSettle();
    expect(values, hasLength(2));
    await tester.tap(find.text('later'));
    await tester.pumpAndSettle();
    expect(months, ['2026-11', '2026-12']);
  });

  testWidgets('a range is open until its other end is chosen', (tester) async {
    final ranges = <(String?, String?)>[];
    await tester.pumpWidget(
      page(
        (parts) => Month(
          key: month,
          mode: 'range',
          defaultMonth: '2026-10',
          onRangeChange: (change) => ranges.add((change.range.from, change.range.to)),
          child: list(parts),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(at(tester, '2026-10-14'));
    await tester.pumpAndSettle();
    expect(month.currentState!.handle.rangeComplete, isFalse);
    expect(day(tester, '2026-10-14').handle.rangePending, isTrue);
    await tester.tap(at(tester, '2026-10-12'));
    await tester.pumpAndSettle();
    expect(ranges, [('2026-10-14', null), ('2026-10-12', '2026-10-14')]);
    expect(day(tester, '2026-10-13').handle.rangeMiddle, isTrue);
    expect(month.currentState!.handle.getRange().outcome?.value?.to, '2026-10-14');
    expect(month.currentState!.handle.requestMonth('2026-13').outcome?.value, isFalse);
  });

  testWidgets('an owner that keeps its values vetoes a day', (tester) async {
    final asked = <List<String>>[];
    await tester.pumpWidget(
      page(
        (parts) => Month(
          key: month,
          mode: 'multiple',
          values: const ['2026-10-02'],
          onValuesChange: (change) => asked.add(change.values),
          child: list(parts),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(at(tester, '2026-10-05'));
    await tester.pumpAndSettle();
    expect(asked, [
      ['2026-10-02', '2026-10-05'],
    ]);
    expect(day(tester, '2026-10-05').handle.selected, isFalse);
    expect(month.currentState!.handle.selectedCount, 1);
  });

  test('English dates are those of the web', () {
    for (final (civil, options, text) in const [
      ${englishDates.join(',\n      ')},
    ]) {
      expect(protoFormatDate(civil, 'en-US', options), text);
    }
    expect(protoFormatDate('2026-02-30', 'en-US', const ProtoDateOptions()), '');
  });

  testWidgets('the application writes other languages', (tester) async {
    final semantics = tester.ensureSemantics();
    protoDateFormat = (date, locale, options) =>
        locale == 'zh-CN' ? '\${date.year}年\${date.month}月\${options.day ?? options.dateStyle ?? ''}' : null;
    addTearDown(() => protoDateFormat = null);
    await tester.pumpWidget(
      page(
        (parts) => Month(key: month, defaultMonth: '2026-10', locale: 'zh-CN', child: list(parts)),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('2026年10月'), findsWidgets);
    final cell = tester.getSemantics(at(tester, '2026-10-05'));
    expect(cell.role, SemanticsRole.cell);
    expect(cell.label, '2026年10月full\\n5');
    semantics.dispose();
  });
}
`,
    {},
    ["import 'package:ledger_probe/proto_text.dart';"]
  );
  if (!run) return;
  assert.deepEqual(
    run.failing({
      'monthday.dart': dart['monthday.dart'].replace('!unavailable.contains(start)', 'true'),
    }),
    ['a press selects, and the keys move over the edge of the month']
  );
  assert.deepEqual(
    run.mutant('protoDateFormat?.call(date, locale, options) ??', '', 'proto_text.dart'),
    ['the application writes other languages']
  );
});
