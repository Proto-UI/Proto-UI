import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import * as coreAuthoring from '@proto.ui/core/authoring';
import {
  AUTHORING_HOST_ONLY_TYPE_EXPORTS,
  AUTHORING_HOST_ONLY_VALUE_EXPORTS,
  AUTHORING_INTERFACE_MEMBERS,
  AUTHORING_PORTABLE_TYPE_EXPORTS,
  AUTHORING_PORTABLE_VALUE_EXPORTS,
} from '@proto.ui/core/internal';
import { AUTHORING_DECLARATIONS, createProtoProgram, PRELUDE_PATH } from '../src/frontend.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitters, inputTraces } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { chromium } from 'playwright-core';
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

  for (const [iface, expectedMembers] of Object.entries(AUTHORING_INTERFACE_MEMBERS)) {
    assert.deepEqual(
      prelude.interfaceMembers.get(iface),
      sorted(expectedMembers),
      `prelude interface ${iface} drifted from shared contract`
    );
    assert.deepEqual(
      publicDts.interfaceMembers.get(iface),
      sorted(expectedMembers),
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
  data,
  type DataShape,
  equals,
  text,
  tw,
  type AccessibleAutocompleteValue,
  type AccessibleCheckedValue,
  type AccessibleHasPopupValue,
  type AccessibleLiveValue,
  type AccessibleOrientationValue,
  type AccessibleRole,
  type AccessibleRoleValue,
  type AccessibleStateKey,
  type AccessibleStateValues,
  type ActionContextContext,
  type AxisSample,
  type ContextMenuInputIntent,
  type ContextMenuInputOptions,
  type DismissReason,
  type FocusScopeActivationOptions,
  type FocusScopeViewHandle,
  type FileSelectionFacts,
  type GeometrySample,
  type HitParticipationMode,
  type HitParticipationViewHandle,
  type ImageStatus,
  type KeyFacts,
  type MaterialSample,
  type NumberConstraints,
  type NumberListConstraints,
  type NumberListSortOrder,
  type OverlayViewHandle,
  type PointerFacts,
  type PositionSample,
  type TargetAlignmentStatus,
  type PresenceConfigurePatch,
  type PresenceOwnerHandle,
  type PresenceSample,
  type PresenceViewHandle,
  type Result,
  type ScrollViewHandle,
  type FollowingScrollViewHandle,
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

export const schema: DataShape = { plain: { flag: { optional: 'boolean' } } };
export const admitted: { flag?: boolean } | undefined = data.admit<{ flag?: boolean }>({}, schema);
export const hookModules: readonly {
  readonly id: string;
  readonly token: { readonly id: string; readonly __type?: unknown };
  readonly config: Readonly<unknown>;
}[] | undefined = sharedHook.modules;

export const ParitySurface = definePrototype({
  name: 'parity-surface',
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
    const autocomplete = def.state.define<AccessibleAutocompleteValue>('autocomplete', {
      initialize: () => 'list',
    });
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
    a11y.id('parity-surface');
    a11y.id(props.label);
    a11y.state('pressed', selected);
    a11y.state('checked', checked);
    a11y.state('hasPopup', hasPopup);
    a11y.state('live', live);
    a11y.state('autocomplete', autocomplete);
    a11y.state('multiSelectable', selected);
    a11y.state('orientation', orientation);
    a11y.state('valueMin', count);
    a11y.state('valueMax', bounded);
    a11y.state('valueNow', numProps.meter);
    a11y.state('valueNow', numProps.meter, { when: selected });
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
      const nested = run.anatomy.order.descendantsOf(family, active.at(0), 'item');
      nested.at(0).get('label');
      const part = active.at(0);
      run.targetAlignment({surface:part,scrollport:part,blockReference:part,inlineReference:part,blockTarget:part,inlineTarget:part,
        atStart:true,atEnd:false,constraints:{boundary:'layout-viewport',margin:8,minimumTargetSpanCount:1,inlineOverflow:'preserve-start',expandOnScroll:false},sizeMatch:{reference:part,targets:active}});
      run.targetAlignment(null);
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
    const onWin = def.action<[WindowSample], void>('win', () => undefined);
    const onPres = def.action<[PresenceSample], void>('pres', () => undefined);
    const onMat = def.action<[MaterialSample], void>('mat', () => undefined);

    const overlayView: OverlayViewHandle = def.view.overlay({ open: selected, portal: true, family, trigger: 'item', anchor: 'item' });
    def.view.overlay({ open: selected, modal: true, layerRole: 'panel', availableSpace: true,
      availableLayout: { edge: 'right', extent: 'fraction', fraction: 0.5,
        minimum: { unit: 'logical', value: 40 }, maximum: { unit: 'root-text', value: 20 },
        displacement: 0, inset: { size: 8, until: 0.5 },
        settle: { when: selected, response: 0.3, damping: 1 } } });
    overlayView.openOverlay('programmatic');
    overlayView.close('programmatic');
    overlayView.toggle('trigger.press');
    const overlayOpen: boolean = overlayView.isOpen();
    const scopeOptions: FocusScopeActivationOptions = { entry: 'configured', reason: 'keyboard' };
    const focusScopeView: FocusScopeViewHandle = def.view.focusScope({ entry: 'first', restore: 'trigger', trap: true, loop: true, reason: 'keyboard' });
    focusScopeView.activate(scopeOptions);
    focusScopeView.deactivate({ reason: 'pointer' });
    const scopeActive: boolean = focusScopeView.isActive();
    focusScopeView.configure({ entry: 'manual', restore: 'none', trap: false, loop: false });
    focusScopeView.focusFirst();
    focusScopeView.focusLast();
    focusScopeView.focusNext();
    focusScopeView.focusPrev();
    focusScopeView.focusSelected();
    const menuIntent = def.action<[ContextMenuInputIntent], boolean>('menuIntent', (_run, intent) => {
      void intent.origin;
      const _point: number = intent.x + intent.y;
      void _point;
      return true;
    });
    const _menuOptionsType: ContextMenuInputOptions | null = null;
    void _menuOptionsType;
    def.view.contextMenuInput({
      anatomy: family,
      inputRole: 'item',
      disabled: selected,
      onIntent: menuIntent,
    });
    def.view.positioning({ placement: 'bottom', align: 'start', onSample: onPos, targetAlignment:def.action<[TargetAlignmentStatus], void>('align',(_run, status)=>{if(status.status!=='applied') void status.reason;}) });
    def.view.boundary({ closeOnEscape: true, onDismiss });
    def.view.geometry({ revision: 1, onSample: onGeo });
    def.view.axis({ mode: 'horizontal', onSample: onAxis });
    const basis = def.state.define<'preserve-start' | 'cancel-on-extent-change'>('basis', { initialize: () => 'preserve-start' });
    def.view.axis({ mode: 'vertical', contactBasis: basis, onSample: onAxis });
    const scrollView: ScrollViewHandle = def.view.scroll({
      mode: def.derive('mode', (read): 'horizontal' | 'vertical' => (read.get(selected) ? 'horizontal' : 'vertical')),
      preserveAnchor: selected,
    });
    def.action('place', (run) => scrollView.moveTo(run.get(scrollView.vertical.position), run.get(scrollView.scrolling)));
    const chatView: FollowingScrollViewHandle = def.view.scroll({ mode: 'vertical', follow: 'end' });
    def.action('hold', (run) => {
      if (run.get(chatView.atEnd) && run.get(chatView.following)) chatView.pauseFollowing();
      else chatView.toEnd();
    });
    const scrollOutcome = scrollView.request({ kind: 'by', axis: 'vertical', delta: 12 });
    if (scrollOutcome.kind === 'rejected') void scrollOutcome.reason;
    def.view.window({ keys: props.keys, itemExtent: 24, onSample: onWin });
    const presenceView: PresenceViewHandle = def.view.presence({
      present: selected,
      mode: 'transition',
      duration: 120,
      easing: [0.2, 0, 0, 1],
      closed: { opacity: 0 },
      entered: { opacity: 1 },
      interrupt: 'reverse',
      onSample: onPres,
    });
    const presencePatch: PresenceConfigurePatch = {
      duration: 80,
      enterDuration: 60,
      leaveDuration: 40,
      interrupt: 'wait',
      easing: [0.2, 0, 0, 1],
      closed: { opacity: 0 },
      entered: { opacity: 1 },
    };
    presenceView.configure(presencePatch);
    presenceView.interrupt('immediate');
    presenceView.controls.enter();
    presenceView.controls.leave();
    presenceView.controls.complete();
    const presenceOwner: PresenceOwnerHandle | undefined = presenceView.owner();
    if (presenceOwner) {
      presenceOwner.onCompletionRequest((request) => {
        const receipt = request.receipt;
        void receipt.outcome;
        presenceOwner.settle(receipt.outcome);
        if (presenceOwner.isCurrent(receipt)) void presenceOwner.ref;
      });
    }
    def.view.material({
      source: { kind: 'in-app-backdrop' },
      content: 'follows-glass',
      onSample: onMat,
    });
    const hitMode = def.state.define<HitParticipationMode>('hitMode', {
      initialize: () => 'passthrough',
    });
    const hitView: HitParticipationViewHandle = def.view.hitParticipation({
      mode: hitMode,
      role: 'mask',
      meta: { overlayKind: 'mask' },
      staticHitInset: { top: { value: 4, unit: 'px' } },
      debugLabel: 'parity-mask',
    });
    const disposeHit = hitView.registerSelfRegion({
      role: 'mask',
      mode: 'passthrough',
      meta: { overlayKind: 'mask' },
    });
    disposeHit();
    hitView.configure({
      mode: 'disabled',
      meta: { overlayKind: 'mask' },
      staticHitInset: null,
      debugLabel: 'parity-mask',
    });

    def.rule({ when: (read) => read.get(selected), style: tw('a', 'b') });
    def.rule({ when: selected, style: tw('font-bold') });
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
        text.sliceUtf16(text.trim(formatted), 0, text.utf16Length(formatted)) === formatted &&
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
    const syncUpdated = def.action('syncUpdated', (run) => {
      const context: ActionContextContext = run.context;
      const current = context.read(ctxKey);
      const optional = context.tryRead(ctxKey);
      context.update(ctxKey, current);
      const updated = context.tryUpdate(ctxKey, (previous) => previous);
      if (optional !== null && updated) void optional;
    });
    const syncBeforeDispose = def.action('syncBeforeDispose', () => undefined);
    def.lifecycle.onUpdated(syncUpdated);
    def.lifecycle.onBeforeDispose(syncBeforeDispose);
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

export const FocusObservation = definePrototype({
  name: 'focus-observation',
  setup(def) {
    def.view.boundary({onFocusOutside: def.action<[], void>('movedOutside', () => {})});
    return (r) => r.el('div');
  },
});

export const NativeControlsSurface = definePrototype({
  name: 'native-controls-surface',
  setup(def) {
    const onEdit = def.action<[TextEditFacts], void>('edit', () => undefined);
    const onStatus = def.action<[ImageStatus], void>('status', () => undefined);
    const onSelection = def.action<[FileSelectionFacts], void>('sel', () => undefined);
    const display = def.derive<string>('display', () => '');
    def.native.textControl({ lineMode: 'single', value: display, onEdit });
    def.native.imageView({ src: 'a.png', onStatus });
    const picker = def.native.filePicker({ accept: '.txt', onSelection });
    def.expose.method('reset', picker.reset);
    return (r) => r.nativeControl();
  },
});
`;

const NEGATIVE_TYPE_CASES = [
  {
    name: 'a plain id does not supply a branded module token',
    source: `
      import type { AsHook } from '@proto.ui/core/authoring';
      const modules: AsHook<void>['modules'] = [{ id: 'test', token: { id: 'test' }, config: {} }];`,
  },
  {
    name: 'hook module declarations cannot be rewritten by consumers',
    source: `
      import type { AsHook } from '@proto.ui/core/authoring';
      declare const hook: AsHook<void>;
      if (hook.modules) hook.modules[0]!.id = 'other';`,
  },
  {
    name: 'date rejects a time zone override',
    source: `import { date } from '@proto.ui/core/authoring';
      date.format('2024-02-29', 'en-US', { timeZone: 'UTC' });`,
  },
  {
    name: 'dispatch requires the registered argument tuple',
    source: `import type { CallbackList, ActionContext } from '@proto.ui/core/authoring';
      declare const run: ActionContext;
      declare const channel: CallbackList<[number]>;
      channel.dispatch(run, 'wrong');`,
  },
  {
    name: 'target alignment rejects strings as part references',
    source: `
    import type {TargetAlignmentRequest} from '@proto.ui/core/authoring';
    const invalid:TargetAlignmentRequest['blockTarget'] = 'row';`,
  },
  {
    name: 'target alignment does not report placement samples',
    source: `
    import type {TargetAlignmentStatus} from '@proto.ui/core/authoring';
    const invalid:TargetAlignmentStatus={status:'applied',placement:'top'};`,
  },
  {
    name: 'rejects dismissal policy on a focus observer',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'mixed-boundary', setup(def) {
        const moved = def.action<[], void>('moved', () => {});
        def.view.boundary({onFocusOutside: moved, closeOnEscape: true});
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects a payload on a focus observer',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-focus-observer', setup(def) {
        const moved = def.action<[string], void>('moved', () => {});
        def.view.boundary({onFocusOutside: moved});
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects a non-text reader as a controlled editor value',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-editor', setup(def) {
        const value = def.derive<number>('amount', () => 1);
        def.native.textControl({ lineMode: 'single', value });
        return (r) => r.nativeControl();
      } });
    `,
  },
  {
    name: 'rejects unsupported accessible state key',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-a11y', setup(def) {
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
      export default definePrototype({ name: 'bad-a11y-live', setup(def) {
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
      export default definePrototype({ name: 'bad-a11y-checked', setup(def) {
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
      export default definePrototype({ name: 'bad-a11y-popup', setup(def) {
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
      export default definePrototype({ name: 'bad-a11y-orientation', setup(def) {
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
      export default definePrototype({ name: 'bad-a11y-valuenow', setup(def) {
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
      export default definePrototype({ name: 'bad-a11y-valuetext', setup(def) {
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
      export default definePrototype({ name: 'bad-a11y-role-static', setup() {
        asAccessible().role('not-a-role');
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects empty static accessible role',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-a11y-role-empty', setup() {
        asAccessible().role('');
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects unbounded string handle for accessible role',
    source: `
      import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-a11y-role-unbounded', setup(def) {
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
      export default definePrototype({ name: 'bad-control-label-naming', setup(def) {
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
      export default definePrototype({ name: 'bad-method', setup(def) {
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
      export default definePrototype({ name: 'bad-pref', setup(def) {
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
      export default definePrototype({ name: 'bad-focus-self', setup(def) {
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
      export default definePrototype({ name: 'bad-opt-write', setup(def) {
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
      export default definePrototype({ name: 'bad-opt-narrow', setup(def) {
        const opt = def.context.consumeOptional(key);
        def.derive('bad', (read) => read.get(opt).value);
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects non-boolean state as a style condition',
    source: `
      import { definePrototype, tw } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-rule-state', setup(def) {
        const count = def.state.define<number>('count', { initialize: () => 0 });
        def.rule({ when: count, style: tw('font-bold') });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects numeric constraints on boolean state',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-bool-constraint', setup(def) {
        def.state.define<boolean>('flag', { initialize: () => false, constraints: { min: 0 } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects list-only constraint on scalar number state',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-scalar-list-constraint', setup(def) {
        def.state.define<number>('n', { initialize: () => 0, constraints: { sorted: 'asc' } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects function predicate inside constraints',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-fn-constraint', setup(def) {
        def.state.define<number>('n', { initialize: () => 0, constraints: { validate: (v: number) => v > 0 } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects invalid def.view.hitParticipation mode',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-hit', setup(def) {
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
      export default definePrototype({ name: 'bad-prefix', setup(def) {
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
      export default definePrototype({ name: 'bad-table', setup(def) {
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
      export default definePrototype({ name: 'bad-empty-no-default', setup(def) {
        def.props.define({ size: { type: 'enum', options: ['sm', 'lg'], empty: 'fallback' } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects empty fallback on a fixed-instance prop',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-empty-fixed', setup(def) {
        def.props.define({ active: { type: 'boolean', optional: true, controlMode: 'fixed-instance', empty: 'fallback' } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects a default on an optional enum prop',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-optional-default', setup(def) {
        def.props.define({ size: { type: 'enum', options: ['sm', 'lg'], optional: true, default: 'sm' } });
        return (r) => r.el('div');
      } });
    `,
  },
  {
    name: 'rejects null as the value of a recovering optional prop',
    source: `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-optional-null', setup(def) {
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
    name: 'rejects optional outside a field',
    source: `import { data } from '@proto.ui/core/authoring'; data.admit(1, { optional: 'number' });`,
  },
  {
    name: 'rejects text as a UTF-16 selection offset',
    source: `
      import { definePrototype, text } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-offset', setup(def) {
        const label = def.derive('label', () => text.sliceUtf16('abc', '0', 3));
        return (r) => r.el('span', {}, [r.get(label)]);
      } });
    `,
  },
  {
    name: 'rejects non-number argument to text.fromNumber',
    source: `
      import { definePrototype, text } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad-from-number', setup(def) {
        const label = def.derive('label', () => text.fromNumber('50'));
        return (r) => r.el('span', {}, [r.get(label)]);
      } });
    `,
  },
];

function checkUnderPublicTypes(sources) {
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
  host.fileExists = (file) => Object.hasOwn(sources, path.resolve(file)) || origExists(file);
  host.getSourceFile = (file, ...args) => {
    const source = sources[path.resolve(file)];
    return source === undefined
      ? origGet(file, ...args)
      : ts.createSourceFile(file, source, args[0], true);
  };
  const program = ts.createProgram(Object.keys(sources), options, host);
  return ts.getPreEmitDiagnostics(program);
}

function checkUnderPrelude(sources) {
  const program = createProtoProgram({
    rootNames: Object.keys(sources),
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: sources,
  });
  return ts.getPreEmitDiagnostics(program);
}

test('full 0.4 authoring surface type-checks identically under compiler prelude and public @proto.ui/core/authoring', () => {
  const entry = path.join(import.meta.dirname, '__parity_positive.proto.ts');
  const sources = { [entry]: DUAL_SURFACE_SOURCE };
  const preludeDiags = checkUnderPrelude(sources);
  assert.equal(
    preludeDiags.length,
    0,
    ts.formatDiagnostics(preludeDiags, ts.createCompilerHost({}))
  );
  const publicDiags = checkUnderPublicTypes(sources);
  assert.equal(publicDiags.length, 0, ts.formatDiagnostics(publicDiags, ts.createCompilerHost({})));
});

test('negative type cases fail under both compiler prelude and public @proto.ui/core/authoring', () => {
  // Share library parsing within each surface. Each case remains a separate
  // module, and only diagnostics attributed to that module can satisfy it.
  const cases = NEGATIVE_TYPE_CASES.map(({ name, source }, index) => ({
    name,
    source,
    entry: path.join(import.meta.dirname, `__parity_negative_${index}.proto.ts`),
  }));
  const sources = Object.fromEntries(cases.map(({ entry, source }) => [entry, source]));
  for (const [label, check] of [
    ['prelude', checkUnderPrelude],
    ['public .d.ts', checkUnderPublicTypes],
  ]) {
    const rejected = new Set();
    for (const diagnostic of check(sources)) {
      if (diagnostic.category !== ts.DiagnosticCategory.Error) continue;
      const file = diagnostic.file;
      assert.ok(
        file && Object.hasOwn(sources, path.resolve(file.fileName)),
        ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
      );
      assert.ok(ts.isExternalModule(file), `expected isolated module: ${file.fileName}`);
      rejected.add(path.resolve(file.fileName));
    }
    for (const { entry, name } of cases)
      assert.ok(rejected.has(entry), `expected ${label} type error for: ${name}`);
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
      name: 'bf1-producer-parity',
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
        def.rule({ when: active, style: tw('font-bold') });
        def.rule({
          when: (read) => read.get(active) && read.get(motion) !== 'unknown',
          style: tw('px-2', 'py-1'),
        });
        return (r) => r.el('button', { tabIndex: 0, style: tw('btn', 'primary') }, [r.slot()]);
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
  const { fields, behaviors, capabilities } = produced.component;
  const active = fields.find((field) => field.binding.name === 'active');
  const rule = capabilities.find((cap) => cap.kind === 'style-rule');
  const when = rule.inputs.find((input) => input.name === 'when');
  const condition = behaviors.find((fn) => fn.binding.id === when.fn);
  assert.deepEqual(condition.dependencies, [active.binding.id]);
  assert.deepEqual(condition.body[0].value, { kind: 'state', id: active.binding.id });
});

function produceOperations(setup) {
  const entry = path.join(import.meta.dirname, '__operations.proto.ts');
  const source = `
    import { date, list, definePrototype, type ActionContext } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'operations',
      setup(def) {
        const label = def.state.define<string>('label', { initialize: () => '' });
        ${setup}
        return (r) => r.el('div', {}, [r.get(label)]);
      },
    });`;
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(program, { fileName: entry, publicName: 'Operations' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

const formatSetup = `
  const initial = date.format('0099-01-01', 'en-US', { weekday: 'long' });
  const format = def.derive<string>('format', () => date.format('2024-02-29', 'bad_locale', { weekday: 'long' }));
  def.lifecycle.onCreated(def.action('formatDay', run => {
    run.set(label, initial + run.get(format) + date.format('1900-02-29', 'en-US', {}));
  }));`;
const callbackSetup = `
  const changes = def.callbacks<[string]>('changes');
  const publish = def.action('publish', run => changes.dispatch(run, run.get(label) + '!'));
  const append = (run: ActionContext, value: string) => run.set(label, run.get(label) + value);
  changes.subscribe(append);
  def.callbacks<[string]>('changes').subscribe(append);
  changes.subscribe((run, value) => run.set(label, run.get(label) + '/' + value));
  def.lifecycle.onCreated(publish);`;

const settledSetup = `
  const held = def.state.define<{ kind: 'none' } | { kind: 'some'; value: string }>('held', {
    initialize: () => ({ kind: 'some', value: 'start' }),
  });
  const show = (run: ActionContext) => {
    const now = run.get(held);
    run.set(label, run.get(label) + (now.kind === 'some' ? now.value : '-'));
  };
  const step = (run: ActionContext, mode: string, value: string) => {
    if (mode !== 'keep') run.set(held, { kind: 'none' });
    if (value !== '') run.set(held, { kind: 'some', value });
    show(run);
  };
  def.lifecycle.onCreated(def.action('steps', run => {
    step(run, 'keep', '');
    step(run, 'clear', '');
    // Known here, and open again once a test that only the run can answer has set it.
    if (run.get(label) === 'start-') run.set(held, { kind: 'some', value: 'again' });
    show(run);
    if (run.get(label) === 'never') run.set(held, { kind: 'none' });
    show(run);
    step(run, 'clear', 'last');
  }));`;

test('date.format validates operand count, types and the closed set of date options', () => {
  const component = produceOperations(formatSetup);
  for (const change of [
    (site) => site.args.pop(),
    (site) => {
      site.args[0] = { kind: 'lit', value: { kind: 'bool', value: true } };
    },
    (site) => {
      site.args[2] = site.args[1];
    },
    (site, ir) => {
      const record = site.args[2];
      record.fields[0].name = 'timeZone';
      ir.types[Number(record.type.slice(5))].fields[0].name = 'timeZone';
    },
    (site) => {
      site.args[2].fields[0].value.value.value = 'huge';
    },
  ]) {
    const ir = structuredClone(component);
    const site = ir.behaviors.find((fn) => fn.binding.name === 'format').body[0].value;
    change(site, ir);
    assert.throws(
      () => emitters.react(ir),
      (error) => error.category === 'invalid-ir'
    );
  }
});

test('all Web targets execute UTC formatting and ordered late subscriptions in one segment', async (t) => {
  // What a constant argument settles is known at once, until a test of the run opens it again.
  const constant = produceOperations(settledSetup);
  const ir = produceOperations(formatSetup + callbackSetup);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const compiled = emit(ir);
    const settled = emit(constant);
    assert.doesNotMatch(settled, /["'](keep|clear)["']/);
    typecheckNativeModule([compiled, settled], target);
    const trace = await inputTraces(
      browser,
      target,
      'Operations',
      { compiled, settled },
      async ({ target, name }) => {
        const { createElement, createRoot, flushSync, createApp, nextTick, Vue } = window.consumer;
        const Part = window.consumer[name];
        const host = document.body.appendChild(document.createElement('main'));
        if (target === 'react') {
          const root = createRoot(host);
          flushSync(() => root.render(createElement(Part)));
          // React renders what an effect set in a task of its own; a busy machine runs it late.
          for (let frame = 0; frame < 120 && !/\/Thursday|last/.test(host.textContent); frame++)
            await new Promise(requestAnimationFrame);
        } else if (target === 'vue2') {
          new Vue({ render: (h) => h(Part) }).$mount(
            host.appendChild(document.createElement('div'))
          );
          await Vue.nextTick();
        } else if (target === 'vue3') {
          createApp(Part).mount(host);
          await nextTick();
        } else {
          const tag = `test-operations-${Math.floor(performance.now() * 1000)}`;
          customElements.define(tag, Part);
          const el = host.appendChild(document.createElement(tag));
          await Promise.resolve();
          return (el.shadowRoot ?? el).textContent;
        }
        return host.textContent;
      }
    );
    const day = 'ThursdayThursday';
    assert.equal(trace.compiled, `${day}${day}!/${day}!`, target);
    assert.equal(trace.settled, 'start-againagainlast', target);
  }
});

const methodSetup = `
  const logged = def.expose.event<string>('logged');
  def.expose.action('ordinary', def.action('ordinary', run => run.emit(logged, 'queued')));
  def.expose.method('write', def.action<[string], string>('write', (run, next) => {
    run.set(label, next);
    run.emit(logged, next);
    if (next === 'retire' || next === 'move') run.emit(logged, 'stale');
    return run.isCurrentView() ? run.get(label) : '';
  }), { disposed: 'retired' });`;
const recordSetup = `
  const fields = { from: { type: 'string', optional: true }, to: { type: 'string', optional: true } } as const;
  const props = def.props.define({ range: { type: 'object', fields, optional: true } });
  def.expose.state('range', props.range);
  def.expose.method('copyRange',def.action<[{from?:string;to?:string}],{from?:string;to?:string}>('copyRange',(run,input) => {
    const local = input;
    return {...local};
  }));
  const selected = def.state.define<{ from?: string; to?: string } | null>('selected', { initialize: () => null });
  def.expose.method('choose', def.action<[{ from?: string; to?: string } | null], { from?: string; to?: string } | null>('choose', (run, value) => {
    run.set(selected, value);
    return run.get(label) === 'reset' ? { from: 'reset' } : run.get(selected);
  }), { disposed: {} });`;
const copySetup = `
  const edited = def.expose.event<{ items: readonly string[] }>('edited', { legacyCopy: true });
  const items = def.state.define<readonly string[]>('items', { initialize: () => ['first'] });
  def.expose.method('deliver', def.action<[], readonly string[]>('deliver', run => {
    run.emit(edited, {items: [list.at(run.get(items),0,'missing'),list.at(run.get(items),1,'missing')]});
    return run.get(items);
  }), { disposed: [] });`;

test('native targets emit list lookup with an out-of-bounds fallback', () => {
  const ir = produceOperations(
    "def.expose.action('pick', def.action('pick', run => run.set(label, list.at(['a'], 2, 'missing'))));"
  );
  for (const emit of [emitFlutter, emitGpui]) assert.doesNotThrow(() => emit(ir));
});

test('native targets print dates, callback lists, methods and nullable records, and refuse what they cannot tell', () => {
  for (const setup of [formatSetup, callbackSetup, methodSetup, recordSetup, copySetup])
    for (const emit of [emitFlutter, emitGpui]) emit(produceOperations(setup));
  const show = (options) => `def.lifecycle.onCreated(def.action('show', run => {
    run.set(label, date.format('2026-10-05', 'en-US', ${options}));
  }));`;
  for (const [setup, message] of [
    [show(`{ weekday: 'long', year: 'numeric' }`), 'date.format'],
    [show(`{ day: 'numeric', year: 'numeric' }`), 'date.format'],
    [show(`{ dateStyle: 'long', weekday: 'long' }`), 'date.format'],
  ]) {
    const component = produceOperations(setup);
    for (const emit of [emitFlutter, emitGpui])
      assert.throws(
        () => emit(component),
        (error) => error.code === 'host-lowering' && error.message.includes(message)
      );
  }
});

test('Web methods return synchronously, defer ordinary calls, and preserve optional keys and null', async (t) => {
  const ir = produceOperations(methodSetup + recordSetup + copySetup);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [target, emit] of Object.entries(emitters)) {
    const compiled = emit(ir);
    typecheckNativeModule([compiled], target);
    const trace = await inputTraces(
      browser,
      target,
      'Operations',
      { compiled },
      async ({ target, name }) => {
        const { createElement, createRoot, flushSync, createApp, h, ref, Vue } = window.consumer;
        const Part = window.consumer[name];
        const host = document.body.appendChild(document.createElement('main'));
        const steps = [];
        let api;
        let retire;
        const onEdited = (value) => {
          value.items.push('edited');
          steps.push([...value.items]);
        };
        const onLogged = (value) => {
          steps.push(value);
          if (value === 'retire') retire();
          if (value === 'move') {
            api.remove();
            host.append(api);
          }
          if (value === 'outer') {
            steps.push(api.ordinary().status);
            steps.push('returned-' + api.write('inner'));
          }
        };
        const range = { from: 'first' };
        if (target === 'react') {
          const hold = (value) => {
            if (value) api = value;
          };
          const root = createRoot(host);
          retire = () => root.unmount();
          flushSync(() =>
            root.render(createElement(Part, { ref: hold, range, onLogged, onEdited }))
          );
        } else if (target === 'vue2') {
          const vm = new Vue({
            render: (create) =>
              create(Part, {
                ref: 'part',
                props: { range },
                on: { logged: onLogged, edited: onEdited },
              }),
          }).$mount(host.appendChild(document.createElement('div')));
          retire = () => vm.$destroy();
          api = vm.$refs.part.handle;
        } else if (target === 'vue3') {
          const held = ref();
          const app = createApp({
            render: () => h(Part, { ref: held, range, onLogged, onEdited }),
          });
          app.mount(host);
          retire = () => app.unmount();
          api = held.value;
        } else {
          customElements.define('test-methods', Part);
          api = document.createElement('test-methods');
          api.range = range;
          api.addEventListener('logged', (event) => onLogged(event.detail));
          api.addEventListener('edited', (event) => onEdited(event.detail));
          retire = () => api.remove();
          host.append(api);
        }
        steps.push('returned-' + api.write('outer'));
        const value = api.choose(range);
        steps.push(
          Object.keys(value),
          Object.isFrozen(value),
          Object.keys(api.choose({})),
          Object.keys(api.copyRange(range)),
          Object.keys(api.copyRange({})),
          api.choose(null)
        );
        steps.push([...api.deliver()]);
        steps.push([...api.deliver()]);
        if (target === 'web-components') steps.push('returned-' + api.write('move'));
        steps.push(api.write('retire'));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        api.choose(null).from = 'edited';
        api.deliver().push('edited');
        steps.push(api.write('late'), api.choose(null), api.deliver());
        return steps;
      }
    );
    assert.deepEqual(
      trace.compiled,
      [
        'outer',
        'queued',
        'inner',
        'returned-inner',
        'queued',
        'returned-outer',
        ['from'],
        true,
        [],
        ['from'],
        [],
        null,
        ['first', 'missing', 'edited'],
        ['first'],
        ['first', 'missing', 'edited'],
        ['first'],
        ...(target === 'web-components' ? ['move', 'returned-move'] : []),
        'retire',
        'retired',
        'retired',
        {},
        [],
      ],
      target
    );
  }
});
