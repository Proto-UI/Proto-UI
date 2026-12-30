import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Native lowering is replaced by a counting trap: a program the GPUI target declines must be
// declined by its admission, before any Rust lowering or printing runs.
const native = new URL('../src/emit/rust-local.ts', import.meta.url).href;
const nativeShim =
  'data:text/javascript,' +
  encodeURIComponent(`
    export * from '${native}?real';
    export let calls = 0;
    export function lowerRustModule() {
      calls++;
      throw new Error('GPUI printer entered');
    }
  `);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    if (result.url === `${native}?real`) return { ...result, url: native, shortCircuit: true };
    if (result.url === native && context.parentURL !== nativeShim) {
      return { url: nativeShim, shortCircuit: true };
    }
    return result;
  },
});
const nativeTrap = await import(native);
const { emitGpui } = await import('@proto.ui/compiler/targets/gpui');
const { TARGET_DESCRIPTIONS } = await import('@proto.ui/compiler/target-description');
const {
  GPUI_CAPABILITIES,
  GPUI_GLOBAL_POINTER_EVENTS,
  GPUI_KEY_EVENTS,
  GPUI_LOCAL_EVENTS,
  GPUI_POINTER_EVENTS,
  GPUI_PRESS_EVENTS,
} = await import('../src/targets/gpui-capabilities.ts');
const { baselineDir, readBaseline } = await import('./golden/archive.mjs');
const { externBindings } = await import('./golden/harness.mjs');
const { authoredRovingSource, authoredSource, officialPart } =
  await import('./fixtures/authoring-source.mjs');
const { nativeInputs } = await import('./fixtures/native-inputs.mjs');

const baseline = readBaseline(baselineDir);
const rejected = (ir, options = {}) => {
  const before = nativeTrap.calls;
  const bindings = externBindings(ir, 'gpui');
  try {
    emitGpui(ir, Object.keys(bindings).length ? { ...options, bindings } : options);
  } catch (error) {
    return { entered: nativeTrap.calls > before, error };
  }
  assert.fail('GPUI accepted a declined program');
};

test('every recorded GPUI host-lowering rejection is decided before the printer', () => {
  const entered = [];
  for (const [rel, text] of baseline) {
    if (!rel.endsWith('/gpui.rejected.json.golden')) continue;
    const dir = rel.slice(0, -'gpui.rejected.json.golden'.length);
    const { entered: printed, error } = rejected(JSON.parse(baseline.get(`${dir}ir.json.golden`)));
    if (printed) {
      entered.push(JSON.parse(text));
      continue;
    }
    const { code, category, message } = error;
    assert.equal(`${JSON.stringify({ code, category, message }, null, 2)}\n`, text, dir);
  }
  // No recorded rejection reaches either printer, including Rust identifier spelling (the
  // `host-name` golden), which admission now decides.
  assert.deepEqual(entered, []);
});

