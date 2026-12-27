import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import * as coreAuthoring from '@proto.ui/core/authoring';
import {
  AUTHORING_HOST_ONLY_INTERFACE_MEMBERS,
  AUTHORING_HOST_ONLY_TYPE_EXPORTS,
  AUTHORING_HOST_ONLY_VALUE_EXPORTS,
  AUTHORING_INTERFACE_MEMBERS,
  AUTHORING_PORTABLE_TYPE_EXPORTS,
  AUTHORING_PORTABLE_VALUE_EXPORTS,
} from '@proto.ui/core/internal';
import { AUTHORING_DECLARATIONS, createProtoProgram, PRELUDE_PATH } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const coreAuthoringDts = path.join(repoRoot, 'packages/core/dist/authoring.d.ts');

const sorted = (items) => [...new Set(items)].sort();

function collectModuleExports(filePath, { noLib }) {
  const options = noLib
    ? {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        noLib: true,
        strict: true,
        noEmit: true,
        types: [],
        typeRoots: [],
        allowImportingTsExtensions: true,
      }
    : {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        strict: true,
        noEmit: true,
        types: [],
        allowImportingTsExtensions: true,
      };
  const program = ts.createProgram(noLib ? [PRELUDE_PATH, filePath] : [filePath], options);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, ts.createCompilerHost(options))
  );
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(filePath);
  assert.ok(sf, `missing source file: ${filePath}`);
  const modSym = checker.getSymbolAtLocation(sf);
  assert.ok(modSym, `missing module symbol: ${filePath}`);

  const values = [];
  const types = [];
  const interfaceMembers = new Map();

  for (const exp of checker.getExportsOfModule(modSym)) {
    const sym = exp.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exp) : exp;
    const isExplicitExport =
      exp.declarations?.some(
        (d) =>
          ts.isExportSpecifier(d) ||
          ts.isExportAssignment(d) ||
          (ts.canHaveModifiers(d) &&
            ts.getModifiers(d)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) ||
          (ts.isVariableDeclaration(d) &&
            ts.isVariableDeclarationList(d.parent) &&
            ts.isVariableStatement(d.parent.parent) &&
            ts.getModifiers(d.parent.parent)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
      ) ?? false;
    if (!isExplicitExport) continue;
    if (sym.flags & ts.SymbolFlags.Value) values.push(exp.name);
    if (sym.flags & ts.SymbolFlags.Type) types.push(exp.name);
    if (Object.hasOwn(AUTHORING_INTERFACE_MEMBERS, exp.name)) {
      const declaredType = checker.getDeclaredTypeOfSymbol(sym);
      interfaceMembers.set(
        exp.name,
        sorted(checker.getPropertiesOfType(declaredType).map((prop) => prop.name))
      );
    }
  }

  return { values: sorted(values), types: sorted(types), interfaceMembers };
}

test('Runtime JS exports of @proto.ui/core/authoring match the shared 0.4 contract', () => {
  const actual = sorted(Object.keys(coreAuthoring));
  const expected = sorted([
    ...AUTHORING_PORTABLE_VALUE_EXPORTS,
    ...AUTHORING_HOST_ONLY_VALUE_EXPORTS,
  ]);
  assert.deepEqual(actual, expected);
});

