// The official Checkbox roots with their indicators, and the facts of a press, run by the real SDK.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { compile, official, project } from './fixtures/flutter-parts.mjs';
import { FIELD_PROBE, fieldProbe, OTP_PROBE, otpProbe } from './fixtures/field-probe.mjs';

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
  name: 'press-probe',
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

test('official Checkbox Group parts commit label focus and route requests to their own root in the SDK', (t) => {
  const probe = '/virtual/focus-request.proto.ts';
  const files = compile(
    [
      ['FocusRequest', probe, 'default'],
      ['BaseLabel', official('base/label/root'), 'default'],
      ...Object.entries({
        Base: 'base',
        Brutalist: 'brutalist',
        Duostrap: 'duostrap',
        LiquidGlass: 'liquid-glass',
        Shadcn: 'shadcn',
      }).flatMap(([name, library]) => [
        [`${name}Item`, official(`${library}/checkbox-group/item`)],
        [`${name}All`, official(`${library}/checkbox-group/all`)],
      ]),
    ],
    {
      sources: {
        [probe]: `
import { asFocusable, asControlLabel, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'focus-request',
  setup(def) {
    const props = def.props.define({
      request: { type: 'boolean', default: false },
      disable: { type: 'boolean', default: false },
    });
    const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
    const focus = asFocusable();
    focus.configure({ disabled });
    def.expose.state('focused', focus.focused);
    asControlLabel().target(def.action('activate', (run) => {
      if (!run.get(props.request)) return;
      run.set(disabled, run.get(props.disable));
      run.focusSelf({ reason: 'pointer' });
    }));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`,
      },
    }
  );
  project(
    t,
    'checkbox_group',
    files,
    `
import 'package:ledger_probe/proto_support.dart';

class GroupOwner implements BaseCheckboxGroupRootPart {
  final requests = <String>[];
  @override
  void requestToggle(String value) => requests.add(value);
  @override
  void requestAll() => requests.add('all');
  @override
  void familyItemsChanged() {}
  @override
  void familyFocus() {}
}

Widget app(Widget child) => WidgetsApp(
  color: const Color(0xFF000000),
  builder: (_, __) => child,
);

void main() {
  testWidgets('a label focuses its item or all without changing controlled state', (tester) async {
    final owner = GroupOwner();
    final parts = BaseCheckboxGroupParts();
    final item = InstanceAssociations(controlLabel: ControlLabelRef());
    final all = InstanceAssociations(controlLabel: ControlLabelRef());
    CheckboxGroupContextData1 group({bool disabled = false, bool readOnly = false}) =>
        CheckboxGroupContextData1(
          checked: false, indeterminate: true, disabled: disabled, readOnly: readOnly,
          value: ['tea'],
        );
    final controller = checkboxGroupContext.createProvider(group());
    final disableItem = ValueNotifier(false);
    addTearDown(controller.dispose);
    addTearDown(disableItem.dispose);
    await tester.pumpWidget(app(Builder(builder: (context) {
      parts.root.join(context, owner);
      return ProtoPartScope(
        parts: parts,
        child: checkboxGroupContext.provide(
          provider: controller,
          child: Column(children: [
            BaseLabel(instanceAssociations: item, child: const Text('Tea')),
            ValueListenableBuilder<bool>(
              valueListenable: disableItem,
              builder: (_, disabled, __) => BaseItem(instanceAssociations: item,
                value: 'tea', disabled: disabled, child: const Text('Item')),
            ),
            BaseLabel(instanceAssociations: all, child: const Text('Select all')),
            BaseAll(instanceAssociations: all, child: const Text('All')),
          ]),
        ),
      );
    })));
    await tester.pumpAndSettle();
    final leaf = tester.state<BaseItemState>(find.byType(BaseItem)).handle;
    final aggregate = tester.state<BaseAllState>(find.byType(BaseAll)).handle;
    expect(leaf.checked, isTrue);
    expect(leaf.indeterminate, isFalse);
    expect(aggregate.indeterminate, isTrue);
    await tester.tap(find.text('Tea'));
    await tester.pumpAndSettle();
    expect(leaf.focused, isTrue);
    expect(owner.requests, ['tea']);
    expect(leaf.checked, isTrue);
    await tester.tap(find.text('Select all'));
    await tester.pumpAndSettle();
    expect(leaf.focused, isFalse);
    expect(aggregate.focused, isTrue);
    expect(owner.requests, ['tea', 'all']);
    controller.publish(group(readOnly: true));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Tea'));
    await tester.pumpAndSettle();
    expect(leaf.focused, isTrue);
    expect(owner.requests, ['tea', 'all']);
    controller.publish(group(disabled: true));
    await tester.pumpAndSettle();
    expect(leaf.focused, isFalse);
    expect(aggregate.focused, isFalse);
    expect(Focus.of(tester.element(find.text('All'))).hasPrimaryFocus, isFalse);
    await tester.tap(find.text('Select all'));
    await tester.pumpAndSettle();
    expect(aggregate.focused, isFalse);
    expect(owner.requests, ['tea', 'all']);

    controller.publish(group(readOnly: true));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Select all'));
    await tester.pumpAndSettle();
    disableItem.value = true;
    await tester.pumpAndSettle();
    await tester.tap(find.text('Tea'));
    await tester.pumpAndSettle();
    expect(leaf.disabled, isTrue);
    expect(aggregate.focused, isTrue);
    expect(Focus.of(tester.element(find.text('All'))).hasPrimaryFocus, isTrue);
    expect(owner.requests, ['tea', 'all']);
  });

  testWidgets('a skipped request or a disabled commit never takes focus', (tester) async {
    for (final (request, disable) in [(false, false), (true, true), (true, false)]) {
      final link = InstanceAssociations(controlLabel: ControlLabelRef());
      await tester.pumpWidget(app(Column(children: [
        BaseLabel(instanceAssociations: link, child: const Text('Name')),
        FocusRequest(key: UniqueKey(), request: request, disable: disable,
          instanceAssociations: link, child: const Text('Target')),
      ])));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Name'));
      await tester.pumpAndSettle();
      final state = tester.state<FocusRequestState>(find.byType(FocusRequest));
      expect(state.handle.focused, request && !disable);
      expect(Focus.of(tester.element(find.text('Target'))).hasPrimaryFocus, request && !disable);
    }
  });
}
`
  );
});