test('unrecorded GPUI admission classes keep their diagnostics and bindings', () => {
  const owner = JSON.parse(
    baseline.get('source/authoring-ownership/owner.OwnershipButton/ir.json.golden')
  );
  const pressed = structuredClone(owner);
  pressed.view.tag = 'div';
  pressed.capabilities.push({
    kind: 'accessible',
    source: pressed.source,
    inputs: [{ name: 'pressed', fn: 'proj_pressed:35', source: pressed.view.source }],
  });
  const keys = authoredSource(
    new URL('./fixtures/authoring-input/input.proto.ts.txt', import.meta.url),
    'NativeInputs'
  ).component;
  const key = keys.connections.find((c) => c.event === 'key.down' && c.scope);
  keys.connections = [{ ...key, scope: undefined, response: undefined }];
  const hover = nativeInputs();
  hover.connections.find((c) => c.event === 'pointer.enter').response = {
    kind: 'prevent-default',
    when: 'response-eligible',
  };
  const fold = JSON.parse(
    baseline.get('override/text-fold-source/FoldProbe-858d4571/ir.json.golden')
  );
  const outer = fold.behaviors[0].body[0].value;
  outer.args = [{ ...outer, source: { ...outer.source, start: 370, end: 390 } }];
  // Expected values were captured from the emit-time checks this admission replaces.
  const input = 'packages/compiler/test/fixtures/authoring-input/input.proto.ts.txt';
  for (const [ir, message, bindings] of [
    [
      pressed,
      'packages/compiler/test/fixtures/authoring-ownership/owner.proto.ts.txt:3113-3169: GPUI: accessible pressed requires a root with a native button role.',
      ['OwnershipButton', 'proj_pressed:35'],
    ],
    [
      keys,
      `${input}:1200-1419: GPUI: The pinned GPUI SDK does not expose the portable keyboard code fact.`,
      ['NativeInputs', 'act_keyDown:12'],
    ],
    [
      hover,
      `${input}:1854-1892: GPUI: GPUI hover transitions can occur during layout and have no native default-action deadline.`,
      ['NativeInputs', 'input-pointer.enter'],
    ],
    [
      fold,
      'packages/compiler/test/fixtures/fold-source.proto.ts:370-390: GPUI does not yet bind text.fold Unicode NFKD decomposition and Mark removal.',
      ['FoldProbe'],
    ],
  ]) {
    const { entered, error } = rejected(ir);
    assert.equal(entered, false, message);
    assert.deepEqual(
      [error.code, error.message, error.bindings],
      ['host-lowering', message, bindings]
    );
  }
});