test('Compiler prelude and public @proto.ui/core/authoring .d.ts have 100% export and interface member parity', () => {
  const prelude = collectModuleExports(AUTHORING_DECLARATIONS, { noLib: true });
  const publicDts = collectModuleExports(coreAuthoringDts, { noLib: false });

  assert.deepEqual(prelude.values, sorted(AUTHORING_PORTABLE_VALUE_EXPORTS));
  assert.deepEqual(
    publicDts.values,
    sorted([...AUTHORING_PORTABLE_VALUE_EXPORTS, ...AUTHORING_HOST_ONLY_VALUE_EXPORTS])
  );

  assert.deepEqual(prelude.types, sorted(AUTHORING_PORTABLE_TYPE_EXPORTS));
  assert.deepEqual(
    publicDts.types,
    sorted([...AUTHORING_PORTABLE_TYPE_EXPORTS, ...AUTHORING_HOST_ONLY_TYPE_EXPORTS])
  );

  for (const [iface, members] of Object.entries(AUTHORING_HOST_ONLY_INTERFACE_MEMBERS)) {
    assert.ok(
      Object.hasOwn(AUTHORING_INTERFACE_MEMBERS, iface),
      `unknown host-only interface ${iface}`
    );
    assert.deepEqual(
      members.filter((member) => AUTHORING_INTERFACE_MEMBERS[iface].includes(member)),
      [],
      `host-only members overlap portable interface ${iface}`
    );
  }
  for (const [iface, expectedMembers] of Object.entries(AUTHORING_INTERFACE_MEMBERS)) {
    assert.deepEqual(
      prelude.interfaceMembers.get(iface),
      sorted(expectedMembers),
      `prelude interface ${iface} drifted from shared contract`
    );
    assert.deepEqual(
      publicDts.interfaceMembers.get(iface),
      sorted([...expectedMembers, ...(AUTHORING_HOST_ONLY_INTERFACE_MEMBERS[iface] ?? [])]),
      `public .d.ts interface ${iface} drifted from shared contract`
    );
  }
});