test('only an explicit preventScroll request warns about the Flutter focus option', () => {
  const file = '/virtual/focus-options.proto.ts';
  const source = `
import { asFocusable, definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'focus-options',
  setup(def) {
    asFocusable();
    def.expose.action('request', def.action('request', (run) => {
      run.focusSelf();
      run.focusSelf({ reason: 'pointer' });
      run.focusSelf({ preventScroll: false });
      run.focusSelf({ preventScroll: true });
    }));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`;
  const warnings = [];
  compile([['FocusOptions', file, 'default']], {
    sources: { [file]: source },
    onWarning: (warning) => warnings.push(warning),
  });
  assert.equal(warnings.length, 1);
  const [warning] = warnings;
  assert.equal(warning.code, 'host-unexpressed');
  assert.equal(warning.category, 'host-limit');
  assert.match(warning.message, /focusSelf preventScroll/);
  assert.equal(warning.source.file, 'focus-options.proto.ts');
  assert.match(source.slice(warning.source.start, warning.source.end), /preventScroll: true/);
});

test('a control takes the policy of its Field and reports to it on Flutter', (t) => {
  const probe = path.resolve(import.meta.dirname, '../../..', FIELD_PROBE);
  const files = compile(
    [
      ['FieldProbe', probe],
      ['FieldLabel', official('base/field/label')],
      ['FieldControl', official('base/field/control')],
      ['FieldTextarea', official('base/field/textarea')],
      ['FieldCheckbox', official('base/field/checkbox')],
      ['FieldSwitch', official('base/field/switch')],
    ],
    { sources: { [probe]: fieldProbe }, onWarning: () => {} }
  );
  const run = project(
    t,
    'field_text',
    files,
    `
void main() {
  Future<void> mount(WidgetTester tester, Widget control, bool locked) async {
    await tester.pumpWidget(
      MaterialApp(
        home: FieldProbe(
          key: UniqueKey(),
          locked: locked,
          longest: 9,
          child: Material(
            child: Column(
              children: [const FieldLabel(child: Text('Name')), control],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<String> use(WidgetTester tester, Widget control, {bool locked = false}) async {
    await mount(tester, control, locked);
    final editor = find.byType(EditableText);
    expect(tester.widget<EditableText>(editor).readOnly, locked);
    await tester.tap(find.text('Name'));
    await tester.pumpAndSettle();
    final focus = tester.widget<EditableText>(editor).focusNode;
    expect(focus.hasFocus, isTrue);
    if (!locked) {
      await tester.enterText(editor, 'longer than nine');
      await tester.pumpAndSettle();
      expect(tester.widget<EditableText>(editor).controller.text, 'longer th');
    }
    focus.unfocus();
    await tester.pumpAndSettle();
    return tester.widget<Text>(find.textContaining('blur')).data!.trim();
  }

  for (final (name, control) in const [
    ('checkbox', FieldCheckbox(child: Text('box'))),
    ('switch', FieldSwitch(child: Text('box'))),
  ]) {
    testWidgets('$name reports its choices', (tester) async {
      for (final locked in [false, true]) {
        await mount(tester, control, locked);
        final log = find.byType(Text).first;
        for (final target in ['Name', 'box']) {
          await tester.tap(find.text(target));
          await tester.pumpAndSettle();
        }
        final heard = tester.widget<Text>(log).data!.trim();
        expect(heard, locked ? '' : 'change change');
      }
    });
  }

  for (final (name, control) in [
    ('control', const FieldControl(defaultValue: 'ab')),
    ('textarea', const FieldTextarea(defaultValue: 'ab')),
  ]) {
    testWidgets('$name reports edits and the lost focus', (tester) async {
      expect(await use(tester, control), 'input change blur');
      expect(await use(tester, control, locked: true), 'blur');
    });
  }
}
`,
    {},
    ["import 'package:flutter/material.dart' show Material, MaterialApp;"]
  );
  if (!run) return;
  assert.deepEqual(
    run.failing({
      'fieldcontrol.dart': files['fieldcontrol.dart'].replaceAll('.requestFocus()', '.unfocus()'),
    }),
    ['control reports edits and the lost focus']
  );
});

