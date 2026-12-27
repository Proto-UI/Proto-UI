// The official Checkbox roots with their indicators, and the facts of a press, run by the real SDK.
import assert from 'node:assert/strict';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';

test('the official Checkbox roots toggle, announce themselves and leave Enter alone in the SDK', async (t) => {
  const probe = '/virtual/press.proto.ts';
  const libraries = {
    Base: 'base',
    Brutalist: 'brutalist',
    Duostrap: 'duostrap',
    Shadcn: 'shadcn',
  };
  const files = compile(
    [
      ['PressProbe', probe, 'default'],
      ...Object.entries(libraries).flatMap(([name, library]) => [
        [`${name}Checkbox`, official(`${library}/checkbox/root`)],
        ...(name === 'Base'
          ? []
          : [[`${name}Indicator`, official(`${library}/checkbox/indicator`)]]),
      ]),
    ],
    {
      sources: {
        [probe]: `
import { asFocusable, definePrototype, type PressCommitFacts } from '@proto.ui/core/authoring';
export default definePrototype({
  rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'press-probe',
  setup(def) {
    const focus = asFocusable();
    const press = def.expose.event<string>('press');
    def.event.on('press.commit', def.action('commit', (run, facts: PressCommitFacts) => {
      run.emit(press, facts.shiftKey ? 'shift ' + facts.key : facts.key);
    }));
    def.expose.method('focusSelf', focus.focusSelf);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`,
      },
    }
  );
  const run = project(
    t,
    'checkbox',
    files,
    `
void main() {
  late List<String> log;
  setUp(() => log = []);
  Widget app(Widget child) => WidgetsApp(
    color: const Color(0xFF000000),
    builder: (_, __) => Center(child: child),
  );
  Widget box({
    bool required = false,
    bool? indeterminate,
    bool disabled = false,
    bool readOnly = false,
  }) => app(
    BaseCheckbox(
      required: required,
      defaultIndeterminate: indeterminate,
      disabled: disabled,
      readOnly: readOnly,
      onCheckedChange: (change) => log.add('\${change.checked}'),
      child: const Text('Terms'),
    ),
  );
  BaseCheckboxState state(WidgetTester tester) => tester.state(find.byType(BaseCheckbox));

  testWidgets('a tap and Space toggle', (tester) async {
    await tester.pumpWidget(box());
    await tester.tap(find.byType(BaseCheckbox));
    await tester.pump();
    expect(state(tester).handle.checked, isTrue);
    state(tester).handle.focusSelf();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.space);
    await tester.pump();
    expect(state(tester).handle.checked, isFalse);
    expect(log, ['true', 'false']);
  });
  testWidgets('Enter leaves it alone', (tester) async {
    await tester.pumpWidget(box());
    state(tester).handle.focusSelf();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.sendKeyEvent(LogicalKeyboardKey.numpadEnter);
    expect(log, isEmpty);
  });
  testWidgets('a disabled or read-only one keeps its value', (tester) async {
    for (final disabled in [true, false]) {
      await tester.pumpWidget(box(disabled: disabled, readOnly: !disabled));
      await tester.pump();
      await tester.tap(find.byType(BaseCheckbox));
      await tester.pump();
    }
    expect(log, isEmpty);
  });
  testWidgets('a disabled one says so, and its tap action does nothing', (tester) async {
    final semantics = tester.ensureSemantics();
    await tester.pumpWidget(box(disabled: true));
    await tester.pump();
    expect(
      tester.getSemantics(find.text('Terms')),
      isSemantics(
        label: 'Terms',
        hasCheckedState: true,
        hasEnabledState: true,
        isEnabled: false,
        hasTapAction: true,
      ),
    );
    tester.semantics.performAction(find.semantics.byLabel('Terms'), SemanticsAction.tap);
    await tester.pump();
    expect(log, isEmpty);
    semantics.dispose();
  });
  testWidgets('it announces its state', (tester) async {
    final semantics = tester.ensureSemantics();
    SemanticsNode node() => tester.getSemantics(find.text('Terms'));
    await tester.pumpWidget(box(required: true, indeterminate: true));
    await tester.pump();
    expect(
      node(),
      isSemantics(
        label: 'Terms',
        hasCheckedState: true,
        isChecked: false,
        isCheckStateMixed: true,
        hasRequiredState: true,
        isRequired: true,
      ),
    );
    tester.semantics.tap(find.semantics.byLabel('Terms'));
    await tester.pump();
    expect(node(), isSemantics(hasCheckedState: true, isChecked: true, isCheckStateMixed: false));
    expect(log, ['true']);
    semantics.dispose();
  });
  testWidgets('a press says which key it was', (tester) async {
    await tester.pumpWidget(app(PressProbe(onPress: log.add, child: const Text('Press'))));
    await tester.tap(find.text('Press'));
    tester.state<PressProbeState>(find.byType(PressProbe)).handle.focusSelf();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
    await tester.tap(find.text('Press'));
    await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.space);
    Actions.invoke(FocusManager.instance.primaryFocus!.context!, const ActivateIntent());
    expect(log, ['', 'Enter', 'shift ', ' ', '']);
  });
  testWidgets('a drawn tick shows only while its root is checked', (tester) async {
    for (final part in const [
      BrutalistCheckbox(child: BrutalistIndicator()),
      DuostrapCheckbox(child: DuostrapIndicator()),
      ShadcnCheckbox(child: ShadcnIndicator()),
    ]) {
      await tester.pumpWidget(app(SizedBox.square(dimension: 20, child: part)));
      await tester.pump();
      RenderObject glyph() => tester.renderObject(
        find.descendant(of: find.byWidget(part), matching: find.byType(CustomPaint)),
      );
      expect(glyph(), isNot(paints..path()), reason: '\$part');
      await tester.tapAt(tester.getCenter(find.byWidget(part)));
      await tester.pump();
      expect(glyph(), paints..path(), reason: '\$part');
    }
  });
}
`
  );
  if (!run) return;
  assert.deepEqual(run.mutant('onPress?.call(event?.call())', 'onPress?.call(null)'), [
    'Enter leaves it alone',
    'a press says which key it was',
  ]);
  const root = files['basecheckbox.dart'];
  assert.match(root, /isRequired: _required,/);
  assert.deepEqual(
    run.failing({ 'basecheckbox.dart': root.replace('isRequired: _required,', '') }),
    ['it announces its state']
  );
  assert.deepEqual(
    run.failing({ 'basecheckbox.dart': root.replace('excludeFromSemantics: true,', '') }),
    ['a disabled one says so, and its tap action does nothing', 'it announces its state']
  );
});