const DUAL_SURFACE_SOURCE = `
import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asFocusScope,
  asTrigger,
  createAnatomyFamily,
  createContextKey,
  declareExtern,
  defineAsHook,
  definePrototype,
  delay,
  equals,
  text,
  tw,
  type AccessibleCheckedValue,
  type AccessibleHasPopupValue,
  type AccessibleLiveValue,
  type AccessibleOrientationValue,
  type AccessibleRole,
  type AccessibleRoleValue,
  type AccessibleStateKey,
  type AccessibleStateValues,
  type AxisSample,
  type DismissReason,
  type FileSelectionFacts,
  type GeometrySample,
  type HitParticipationMode,
  type ImageStatus,
  type KeyFacts,
  type MaterialSample,
  type NumberConstraints,
  type NumberListConstraints,
  type NumberListSortOrder,
  type PointerFacts,
  type PositionSample,
  type PresenceSample,
  type Result,
  type ScrollSample,
  type TableCoordinates,
  type TextEditFacts,
  type WindowSample,
} from '@proto.ui/core/authoring';

const family = createAnatomyFamily('parity', {
  roles: {
    root: {},
    row: {},
    item: {
      states: { selected: 'boolean', label: 'string', span: 'number' },
      actions: { choose: ['string'] },
      focusSelf: true,
    },
  },
});

const ctxKey = createContextKey<string>('parity-ctx');
const loader = declareExtern<[string], Result<string, 'fail'>>({
  name: 'parity.load',
  effect: 'after-state-commit',
  lifetime: 'task',
  async: true,
  targets: ['react'],
});

const sharedHook = defineAsHook({
  name: 'parity-hook',
  setup(def) {
    return def.props.define({
      label: { type: 'string', default: 'ok' },
      keys: { type: 'string-list' },
    });
  },
});

export const ParitySurface = definePrototype({
  rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'parity-surface',
  setup(def) {
    const props = sharedHook();
    const recovering = def.props.define({
      open: { type: 'boolean', optional: true, controlMode: 'dynamic', empty: 'fallback' },
      size: { type: 'enum', options: ['sm', 'lg'], optional: true, empty: 'fallback' },
      count: { type: 'number', optional: true, constraints: { min: 0 }, empty: 'fallback' },
      range: { type: 'number-list', optional: true, empty: 'fallback' },
      tags: { type: 'string-list', optional: true, empty: 'fallback' },
      tone: { type: 'enum', options: ['soft', 'loud'], optional: true },
    });
    def.derive<'sm' | 'lg' | 'none'>('recovered', (read) => {
      const size = read.get(recovering.size);
      return size.kind === 'present' ? size.value : 'none';
    });
    const numProps = def.props.define({
      meter: { type: 'number', default: 50, constraints: { min: 0, max: 100, step: 5 } },
      thumbs: {
        type: 'number-list',
        default: [20, 80],
        constraints: { min: 0, max: 100, step: 5, sorted: 'asc', unique: true, minLength: 2, maxLength: 4 },
      },
      size: { type: 'enum', options: ['sm', 'base', 'lg'], default: 'base', empty: 'fallback' },
      active: { type: 'boolean', default: false, empty: 'fallback' },
      note: { type: 'string', default: 'ok', empty: 'fallback' },
      scale: { type: 'number', default: 1, empty: 'fallback' },
    });
    const _nc: NumberConstraints = { integer: true, min: 0, max: 10, step: 2, stepBase: 0 };
    const _nlc: NumberListConstraints = { sorted: 'asc' as NumberListSortOrder, unique: true };
    const selected = def.state.define<boolean>('selected', { initialize: () => false });
    const checked = def.state.define<AccessibleCheckedValue>('checked', {
      initialize: () => 'false',
    });
    const hasPopup = def.state.define<AccessibleHasPopupValue>('hasPopup', {
      initialize: () => 'dialog',
    });
    const live = def.state.define<AccessibleLiveValue>('live', { initialize: () => 'polite' });
    const orientation = def.state.define<AccessibleOrientationValue>('orientation', {
      initialize: () => 'horizontal',
    });
    const dynamicRole = def.state.define<AccessibleRoleValue>('dynamicRole', {
      initialize: () => 'status',
    });
    const _staticRole: AccessibleRole = 'progressbar';
    const valueText = def.state.define<string>('valueText', { initialize: () => '50%' });
    const count = def.state.define<number>('count', { initialize: () => 2 });
    const _stateKey: AccessibleStateKey = 'valueNow';
    const _stateVals: AccessibleStateValues['orientation'] = 'vertical';
    const bounded = def.state.define<number>('bounded', {
      initialize: (read) => read.get(numProps.meter),
      constraints: { integer: true, min: 0, max: 100, step: 5 },
    });
    const range = def.state.define<readonly number[]>('range', {
      initialize: (read) => read.get(numProps.thumbs),
      constraints: { min: 0, max: 100, step: 5, sorted: 'asc', unique: true, minLength: 2 },
    });
    const motion = def.meta.preference('preference.reducedMotion');
    const focus = asFocusable();
    focus.configure({ disabled: false });
    const a11y = asAccessible();
    a11y.role(_staticRole);
    a11y.role(dynamicRole);
    a11y.name(props.label);
    a11y.nameFromContent();
    a11y.state('pressed', selected);
    a11y.state('checked', checked);
    a11y.state('hasPopup', hasPopup);
    a11y.state('live', live);
    a11y.state('orientation', orientation);
    a11y.state('valueMin', count);
    a11y.state('valueMax', bounded);
    a11y.state('valueNow', numProps.meter);
    a11y.state('valueText', valueText);
    a11y.state('columnCount', count);
    asTrigger();
    const controlLabel = asControlLabel();
    controlLabel.label({ naming: selected, activation: true });
    asFocusScope({ entry: 'first', restore: 'trigger', trap: true, loop: true });

    def.anatomy.claim(family, { role: 'item' });
    const stopParts = def.anatomy.subscribeParts(family, 'item', (run, parts) => {
      if (parts.length > 0) {
        const first = parts.at(0);
        const firstId = first.id();
        const nextIdx = parts.step(0, 1, true);
        const matchIdx = parts.matchPrefix('label', 'a', 0);
        const foundIdx = parts.indexOfId(firstId);
        const isSel = first.get('selected');
        if (!isSel && nextIdx >= 0 && matchIdx >= -1 && foundIdx >= 0) {
          first.call('choose', 'a');
          first.focusSelf({ reason: 'keyboard' });
        }
      }
      run.set(selected, parts.indexOfState('selected', true) >= 0);
    });
    stopParts();

    const activate = def.action('activate', (run) => {
      const idx = run.anatomy.order.indexOfSelf(family);
      const selfId = run.anatomy.order.idOfSelf(family);
      const active = run.anatomy.order.partsOf(family, 'item').where('selected', true);
      const coords: TableCoordinates = run.anatomy.order.tableCell(
        family,
        { rowRole: 'row', cellRole: 'item', rowIdState: 'label', rowSpanState: 'span', columnSpanState: 'span' },
        0
      );
      run.set(selected, idx >= 0 && selfId !== '' && active.length >= 0 && coords.valid);
    });
    a11y.action('activate', activate);
    controlLabel.target(activate);

    const onPointer = def.action<[PointerFacts], void>('onPointer', (_run, facts) => {
      const _isMouse = facts.pointerType === 'mouse';
    });
    const onKey = def.action<[KeyFacts], void>('onKey', (_run, facts) => {
      const _isEnter = facts.key === 'Enter';
    });
    def.event.on('pointer.down', onPointer, {
      preventDefault: (read, facts) => read.get(focus.focused) && facts.pointerType === 'mouse',
    });
    def.event.onGlobal('key.down', onKey, {
      preventDefault: (read, facts) => read.get(motion) === 'reduce' && facts.key === 'Escape',
    });

    const onDismiss = def.action<[DismissReason], void>('dismiss', () => undefined);
    const onPos = def.action<[PositionSample], void>('pos', () => undefined);
    const onGeo = def.action<[GeometrySample], void>('geo', () => undefined);
    const onAxis = def.action<[AxisSample], void>('axis', () => undefined);
    const onScroll = def.action<[ScrollSample], void>('scroll', () => undefined);
    const onWin = def.action<[WindowSample], void>('win', () => undefined);
    const onPres = def.action<[PresenceSample], void>('pres', () => undefined);
    const onMat = def.action<[MaterialSample], void>('mat', () => undefined);

    def.view.overlay({ open: selected, portal: true, family, trigger: 'item', anchor: 'item' });
    def.view.positioning({ placement: 'bottom', align: 'start', onSample: onPos });
    def.view.boundary({ closeOnEscape: true, onDismiss });
    def.view.geometry({ revision: 1, onSample: onGeo });
    def.view.axis({ mode: 'horizontal', onSample: onAxis });
    def.view.scroll({ mode: 'vertical', onSample: onScroll });
    def.view.window({ keys: props.keys, itemExtent: 24, onSample: onWin });
    def.view.presence({ present: selected, mode: 'immediate', onSample: onPres });
    def.view.material({
      source: { kind: 'in-app-backdrop' },
      content: 'follows-glass',
      onSample: onMat,
    });
    const hitMode = def.state.define<HitParticipationMode>('hitMode', {
      initialize: () => 'passthrough',
    });
    def.view.hitParticipation({ mode: hitMode });

    def.rule({ when: (read) => read.get(selected), style: tw('a', 'b') });
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });

    def.context.provide(ctxKey, (read) => text.fold(read.get(props.label)));
    const consumed = def.context.consume(ctxKey);
    const optConsumed = def.context.consumeOptional(ctxKey);
    const same = def.derive('same', (read) => {
      const opt = read.get(optConsumed);
      const formatted = text.fromNumber(read.get(numProps.meter));
      return (
        equals(read.get(consumed), 'ok') &&
        formatted !== '' &&
        (opt.kind === 'some' ? opt.value === 'ok' : true)
      );
    });

    const work = def.task('work', { policy: 'latest', lifetime: 'view' }, async (task) => {
      await task.await(delay, 10);
      await task.await(loader, 'k');
    });
    const runWork = def.action('runWork', (run) => run.start(work));
    def.lifecycle.onCreated(runWork);
    def.observe([focus.focused, motion, optConsumed, same], activate);

    def.expose.state('selected', selected);
    def.expose.state('bounded', bounded);
    def.expose.state('range', range);
    def.expose.action('choose', def.action<[string], void>('choose', () => undefined));
    def.expose.method('focusSelf', focus.focusSelf);

    return (r) =>
      r.el('button', { tabIndex: 0, disabled: false, style: tw('base', 'extra') }, [
        r.svg.root({ viewBox: '0 0 24 24', transform: 'translate(1 1)' }, r.svg.path({ d: 'M0 0' })),
        r.slot(),
      ]);
  },
});

export const NativeControlsSurface = definePrototype({
  rootSurface: {resolution:{kind:'declared',tag:'input'},layout:{kind:'explicit',targets:{}}},
  name: 'native-controls-surface',
  setup(def) {
    const onEdit = def.action<[TextEditFacts], void>('edit', () => undefined);
    def.native.textControl({ lineMode: 'single', onEdit });
    return () => null;
  },
});
export const NativeImageSurface = definePrototype({
  rootSurface: {resolution:{kind:'declared',tag:'img'},layout:{kind:'explicit',targets:{}}},
  name: 'native-image-surface',
  setup(def) {
    const onStatus = def.action<[ImageStatus], void>('status', () => undefined);
    def.native.imageView({ src: 'a.png', onStatus });
    return () => null;
  },
});
export const NativeFileSurface = definePrototype({
  rootSurface: {resolution:{kind:'declared',tag:'input'},layout:{kind:'explicit',targets:{}}},
  name: 'native-file-surface',
  setup(def) {
    const onSelection = def.action<[FileSelectionFacts], void>('sel', () => undefined);
    const picker = def.native.filePicker({ accept: '.txt', onSelection });
    def.expose.method('reset', picker.reset);
    return () => null;
  },
});
`;

