/** A whole Calendar on Flutter: its month, selection, keys and the words of its dates. */
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

const parts = official('base/calendar/calendar');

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
  Widget page(Widget Function(List<Widget>) root, {TextDirection text = TextDirection.ltr}) =>
      Directionality(
        textDirection: text,
        child: root([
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
    expect(
      tester.getSemantics(at(tester, '2026-10-05')),
      isSemantics(role: SemanticsRole.cell, label: '2026年10月full\\n5'),
    );
    semantics.dispose();
  });
}
`,
    {},
    ["import 'package:ledger_probe/proto_text.dart';"]
  );
  if (!run) return;
});