test('a Field judges its control when it is left and waits for the application on Flutter', (t) => {
  const files = compile(
    [
      ['FieldRoot', official('base/field/root')],
      ['FieldControl', official('base/field/control')],
      ['FieldError', official('base/field/error')],
    ],
    { onWarning: () => {} }
  );
  const result = files['fieldroot.dart'].match(/bool> resolveValidation\([^,]+,\s+(\w+) /)[1];
  const run = project(
    t,
    'field_root',
    files,
    `
void main() {
  testWidgets('a field is judged when it is left', (tester) async {
    final key = GlobalKey<FieldRootState>();
    final said = <String>[];
    var request = '';
    await tester.pumpWidget(
      MaterialApp(
        home: FieldRoot(
          key: key,
          required: true,
          minLength: 2,
          externalValidation: true,
          onValidationRequest: (event) {
            request = event.requestId;
            said.add('ask \${event.value} \${event.reason}');
          },
          onValidityChange: (event) => said.add('\${event.status} \${event.flags.join()}'),
          child: const Material(
            child: Column(
              children: [FieldControl(defaultValue: ''), FieldError()],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(said, isEmpty);
    final field = key.currentState!.handle;
    final editor = find.byType(EditableText);
    Future<List<String>> leave(String text) async {
      expect(field.focusControl().outcome?.value, isTrue);
      await tester.pumpAndSettle();
      await tester.enterText(editor, text);
      await tester.pumpAndSettle();
      tester.widget<EditableText>(editor).focusNode.unfocus();
      await tester.pumpAndSettle();
      final heard = [...said];
      said.clear();
      return heard;
    }

    expect(await leave(''), ['invalid valueMissing']);
    expect(find.text('This field is required.'), findsOneWidget);
    expect(await leave('a'), ['invalid tooShort']);
    expect(await leave('ab'), ['ask ab blur']);
    expect(find.text('This field is required.'), findsNothing);
    final answer = ${result}(invalid: true, errors: const ['Taken']);
    expect(field.resolveValidation('another', answer).outcome?.value, isFalse);
    expect(field.resolveValidation(request, answer).outcome?.value, isTrue);
    await tester.pumpAndSettle();
    expect(said, ['invalid customError']);
    expect(find.text('Taken'), findsOneWidget);
    field.resetValidation();
    await tester.pumpAndSettle();
    expect(find.text('Taken'), findsNothing);
  });
}
`,
    {},
    ["import 'package:flutter/material.dart' show Material, MaterialApp;"]
  );
  if (!run) return;
  assert.deepEqual(
    run.failing({
      'fieldroot.dart': files['fieldroot.dart'].replaceAll("== 'blur'", "== 'left'"),
    }),
    ['a field is judged when it is left']
  );
});

test('a Form gathers, refuses, submits and resets the values of its Fields on Flutter', (t) => {
  const files = compile(
    [
      ['FormRoot', official('base/form/root')],
      // Flutter has a FormField of its own.
      ['NamedField', official('base/form/field')],
      ['FieldControl', official('base/field/control')],
    ],
    { onWarning: () => {} }
  );
  const run = project(
    t,
    'form_root',
    files,
    `
void main() {
  testWidgets('a form speaks for its fields', (tester) async {
    final key = GlobalKey<FormRootState>();
    final said = <Object?>[];
    await tester.pumpWidget(
      MaterialApp(
        home: FormRoot(
          key: key,
          onSubmit: (event) => said.add(event.values),
          onInvalid: (event) => said.add(event.names),
          onReset: (event) => said.add('reset'),
          child: Material(
            child: Column(
              children: [
                NamedField(name: 'name', required: true, child: const FieldControl(defaultValue: '')),
                NamedField(name: 'nick', child: const FieldControl(defaultValue: 'x')),
                NamedField(child: const FieldControl(defaultValue: 'nameless')),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final form = key.currentState!.handle;
    final editors = find.byType(EditableText);
    String text(int at) => tester.widget<EditableText>(editors.at(at)).controller.text;
    Future<List<Object?>> after() async {
      await tester.pumpAndSettle();
      final heard = [...said];
      said.clear();
      return heard;
    }

    expect(await after(), isEmpty);
    expect(form.getValues().outcome?.value, {'name': '', 'nick': 'x'});
    expect(form.requestSubmit().outcome?.value, isTrue);
    expect(await after(), [
      ['name'],
    ]);
    expect(tester.widget<EditableText>(editors.at(0)).focusNode.hasFocus, isTrue);
    await tester.enterText(editors.at(0), 'a');
    expect(await after(), isEmpty);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    expect(await after(), [
      {'name': 'a', 'nick': 'x'},
    ]);
    form.requestReset();
    expect(await after(), ['reset']);
    expect([text(0), text(1), text(2)], ['', 'x', 'nameless']);
  });
}
`,
    {},
    [
      "import 'package:flutter/material.dart' show Material, MaterialApp;",
      "import 'package:flutter/services.dart' show LogicalKeyboardKey;",
    ]
  );
  if (!run) return;
  assert.deepEqual(
    run.failing({
      'namedfield.dart': files['namedfield.dart'].replaceAll("? 'valid'", "? 'invalid'"),
    }),
    ['a form speaks for its fields']
  );
});

test('a one-time code is typed into one field and drawn by its slots on Flutter', (t) => {
  const [probe, slot] = [FIELD_PROBE, OTP_PROBE].map((file) =>
    path.resolve(import.meta.dirname, '../../..', file)
  );
  const files = compile(
    [
      ['FieldProbe', probe],
      ['OtpRoot', official('base/input-otp/root')],
      ['OtpControl', official('base/input-otp/control')],
      ['OtpProbe', slot],
    ],
    { sources: { [probe]: fieldProbe, [slot]: otpProbe }, onWarning: () => {} }
  );
  const run = project(
    t,
    'one_time_code',
    files,
    `
void main() {
  testWidgets('a code', (tester) async {
    final said = <String>[];
    await tester.pumpWidget(
      MaterialApp(
        home: FieldProbe(
          child: Material(
            child: OtpRoot(
              length: 3,
              onValueChange: (detail) => said.add(detail.value),
              onCompleted: (detail) => said.add('complete \${detail.value}'),
              child: const Column(
                children: [
                  OtpControl(),
                  OtpProbe(),
                  OtpProbe(index: 1),
                  OtpProbe(index: 2),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    String drawn() => tester
        .widgetList<Text>(find.descendant(of: find.byType(OtpProbe), matching: find.byType(Text)))
        .map((text) => text.data)
        .join();
    final editor = find.byType(EditableText);
    final field = tester.widget<EditableText>(editor);
    expect(drawn(), '___');
    field.focusNode.requestFocus();
    await tester.pumpAndSettle();
    expect(drawn(), '_*__');
    for (final (text, kept, slots) in [('1a', '1', '1_*_'), ('123', '123', '123*')]) {
      await tester.enterText(editor, text);
      await tester.pumpAndSettle();
      expect(field.controller.text, kept);
      expect(drawn(), slots);
    }
    field.controller.selection = const TextSelection(baseOffset: 0, extentOffset: 2);
    await tester.pumpAndSettle();
    expect(drawn(), '1*2*3');
    field.focusNode.unfocus();
    await tester.pumpAndSettle();
    expect(drawn(), '123');
    expect(said, ['1', '123', 'complete 123']);
  });
}
`,
    {},
    ["import 'package:flutter/material.dart' show Material, MaterialApp;"]
  );
  if (!run) return;
  assert.deepEqual(run.mutant('.where(kept.contains)', ''), ['a code']);
});

test('a number is typed in its format, stepped by keys and committed once on Flutter', (t) => {
  const probe = path.resolve(import.meta.dirname, '../../..', FIELD_PROBE);
  const files = compile(
    [
      ['FieldProbe', probe],
      ['NumberRoot', official('base/number-field/root')],
      ['NumberControl', official('base/number-field/control')],
      ['NumberIncrement', official('base/number-field/increment')],
    ],
    { sources: { [probe]: fieldProbe }, onWarning: () => {} }
  );
  const run = project(
    t,
    'number_field',
    files,
    `
void main() {
  testWidgets('a number', (tester) async {
    final said = <Object?>[];
    final redraw = ValueNotifier(0);
    addTearDown(redraw.dispose);
    await tester.pumpWidget(
      MaterialApp(
        home: FieldProbe(
          child: Material(
            child: ValueListenableBuilder<int>(
              valueListenable: redraw,
              builder: (_, __, ___) => NumberRoot(
                defaultValue: 1234,
                min: null,
                max: 5000,
                // The same format in a new record, as a caller writes it in place.
                formatOptions: NumberRootData2(minimumFractionDigits: 1),
                onValueChange: (detail) => said.add(detail.value),
                onValueCommit: (detail) => said.add('commit \${detail.value}'),
                child: const Column(
                  children: [NumberControl(), NumberIncrement(child: Text('More'))],
                ),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final editor = find.byType(EditableText);
    final field = tester.widget<EditableText>(editor);
    Future<void> step(String text, List<Object> heard) async {
      await tester.pumpAndSettle();
      expect(field.controller.text, text);
      expect(said, heard);
      said.clear();
    }

    await step('1,234.0', []);
    field.focusNode.requestFocus();
    await tester.pumpAndSettle();
    await tester.enterText(editor, '2.');
    redraw.value++;
    await step('2.', [2]);
    await tester.enterText(editor, '20');
    await step('20', [20]);
    field.focusNode.unfocus();
    await step('20.0', ['commit 20.0']);
    field.focusNode.requestFocus();
    await tester.pumpAndSettle();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
    await step('21.0', [21, 'commit 21.0']);
    await tester.sendKeyEvent(LogicalKeyboardKey.end);
    await step('5,000.0', [5000, 'commit 5000.0']);
    await tester.enterText(editor, '8');
    await step('8', [8]);
    await tester.tap(find.text('More'));
    await step('9.0', [9, 'commit 9.0']);
  });
}
`,
    {},
    ["import 'package:flutter/material.dart' show Material, MaterialApp;"]
  );
  if (!run) return;
});

test('the six official Brutalist NumberField parts edit, step and scrub in Flutter', (t) => {
  const probe = path.resolve(import.meta.dirname, '../../..', FIELD_PROBE);
  const parts = ['Root', 'Label', 'Input', 'Control', 'Increment', 'Decrement'];
  const warnings = [];
  const files = compile(
    [
      ['FieldProbe', probe],
      ...parts.map((part) => [
        `BrutalistNumber${part}`,
        official(`brutalist/number-field/${part.toLowerCase()}`),
      ]),
    ],
    { sources: { [probe]: fieldProbe }, onWarning: (warning) => warnings.push(warning) }
  );
  // Host limitations remain visible. This consumer is about editor, stepper,
  // and pointer behavior; it is not a claim of complete native accessibility.
  // Faithful numeric-editor accessibility is tracked separately in #3902.
  for (const warning of warnings)
    t.diagnostic(`${warning.code} (${warning.category}): ${warning.message}`);
  t.diagnostic('Compiled six official Brutalist parts with their shared declarations.');
  project(
    t,
    'brutalist_number_field',
    files,
    `
void main() {
  Widget app(Widget child) => MaterialApp(
    home: Material(
      child: Align(
        alignment: Alignment.topLeft,
        child: SizedBox(width: 320, child: child),
      ),
    ),
  );

  testWidgets('the standalone editor and both steppers share one value', (tester) async {
    final mode = ValueNotifier(0);
    final changes = <double?>[];
    final commits = <double?>[];
    addTearDown(mode.dispose);
    await tester.pumpWidget(app(
      ValueListenableBuilder<int>(
        valueListenable: mode,
        builder: (_, flags, __) => BrutalistNumberRoot(
          defaultValue: 12,
          min: 0,
          max: 20,
          disabled: flags == 2,
          readOnly: flags == 1,
          onValueChange: (detail) => changes.add(detail.value),
          onValueCommit: (detail) => commits.add(detail.value),
          child: const Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              BrutalistNumberLabel(child: Text('Quantity')),
              Row(
                children: [
                  BrutalistNumberDecrement(child: Text('Less')),
                  SizedBox(width: 120, child: BrutalistNumberInput()),
                  BrutalistNumberIncrement(child: Text('More')),
                ],
              ),
            ],
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    final editor = find.byType(EditableText);
    expect(editor, findsOneWidget);
    final original = tester.widget<EditableText>(editor);
    final root = tester.state<BrutalistNumberRootState>(find.byType(BrutalistNumberRoot));
    expect(original.controller.text, '12');
    expect(changes, isEmpty);
    expect(commits, isEmpty);

    original.focusNode.requestFocus();
    await tester.pumpAndSettle();
    await tester.enterText(editor, '7');
    await tester.pumpAndSettle();
    expect(root.handle.value, 7);
    expect(changes, [7]);
    expect(commits, isEmpty);
    original.focusNode.unfocus();
    await tester.pumpAndSettle();
    expect(commits, [7]);
    changes.clear();
    commits.clear();

    await tester.tap(find.text('More'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Less'));
    await tester.pumpAndSettle();
    expect(root.handle.value, 7);
    expect(original.controller.text, '7');
    expect(changes, [8, 7]);
    expect(commits, [8, 7]);
    changes.clear();
    commits.clear();

    original.focusNode.requestFocus();
    await tester.pumpAndSettle();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowUp);
    await tester.pumpAndSettle();
    expect(root.handle.value, 8);
    expect(changes, [8]);
    expect(commits, [8]);
    original.focusNode.unfocus();
    await tester.pumpAndSettle();
    changes.clear();
    commits.clear();

    for (final flags in [1, 2]) {
      mode.value = flags;
      await tester.pumpAndSettle();
      expect(editor, findsOneWidget);
      expect(tester.widget<EditableText>(editor).controller, same(original.controller));
      await tester.tap(find.text('More'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Less'));
      await tester.pumpAndSettle();
      expect(root.handle.value, 8);
      expect(original.controller.text, '8');
      expect(changes, isEmpty);
      expect(commits, isEmpty);
    }
    mode.value = 0;
    await tester.pumpAndSettle();
    await tester.tap(find.text('More'));
    await tester.pumpAndSettle();
    expect(root.handle.value, 9);
    expect(original.controller.text, '9');
    expect(changes, [9]);
    expect(commits, [9]);
  });

  testWidgets('the Field control and visible label scrub the same value, with cancel', (tester) async {
    final changes = <double?>[];
    final commits = <double?>[];
    await tester.pumpWidget(app(
      FieldProbe(
        child: BrutalistNumberRoot(
          defaultValue: 10,
          min: 0,
          max: 100,
          scrub: true,
          scrubSteps: 10,
          onValueChange: (detail) => changes.add(detail.value),
          onValueCommit: (detail) => commits.add(detail.value),
          child: const Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                width: 100,
                height: 32,
                child: BrutalistNumberLabel(child: Text('Quantity')),
              ),
              SizedBox(width: 120, child: BrutalistNumberControl()),
            ],
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    final root = tester.state<BrutalistNumberRootState>(find.byType(BrutalistNumberRoot));
    final editor = find.byType(EditableText);
    expect(editor, findsOneWidget);
    final field = tester.widget<EditableText>(editor);
    final label = find.byType(BrutalistNumberLabel);
    final width = tester.getSize(label).width;
    final start = tester.getCenter(label);
    expect(width, greaterThan(0));
    expect(field.controller.text, '10');
    expect(changes, isEmpty);
    expect(commits, isEmpty);

    final gesture = await tester.startGesture(start);
    await tester.pump();
    expect(root.handle.dragging, isTrue);
    await gesture.moveBy(Offset(width / 2, 0));
    await tester.pumpAndSettle();
    expect(root.handle.value, 15);
    expect(field.controller.text, '15');
    expect(commits, isEmpty);
    await gesture.up();
    await tester.pumpAndSettle();
    expect(root.handle.dragging, isFalse);
    expect(commits, [15]);
    expect(tester.widget<EditableText>(editor).controller, same(field.controller));

    commits.clear();
    final cancelled = await tester.startGesture(start);
    await tester.pump();
    await cancelled.moveBy(Offset(width / 2, 0));
    await tester.pumpAndSettle();
    expect(root.handle.value, 20);
    await cancelled.cancel();
    await tester.pumpAndSettle();
    expect(root.handle.dragging, isFalse);
    expect(root.handle.value, 15);
    expect(field.controller.text, '15');
    expect(commits, isEmpty);
  });
}
`,
    {},
    ["import 'package:flutter/material.dart' show Material, MaterialApp;"]
  );
});