const NEGATIVE_TYPE_CASES = [
  {
    name: 'rejects unsupported accessible state key',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y', setup(def) {
        const s = def.state.define<number>('s', { initialize: () => 2 });
        asAccessible().state('colCount', s);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects invalid accessible live enum value',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y-live', setup(def) {
        const s = def.state.define<'loud'>('s', { initialize: () => 'loud' });
        asAccessible().state('live', s);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects numeric handle for accessible checked state',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y-checked', setup(def) {
        const n = def.state.define<number>('n', { initialize: () => 123 });
        asAccessible().state('checked', n);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects invalid accessible hasPopup token',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y-popup', setup(def) {
        const s = def.state.define<'foo'>('s', { initialize: () => 'foo' });
        asAccessible().state('hasPopup', s);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects invalid accessible orientation token',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y-orientation', setup(def) {
        const s = def.state.define<'diagonal'>('s', { initialize: () => 'diagonal' });
        asAccessible().state('orientation', s);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects string handle for accessible valueNow state',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y-valuenow', setup(def) {
        const s = def.state.define<string>('s', { initialize: () => '50' });
        asAccessible().state('valueNow', s);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects numeric handle for accessible valueText state',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y-valuetext', setup(def) {
        const n = def.state.define<number>('n', { initialize: () => 50 });
        asAccessible().state('valueText', n);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects invalid static accessible role',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y-role-static', setup() {
        asAccessible().role('not-a-role');
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects empty static accessible role',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y-role-empty', setup() {
        asAccessible().role('');
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects unbounded string handle for accessible role',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-a11y-role-unbounded', setup(def) {
        const role = def.state.define<string>('role', { initialize: () => 'status' });
        asAccessible().role(role);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects non-boolean handle for control-label naming',
    source: `
      import { asControlLabel, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-control-label-naming', setup(def) {
        const s = def.state.define<string>('s', { initialize: () => 'true' });
        asControlLabel().label({ naming: s, activation: true });
        return (r) => r.el('label');
      } });
    `,
  },
  {
    name: 'rejects exposing non-command handle via expose.method',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-method', setup(def) {
        const s = def.state.define<boolean>('s', { initialize: () => false });
        def.expose.method('bad', s);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects unsupported preference key',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-pref', setup(def) {
        def.meta.preference('preference.unsupported');
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects PartView.focusSelf on a role without focusSelf: true',
    source: `
      import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
      const fam = createAnatomyFamily('f', { roles: { root: {}, plain: {} } });
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-focus-self', setup(def) {
        def.anatomy.claim(fam, { role: 'root' });
        def.action('go', (run) => {
          run.anatomy.order.partsOf(fam, 'plain').at(0).focusSelf();
        });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects writing to an optional consumed context handle',
    source: `
      import { createContextKey, definePrototype } from '@proto.ui/core/authoring';
      const key = createContextKey<string>('opt');
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-opt-write', setup(def) {
        const opt = def.context.consumeOptional(key);
        def.action('bad', (run) => {
          run.set(opt, { kind: 'none' });
        });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects accessing .value on optional context without narrowing Option<T>',
    source: `
      import { createContextKey, definePrototype } from '@proto.ui/core/authoring';
      const key = createContextKey<string>('opt');
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-opt-narrow', setup(def) {
        const opt = def.context.consumeOptional(key);
        def.derive('bad', (read) => read.get(opt).value);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects numeric constraints on boolean state',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-bool-constraint', setup(def) {
        def.state.define<boolean>('flag', { initialize: () => false, constraints: { min: 0 } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects list-only constraint on scalar number state',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-scalar-list-constraint', setup(def) {
        def.state.define<number>('n', { initialize: () => 0, constraints: { sorted: 'asc' } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects function predicate inside constraints',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-fn-constraint', setup(def) {
        def.state.define<number>('n', { initialize: () => 0, constraints: { validate: (v: number) => v > 0 } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects invalid def.view.hitParticipation mode',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-hit', setup(def) {
        def.view.hitParticipation({ mode: 'blocked' });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects non-string state in OrderedParts.matchPrefix',
    source: `
      import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
      const fam = createAnatomyFamily('f', { roles: { root: {}, item: { states: { disabled: 'boolean' } } } });
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-prefix', setup(def) {
        def.anatomy.claim(fam, { role: 'root' });
        def.action('go', (run) => {
          run.anatomy.order.partsOf(fam, 'item').matchPrefix('disabled', 'a');
        });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects non-number span state in AnatomyOrder.tableCell',
    source: `
      import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
      const fam = createAnatomyFamily('f', {
        roles: { root: {}, row: {}, cell: { states: { rowId: 'string', badSpan: 'boolean' } } },
      });
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-table', setup(def) {
        def.anatomy.claim(fam, { role: 'root' });
        def.action('go', (run) => {
          run.anatomy.order.tableCell(
            fam,
            { rowRole: 'row', cellRole: 'cell', rowIdState: 'rowId', rowSpanState: 'badSpan' },
            0
          );
        });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects empty fallback prop without default',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-empty-no-default', setup(def) {
        def.props.define({ size: { type: 'enum', options: ['sm', 'lg'], empty: 'fallback' } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects empty fallback on a fixed-instance prop',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-empty-fixed', setup(def) {
        def.props.define({ active: { type: 'boolean', optional: true, controlMode: 'fixed-instance', empty: 'fallback' } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects a default on an optional enum prop',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-optional-default', setup(def) {
        def.props.define({ size: { type: 'enum', options: ['sm', 'lg'], optional: true, default: 'sm' } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects null as the value of a recovering optional prop',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-optional-null', setup(def) {
        const props = def.props.define({ size: { type: 'enum', options: ['sm', 'lg'], optional: true, empty: 'fallback' } });
        def.derive('bad', (read) => {
          const size = read.get(props.size);
          return size.kind === 'present' && size.value === null;
        });
        def.derive<string>('unnarrowed', (read) => read.get(props.size));
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects non-number argument to text.fromNumber',
    source: `
      import { definePrototype, text } from '@proto.ui/core/authoring';
      export default definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'bad-from-number', setup(def) {
        const label = def.derive('label', () => text.fromNumber('50'));
        return (r) => r.el('span', {}, [r.get(label)]);
      } });
    `,
  },
];

function checkUnderPublicTypes(entryPath, sourceText) {
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    types: [],
    allowImportingTsExtensions: true,
  };
  const host = ts.createCompilerHost(options);
  const origExists = host.fileExists.bind(host);
  const origGet = host.getSourceFile.bind(host);
  host.fileExists = (file) => file === entryPath || origExists(file);
  host.getSourceFile = (file, ...args) =>
    file === entryPath
      ? ts.createSourceFile(file, sourceText, args[0], true)
      : origGet(file, ...args);
  const program = ts.createProgram([entryPath], options, host);
  return ts.getPreEmitDiagnostics(program);
}

function checkUnderPrelude(entryPath, sourceText) {
  const program = createProtoProgram({
    rootNames: [entryPath],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entryPath]: sourceText },
  });
  return ts.getPreEmitDiagnostics(program);
}

test('legacy Renderer.nativeControl is public-host-only rather than portable authoring', () => {
  const entry = path.join(import.meta.dirname, '__parity_host_only_renderer.ts');
  const source = `import type { Renderer, TemplateNode } from '@proto.ui/core/authoring';
    declare const renderer: Renderer;
    const native: TemplateNode = renderer.nativeControl();`;
  const publicDiags = checkUnderPublicTypes(entry, source);
  assert.equal(publicDiags.length, 0, ts.formatDiagnostics(publicDiags, ts.createCompilerHost({})));
  const preludeDiags = checkUnderPrelude(entry, source);
  assert.equal(preludeDiags.length, 1);
  assert.equal(preludeDiags[0].code, 2339);
  assert.match(
    ts.flattenDiagnosticMessageText(preludeDiags[0].messageText, '\n'),
    /nativeControl.*Renderer/
  );
});

test('full 0.4 authoring surface type-checks identically under compiler prelude and public @proto.ui/core/authoring', () => {
  const entry = path.join(import.meta.dirname, '__parity_positive.proto.ts');
  const preludeDiags = checkUnderPrelude(entry, DUAL_SURFACE_SOURCE);
  assert.equal(
    preludeDiags.length,
    0,
    ts.formatDiagnostics(preludeDiags, ts.createCompilerHost({}))
  );
  const publicDiags = checkUnderPublicTypes(entry, DUAL_SURFACE_SOURCE);
  assert.equal(publicDiags.length, 0, ts.formatDiagnostics(publicDiags, ts.createCompilerHost({})));
});

test('negative type cases fail under both compiler prelude and public @proto.ui/core/authoring', () => {
  for (const [index, tc] of NEGATIVE_TYPE_CASES.entries()) {
    const entry = path.join(import.meta.dirname, `__parity_negative_${index}.proto.ts`);
    const preludeDiags = checkUnderPrelude(entry, tc.source);
    const publicDiags = checkUnderPublicTypes(entry, tc.source);
    assert.ok(preludeDiags.length > 0, `expected prelude type error for: ${tc.name}`);
    assert.ok(publicDiags.length > 0, `expected public .d.ts type error for: ${tc.name}`);
  }
});

test('compiler producer accepts multi-arg tw and trait/anatomy/rule/meta minimal repros', () => {
  const entry = path.join(import.meta.dirname, '__parity_producer.proto.ts');
  const source = `
    import {
      asAccessible,
      asControlLabel,
      asFocusable,
      asFocusScope,
      asTrigger,
      createAnatomyFamily,
      definePrototype,
      tw,
    } from '@proto.ui/core/authoring';

    const fam = createAnatomyFamily('btn', {
      roles: {
        root: { states: { active: 'boolean' }, focusSelf: true },
      },
    });

    export default definePrototype({
      rootSurface: {resolution:{kind:'declared',tag:'button'},layout:{kind:'explicit',targets:{}}}, name: 'bf1-producer-parity',
      setup(def) {
        const active = def.state.define<boolean>('active', { initialize: () => false });
        const motion = def.meta.preference('preference.reducedMotion');
        const focus = asFocusable();
        focus.configure({ disabled: false });
        const a11y = asAccessible();
        a11y.role('button');
        a11y.nameFromContent();
        a11y.state('pressed', active);
        asTrigger();
        const cl = asControlLabel();
        def.anatomy.claim(fam, { role: 'root' });
        const toggle = def.action('toggle', (run) => {
          const idx = run.anatomy.order.indexOfSelf(fam);
          run.set(active, idx >= 0 ? !run.get(active) : false);
        });
        a11y.action('activate', toggle);
        cl.target(toggle);
        asFocusScope({ entry: 'first', restore: 'trigger', trap: false, loop: false });
        def.expose.state('active', active);
        def.expose.method('focusSelf', focus.focusSelf);
        def.rule({
          when: (read) => read.get(active) && read.get(motion) !== 'unknown',
          style: tw('px-2', 'py-1'),
        });
        def.rule({when:()=>true,style:tw('btn','primary')});
        return r => r.slot();
      },
    });
  `;
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(program, { fileName: entry, exportName: 'default' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
});