test('an admitted program reaches the GPUI printer', () => {
  const { entered, error } = rejected(nativeInputs());
  assert.equal(entered, true);
  assert.match(error.message, /GPUI printer entered/);
  const exact = JSON.parse(
    baseline.get('source/authoring-presentation/presentation.Exact/ir.json.golden')
  );
  const exactAdmitted = rejected(exact);
  assert.equal(exactAdmitted.entered, true);
  assert.match(exactAdmitted.error.message, /GPUI printer entered/);

  const badArity = structuredClone(exact);
  const measure = badArity.behaviors.find(
    (b) => b.binding.id === badArity.capabilities[0].callback
  );
  measure.params.push({ ...measure.params[0], id: 'p_1_extra', name: 'extra' });
  const badArityRejected = rejected(badArity);
  assert.equal(badArityRejected.entered, false);
  assert.equal(badArityRejected.error.code, 'host-lowering');
  assert.match(badArityRejected.error.message, /geometry callback accepts at most one/);

  const badRecord = structuredClone(exact);
  badRecord.types[0].fields.push({
    name: 'unknownField',
    type: 'number',
    source: badRecord.types[0].source,
  });
  const badRecordRejected = rejected(badRecord);
  assert.equal(badRecordRejected.entered, false);
  assert.equal(badRecordRejected.error.code, 'host-lowering');
  assert.match(badRecordRejected.error.message, /GeometrySample record/);

  const missingField = structuredClone(exact);
  missingField.types[0].fields.pop();
  const missingFieldRejected = rejected(missingField);
  assert.equal(missingFieldRejected.entered, false);
  assert.equal(missingFieldRejected.error.code, 'host-lowering');
  assert.match(missingFieldRejected.error.message, /GeometrySample record/);

  const axis = JSON.parse(
    baseline.get('source/authoring-presentation/presentation.Axis/ir.json.golden')
  );
  const axisAdmitted = rejected(axis);
  assert.equal(axisAdmitted.entered, true);
  assert.match(axisAdmitted.error.message, /GPUI printer entered/);

  const directionalBoth = structuredClone(axis);
  directionalBoth.capabilities[0].policies = { activation: 'directional' };
  const directionalBothRejected = rejected(directionalBoth);
  assert.equal(directionalBothRejected.entered, false);
  assert.equal(directionalBothRejected.error.code, 'host-lowering');
  assert.match(
    directionalBothRejected.error.message,
    /directional axis activation requires a single-axis/
  );

  const badAxisRecord = structuredClone(axis);
  badAxisRecord.types[0].fields.pop();
  const badAxisRecordRejected = rejected(badAxisRecord);
  assert.equal(badAxisRecordRejected.entered, false);
  assert.equal(badAxisRecordRejected.error.code, 'host-lowering');
  assert.match(badAxisRecordRejected.error.message, /AxisSample record/);

  const singleText = JSON.parse(
    baseline.get('source/authoring-native-controls/controls.Single/ir.json.golden')
  );
  const singleTextAdmitted = rejected(singleText);
  assert.equal(singleTextAdmitted.entered, true);
  assert.match(singleTextAdmitted.error.message, /GPUI printer entered/);

  const badTextArity = structuredClone(singleText);
  const textCap = badTextArity.capabilities.find((c) => c.kind === 'text-control');
  const editBehavior = badTextArity.behaviors.find((b) => b.binding.id === textCap.callback);
  editBehavior.params.push({ ...editBehavior.params[0], id: 'p_1_extra', name: 'extra' });
  const badTextArityRejected = rejected(badTextArity);
  assert.equal(badTextArityRejected.entered, false);
  assert.equal(badTextArityRejected.error.code, 'host-lowering');
  assert.match(badTextArityRejected.error.message, /text-control callback accepts at most one/);

  const badTextRecord = structuredClone(singleText);
  const badTextCap = badTextRecord.capabilities.find((c) => c.kind === 'text-control');
  const badEditBehavior = badTextRecord.behaviors.find((b) => b.binding.id === badTextCap.callback);
  const recordIdx = Number(badEditBehavior.params[0].type.slice(5));
  badTextRecord.types[recordIdx].fields.pop();
  const badTextRecordRejected = rejected(badTextRecord);
  assert.equal(badTextRecordRejected.entered, false);
  assert.equal(badTextRecordRejected.error.code, 'host-lowering');
  assert.match(badTextRecordRejected.error.message, /TextEditFacts record/);

  const scroll = authoredSource(
    new URL('./fixtures/authoring-presentation/presentation.proto.ts.txt', import.meta.url),
    'ScrollBox',
    'ScrollBox'
  );
  assert.equal(scroll.status, 'produced', JSON.stringify(scroll.diagnostics));
  const scrollAdmitted = rejected(scroll.component);
  assert.equal(scrollAdmitted.entered, true);
  assert.match(scrollAdmitted.error.message, /GPUI printer entered/);

  const horizontal = authoredSource(
    new URL('./fixtures/authoring-presentation/presentation.proto.ts.txt', import.meta.url),
    'HorizontalScroll',
    'HorizontalScroll'
  );
  assert.equal(horizontal.status, 'produced', JSON.stringify(horizontal.diagnostics));
  const horizontalAdmitted = rejected(horizontal.component);
  assert.equal(horizontalAdmitted.entered, true);
  assert.match(horizontalAdmitted.error.message, /GPUI printer entered/);

  const dualScroll = authoredSource(
    new URL('./fixtures/authoring-presentation/presentation.proto.ts.txt', import.meta.url),
    'DualScroll',
    'DualScroll'
  );
  assert.equal(dualScroll.status, 'produced', JSON.stringify(dualScroll.diagnostics));
  const dualScrollRejected = rejected(dualScroll.component);
  assert.equal(dualScrollRejected.entered, false);
  assert.equal(dualScrollRejected.error.code, 'host-lowering');
  assert.match(dualScrollRejected.error.message, /scroll mode both/);

  const badScrollArity = structuredClone(scroll.component);
  const scrollCap = badScrollArity.capabilities.find((c) => c.kind === 'scroll');
  const scrollBehavior = badScrollArity.behaviors.find((b) => b.binding.id === scrollCap.callback);
  scrollBehavior.params.push({ ...scrollBehavior.params[0], id: 'p_1_extra', name: 'extra' });
  const badScrollArityRejected = rejected(badScrollArity);
  assert.equal(badScrollArityRejected.entered, false);
  assert.equal(badScrollArityRejected.error.code, 'host-lowering');
  assert.match(badScrollArityRejected.error.message, /scroll callback accepts at most one/);

  const badScrollRecord = structuredClone(scroll.component);
  const badScrollCap = badScrollRecord.capabilities.find((c) => c.kind === 'scroll');
  const badScrollBehavior = badScrollRecord.behaviors.find(
    (b) => b.binding.id === badScrollCap.callback
  );
  const scrollRecordIdx = Number(badScrollBehavior.params[0].type.slice(5));
  badScrollRecord.types[scrollRecordIdx].fields.pop();
  const badScrollRecordRejected = rejected(badScrollRecord);
  assert.equal(badScrollRecordRejected.entered, false);
  assert.equal(badScrollRecordRejected.error.code, 'host-lowering');
  assert.match(badScrollRecordRejected.error.message, /ScrollSample record/);
});

test('content leaves at once on GPUI: an exit transition or a composed component is refused', () => {
  const presence = ({ capabilities }) => capabilities.find(({ kind }) => kind === 'presence');
  const { component } = officialPart('base/collapsible/content');
  const shared = new Map(
    [...(component.families ?? []), ...component.keys.map(({ binding }) => binding)].map(
      ({ id }, index) => [id, `super::shared_${index}`]
    )
  );
  assert.throws(() => emitGpui(component, { shared }), /GPUI printer entered/);
  const leaving = structuredClone(component);
  presence(leaving).mode = 'transition';
  const refused = rejected(leaving, { shared });
  assert.equal(refused.entered, false);
  assert.equal(refused.error.code, 'host-lowering');
  assert.deepEqual(refused.error.source, presence(leaving).source);

  const parent = JSON.parse(baseline.get('source/authoring-shelf/shelf.Shelf/ir.json.golden'));
  parent.capabilities.push(structuredClone(presence(component)));
  const present = parent.behaviors.find(
    ({ phase, binding }) => phase === 'pure' && binding.type === 'bool'
  );
  parent.capabilities.at(-1).inputs[0].fn = present.binding.id;
  assert.match(rejected(parent).error.message, /cannot leave with the content/);
});

test('a slot names no element with a role that AccessKit does not name by its content', () => {
  const { component } = officialPart('base/dialog/title');
  assert.throws(() => emitGpui(component), /GPUI printer entered/, 'a title has no role');
  const heading = structuredClone(component);
  heading.capabilities.find(({ kind }) => kind === 'accessible').meta.role = 'heading';
  const { entered, error } = rejected(heading);
  assert.equal(entered, false);
  assert.equal(error.code, 'host-lowering');
  assert.match(error.message, /a slot supplies text that the name of its element cannot read/);
});

test('GPUI roving admission rejects unsupported inputs, policies, callbacks, and effect forms', () => {
  const rovingSource = () => authoredRovingSource('RovingList').component;
  const itemSource = () => authoredRovingSource('RovingItem').component;
  const rovingCap = (ir) => ir.capabilities.find(({ kind }) => kind === 'focusRoving');
  const actionEffect = (ir, name) =>
    ir.behaviors.find(({ phase, binding }) => phase === 'action' && binding?.name === name).body[0];

  const base = rovingSource();
  const admitted = rejected(base);
  assert.equal(admitted.entered, true);
  assert.match(admitted.error.message, /GPUI printer entered/);

  const selectOnFocus = structuredClone(base);
  const boolInput = rovingCap(selectOnFocus).inputs.find(({ name }) => name === 'loop');
  rovingCap(selectOnFocus).inputs.push({
    name: 'selectOnFocus',
    fn: boolInput.fn,
    source: boolInput.source,
  });
  const selectRejected = rejected(selectOnFocus);
  assert.equal(selectRejected.entered, false);
  assert.equal(selectRejected.error.code, 'host-lowering');
  assert.match(selectRejected.error.message, /does not implement focusRoving input selectOnFocus/);
  assert.deepEqual(selectRejected.error.bindings, [selectOnFocus.id]);

  const unknownInput = structuredClone(base);
  const textInput = rovingCap(unknownInput).inputs.find(({ name }) => name === 'orientation');
  textInput.name = 'rovingHint';
  const unknownRejected = rejected(unknownInput);
  assert.equal(unknownRejected.entered, false);
  assert.equal(unknownRejected.error.code, 'type-mismatch');
  assert.match(unknownRejected.error.message, /Unknown focusRoving input rovingHint/);

  const badPolicy = structuredClone(base);
  rovingCap(badPolicy).policies.navigation = 'pointer';
  const policyRejected = rejected(badPolicy);
  assert.equal(policyRejected.entered, false);
  assert.equal(policyRejected.error.code, 'ir-shape');
  assert.match(policyRejected.error.message, /Invalid focusRoving policy navigation=pointer/);

  const callback = structuredClone(base);
  rovingCap(callback).callback = 'act_focusFirst:10';
  const callbackRejected = rejected(callback);
  assert.equal(callbackRejected.entered, false);
  assert.equal(callbackRejected.error.code, 'ir-shape');
  assert.match(callbackRejected.error.message, /focusRoving does not declare a callback/);

  const conflict = structuredClone(itemSource());
  const member = conflict.capabilities.find(({ kind }) => kind === 'focus');
  const disabled = member.inputs.find(({ name }) => name === 'disabled');
  const selected = member.inputs.find(({ name }) => name === 'selected');
  conflict.capabilities.push({
    kind: 'focusRoving',
    source: disabled.source,
    inputs: [{ name: 'loop', fn: disabled.fn, source: disabled.source }],
    policies: { navigation: 'arrow', entry: 'first' },
  });
  const conflictRejected = rejected(conflict);
  assert.equal(conflictRejected.entered, false);
  assert.equal(conflictRejected.error.code, 'host-lowering');
  assert.match(
    conflictRejected.error.message,
    /cannot both own a roving group and publish roving member status/
  );
  assert.deepEqual(conflictRejected.error.bindings, [conflict.id, selected.fn]);

  const unknownOp = structuredClone(base);
  const middle = actionEffect(unknownOp, 'focusNext');
  middle.fn = 'focusRoving.focusMiddle';
  middle.op = 'focusMiddle';
  const opRejected = rejected(unknownOp);
  assert.equal(opRejected.entered, false);
  assert.equal(opRejected.error.code, 'ir-shape');
  assert.match(opRejected.error.message, /Invalid focusRoving call focusMiddle/);

  const withArgs = structuredClone(base);
  actionEffect(withArgs, 'focusPrev').args = [{ kind: 'prop', id: 'prop:orientation' }];
  const argsRejected = rejected(withArgs);
  assert.equal(argsRejected.entered, false);
  assert.equal(argsRejected.error.code, 'ir-shape');
  assert.match(argsRejected.error.message, /Invalid focusRoving call focusPrev/);

  const orphan = structuredClone(base);
  orphan.capabilities = orphan.capabilities.filter(({ kind }) => kind !== 'focusRoving');
  const orphanRejected = rejected(orphan);
  assert.equal(orphanRejected.entered, false);
  assert.equal(orphanRejected.error.code, 'ir-shape');
  assert.equal(orphanRejected.error.category, 'invalid-ir');
  assert.match(
    orphanRejected.error.message,
    /focusRoving\.focusFirst requires a focusRoving provider/
  );
  assert.deepEqual(orphanRejected.error.source, actionEffect(orphan, 'focusFirst').source);
  assert.deepEqual(orphanRejected.error.bindings, [orphan.id]);
});

test('shared GPUI capability and event tables match target description and stay subset-consistent', () => {
  const described = new Set(
    Object.entries(TARGET_DESCRIPTIONS.gpui.realizations)
      .filter(([, realization]) => realization.role !== 'unsupported')
      .map(([kind]) => kind)
  );
  assert.deepEqual([...GPUI_CAPABILITIES].sort(), [...described].sort());
  for (const event of GPUI_GLOBAL_POINTER_EVENTS) {
    assert.ok(
      GPUI_POINTER_EVENTS.has(event),
      `global event ${event} must be a local pointer event`
    );
  }
  assert.deepEqual(
    [...GPUI_LOCAL_EVENTS].sort(),
    [...GPUI_PRESS_EVENTS, ...GPUI_KEY_EVENTS, ...GPUI_POINTER_EVENTS].sort()
  );
});
