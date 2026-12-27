import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { createRuntimeSession } from '@proto.ui/runtime';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import { definePrototype, type Prototype, type TemplateChildren } from '@proto.ui/core';
import { surfaceRoot } from '../src/surface';
import {
  selectRoot,
  selectTrigger,
  selectValue,
  selectContent,
  selectItem,
  asSelectValue,
} from '../src/select';
import { SELECT_AUTHORING_CONTEXT, SELECT_CONTEXT, SELECT_FAMILY } from '../src/select/shared';
import { progressRoot, progressValue, progressIndicator } from '../src/progress';
import { meterRoot, meterValue, meterIndicator } from '../src/meter';
import { inputOtpRoot, inputOtpSlot } from '../src/input-otp';
import { virtualListRoot } from '../src/virtual-list';
import { calendarRangeAvailable } from '../src/calendar/selection';
import { dataView } from '../src/data-table/model';

for (const proto of [
  surfaceRoot,
  selectRoot,
  selectTrigger,
  selectValue,
  selectContent,
  selectItem,
  progressRoot,
  progressValue,
  progressIndicator,
  meterRoot,
  meterValue,
  meterIndicator,
  inputOtpRoot,
  inputOtpSlot,
  virtualListRoot,
]) {
  AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

function makeSession<P extends Record<string, any>>(
  proto: Prototype<P>,
  opts: {
    props?: P;
    token?: object;
    parentToken?: object;
    parents?: Map<unknown, unknown>;
    protos?: Map<unknown, Prototype<any>>;
    onCommit?: (children: TemplateChildren) => void;
    deferFirstCommit?: boolean;
  } = {}
) {
  let rawProps = (opts.props ?? {}) as P;
  const token = opts.token ?? {};
  const protos = opts.protos ?? new Map<unknown, Prototype<any>>();
  protos.set(token, proto);
  if (opts.parents && opts.parentToken) {
    opts.parents.set(token, opts.parentToken);
  }
  let commits = 0;
  let lastChildren: TemplateChildren = [];
  let releaseFirstCommit: (() => void) | null = null;

  const session = createRuntimeSession(proto, {
    prototypeName: proto.name,
    getRawProps: () => rawProps,
    schedule: (task) => task(),
    commit: (children, signal) => {
      commits++;
      lastChildren = children;
      opts.onCommit?.(children);
      if (opts.deferFirstCommit && commits === 1 && signal) {
        releaseFirstCommit = () => signal.done();
        return;
      }
      signal?.done();
    },
    onRuntimeReady: (wiring) => {
      if (opts.parents) {
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, token],
          [CONTEXT_PARENT_CAP, (node: unknown) => opts.parents!.get(node) ?? null],
        ]);
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, token],
          [ANATOMY_PARENT_CAP, (node: unknown) => opts.parents!.get(node) ?? null],
          [ANATOMY_GET_PROTO_CAP, (node: unknown) => protos.get(node) ?? null],
          [ANATOMY_ROOT_TARGET_CAP, () => null],
        ]);
      }
    },
  });

  return {
    session,
    token,
    get commits() {
      return commits;
    },
    get lastChildren() {
      return lastChildren;
    },
    releaseFirstCommit: () => {
      releaseFirstCommit?.();
      releaseFirstCommit = null;
    },
    setProps(next: P) {
      rawProps = next;
      session.controller.applyRawProps(next);
    },
  };
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Base surface, select, progress, and model state sync', () => {
  it('surfaceRoot accepts transitionState="preparing" without falling back to entered', async () => {
    let observed = '';
    const probe = definePrototype<{ transitionState?: string }>({
      name: 'test-wave10-surface-preparing',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(def) {
        const inner = surfaceRoot.setup(def as any);
        def.lifecycle.onCreated((run) => {
          observed = String(run.props.get().transitionState);
        });
        return inner;
      },
    });
    const host = makeSession(probe, { props: { transitionState: 'preparing' } });
    await host.session.mount();
    expect(observed).toBe('preparing');
    await host.session.dispose();
  });

  it('selectValue flushes pre-mount context changes on mount and resyncs when moved between roots', async () => {
    const parents = new Map<unknown, unknown>();
    const protos = new Map<unknown, Prototype<any>>();
    const providerProto = definePrototype<{ value?: string; textValue?: string }>({
      name: 'test-wave10-select-provider',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(def) {
        def.anatomy.claim(SELECT_FAMILY, { role: 'root' });
        def.props.define({
          value: { type: 'string', empty: 'fallback' },
          textValue: { type: 'string', empty: 'fallback' },
        });
        def.props.setDefaults({ value: 'a', textValue: 'Alpha' });
        def.context.provide(SELECT_CONTEXT, {
          value: 'a',
          textValue: 'Alpha',
          open: false,
          disabled: false,
          readOnly: false,
          required: false,
          invalid: false,
          activeValue: '',
        } as any);
        def.context.provide(SELECT_AUTHORING_CONTEXT, {
          open: false,
          value: 'a',
          textValue: 'Alpha',
          disabled: false,
        } as any);
        def.props.watchAll((run) => {
          const p = run.props.get();
          run.context.update(SELECT_CONTEXT, (prev: any) => ({
            ...prev,
            value: p.value ?? '',
            textValue: p.textValue ?? '',
          }));
          run.context.update(SELECT_AUTHORING_CONTEXT, {
            open: false,
            value: p.value ?? '',
            textValue: p.textValue ?? '',
            disabled: false,
          } as any);
        });
        return (r) => r.slot();
      },
    });
    const rootHost = makeSession(providerProto as any, {
      props: { value: 'a', textValue: 'Alpha' },
      parents,
      protos,
    });
    const valueHost = makeSession(selectValue as any, {
      props: { placeholder: 'Pick one' },
      parentToken: rootHost.token,
      parents,
      protos,
      deferFirstCommit: true,
    });

    await rootHost.session.mount();
    const mounting = valueHost.session.mount();
    // Initial render committed 'Alpha' before onMounted; mutate context before mount finishes.
    expect(valueHost.lastChildren).toEqual('Alpha');
    rootHost.setProps({ value: 'b', textValue: 'Beta' });
    valueHost.releaseFirstCommit();
    await mounting;
    expect(valueHost.lastChildren).toEqual('Beta');

    await valueHost.session.dispose();

    // WC retained DOM move between roots resyncs via onUpdated.
    const rootA = document.createElement('base-select-root') as any;
    const valueEl = document.createElement('base-select-value') as any;
    const itemA = document.createElement('base-select-item') as any;
    setElementProps(rootA, { value: 'a' });
    setElementProps(itemA, { value: 'a', textValue: 'Alpha' });
    rootA.append(valueEl, itemA);

    const rootB = document.createElement('base-select-root') as any;
    const itemB = document.createElement('base-select-item') as any;
    setElementProps(rootB, { value: 'b' });
    setElementProps(itemB, { value: 'b', textValue: 'Beta' });
    rootB.append(itemB);

    document.body.append(rootA, rootB);
    await flush();
    expect(valueEl.getExposes().displayValue.get()).toBe('Alpha');
    expect(valueEl.textContent).toBe('Alpha');

    rootB.append(valueEl);
    await flush();
    expect(valueEl.getExposes().displayValue.get()).toBe('Beta');
    expect(valueEl.textContent).toBe('Beta');

    // A subclass overriding render() without calling asSelectValue().render must mount without infinite recursion.
    const customRenderValue = definePrototype({
      name: 'test-wave10-custom-render-select-value',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {
        const handles = asSelectValue().stateHandles!;
        return () => (handles.displayValue.get() ? [handles.displayValue.get()] : null);
      },
    });
    const customHost = makeSession(customRenderValue as any, {
      parentToken: rootHost.token,
      parents,
      protos,
    });
    await customHost.session.mount();
    expect(customHost.lastChildren).toEqual(['Beta']);
    await customHost.session.dispose();
    await rootHost.session.dispose();
  });

  it('progress and meter value/indicator prevent re-entrant clobbering, resync on reparent, and avoid indicator rerenders', async () => {
    const progressA = document.createElement('base-progress-root') as any;
    const pValue = document.createElement('base-progress-value') as any;
    const pIndicator = document.createElement('base-progress-indicator') as any;
    setElementProps(progressA, { value: 25, max: 100 });
    progressA.append(pValue, pIndicator);

    const progressB = document.createElement('base-progress-root') as any;
    setElementProps(progressB, { value: 80, max: 100 });
    document.body.append(progressA, progressB);
    await flush();

    expect(pValue.textContent).toBe('25');

    // Re-entrant update from exposed state subscriber should not be clobbered by stale outer sync.
    let reentered = false;
    const unsub = pValue.getExposes().value.subscribe(() => {
      if (!reentered && pValue.getExposes().value.get() === 40) {
        reentered = true;
        setElementProps(progressA, { value: 90, max: 100 });
      }
    });
    setElementProps(progressA, { value: 40, max: 100 });
    await flush();
    unsub();

    expect(pValue.getExposes().value.get()).toBe(90);
    expect(pValue.getExposes().percentage.get()).toBe(90);
    expect(pValue.textContent).toBe('90');

    // Reparent to progressB resyncs rendered text and state.
    progressB.append(pValue);
    await flush();
    expect(pValue.getExposes().value.get()).toBe(80);
    expect(pValue.textContent).toBe('80');

    // Indicator should not call run.update() when valueText changes.
    const parents = new Map<unknown, unknown>();
    const protos = new Map<unknown, Prototype<any>>();
    const rootHost = makeSession(progressRoot as any, {
      props: { value: 10, max: 100 },
      parents,
      protos,
    });
    const indHost = makeSession(progressIndicator as any, {
      parentToken: rootHost.token,
      parents,
      protos,
    });
    await rootHost.session.mount();
    await indHost.session.mount();
    const commitsAfterMount = indHost.commits;
    rootHost.setProps({ value: 55, max: 100 });
    expect(indHost.commits).toBe(commitsAfterMount);
    await indHost.session.dispose();
    await rootHost.session.dispose();

    // Meter reparenting, re-entrancy, and indicator no-rerender check
    const meterA = document.createElement('base-meter-root') as any;
    const mValue = document.createElement('base-meter-value') as any;
    const mIndicator = document.createElement('base-meter-indicator') as any;
    setElementProps(meterA, { value: 20, max: 100 });
    meterA.append(mValue, mIndicator);

    const meterB = document.createElement('base-meter-root') as any;
    setElementProps(meterB, { value: 75, max: 100 });
    document.body.append(meterA, meterB);
    await flush();
    expect(mValue.textContent).toBe('20');

    let meterReentered = false;
    const unsubMeter = mValue.getExposes().value.subscribe(() => {
      if (!meterReentered && mValue.getExposes().value.get() === 30) {
        meterReentered = true;
        setElementProps(meterA, { value: 65, max: 100 });
      }
    });
    setElementProps(meterA, { value: 30, max: 100 });
    await flush();
    unsubMeter();
    expect(mValue.getExposes().value.get()).toBe(65);
    expect(mValue.getExposes().percentage.get()).toBe(65);
    expect(mValue.textContent).toBe('65');

    meterB.append(mValue);
    await flush();
    expect(mValue.getExposes().value.get()).toBe(75);
    expect(mValue.textContent).toBe('75');

    const meterParents = new Map<unknown, unknown>();
    const meterProtos = new Map<unknown, Prototype<any>>();
    const meterRootHost = makeSession(meterRoot as any, {
      props: { value: 10, max: 100 },
      parents: meterParents,
      protos: meterProtos,
    });
    const meterIndHost = makeSession(meterIndicator as any, {
      parentToken: meterRootHost.token,
      parents: meterParents,
      protos: meterProtos,
    });
    await meterRootHost.session.mount();
    await meterIndHost.session.mount();
    const meterIndCommits = meterIndHost.commits;
    meterRootHost.setProps({ value: 55, max: 100 });
    expect(meterIndHost.commits).toBe(meterIndCommits);
    await meterIndHost.session.dispose();
    await meterRootHost.session.dispose();
  });

  it('inputOtpSlot avoids stale re-entrant clobbering, resyncs on reparent, and skips rerenders when character is unchanged', async () => {
    const otpA = document.createElement('base-input-otp-root') as any;
    const slot0 = document.createElement('base-input-otp-slot') as any;
    setElementProps(otpA, { value: '12', length: 4 });
    setElementProps(slot0, { index: 0 });
    otpA.append(slot0);

    const otpB = document.createElement('base-input-otp-root') as any;
    setElementProps(otpB, { value: '98', length: 4 });
    document.body.append(otpA, otpB);
    await flush();

    expect(slot0.textContent).toBe('1');
    expect(slot0.getExposes().filled.get()).toBe(true);

    // Re-entrant character change clears back to empty without stale outer filled=true clobbering it.
    let reentered = false;
    const unsub = slot0.getExposes().character.subscribe(() => {
      if (!reentered && slot0.getExposes().character.get() === '5') {
        reentered = true;
        setElementProps(otpA, { value: '', length: 4 });
      }
    });
    setElementProps(otpA, { value: '56', length: 4 });
    await flush();
    unsub();
    expect(slot0.getExposes().character.get()).toBe('');
    expect(slot0.getExposes().filled.get()).toBe(false);
    expect(slot0.textContent).toBe('');

    // Reparenting to otpB resyncs character and text.
    otpB.append(slot0);
    await flush();
    expect(slot0.getExposes().character.get()).toBe('9');
    expect(slot0.textContent).toBe('9');

    // Selection/disabled update without character change should not call run.update().
    const parents = new Map<unknown, unknown>();
    const protos = new Map<unknown, Prototype<any>>();
    const rootHost = makeSession(inputOtpRoot as any, {
      props: { value: '42', length: 4, disabled: false },
      parents,
      protos,
    });
    const slotHost = makeSession(inputOtpSlot as any, {
      props: { index: 0 },
      parentToken: rootHost.token,
      parents,
      protos,
    });
    await rootHost.session.mount();
    await slotHost.session.mount();
    const commitsAfterMount = slotHost.commits;
    rootHost.setProps({ value: '42', length: 4, disabled: true });
    expect(slotHost.commits).toBe(commitsAfterMount);
    await slotHost.session.dispose();
    await rootHost.session.dispose();
  });

  it('virtualListRoot updates logicalCount on programmatic setItems and preserves items across unrelated prop updates', async () => {
    const root = document.createElement('base-virtual-list-root') as any;
    setElementProps(root, { a11yLabel: 'Initial', overscanItems: 2 });
    document.body.append(root);
    await flush();

    const collection = root.getExposes().getCollection();
    collection.setItems(['r1', 'r2', 'r3']);
    await flush();
    expect(root.getExposes().logicalCount.get()).toBe(3);

    setElementProps(root, { a11yLabel: 'Renamed', overscanItems: 4 });
    await flush();
    expect(collection.snapshot().keys).toEqual(['r1', 'r2', 'r3']);
    expect(root.getExposes().logicalCount.get()).toBe(3);
  });

  it('calendarRangeAvailable rejects NaN minNights/maxNights constraints', () => {
    expect(calendarRangeAvailable({}, { minNights: Number.NaN })).toBe(false);
    expect(calendarRangeAvailable({}, { maxNights: Number.NaN })).toBe(false);
    expect(calendarRangeAvailable({ from: '2026-05-10' }, { minNights: Number.NaN })).toBe(false);
    expect(
      calendarRangeAvailable(
        { from: '2026-05-10', to: '2026-05-12' },
        { minNights: 1, maxNights: 5 }
      )
    ).toBe(true);
  });

  it('dataView sorts numeric columns containing NaN and Infinity with strict weak ordering', () => {
    const rows = [
      { id: 'r1', score: 10 },
      { id: 'r2', score: Number.NaN },
      { id: 'r3', score: 2 },
      { id: 'r4', score: null },
      { id: 'r5', score: Number.POSITIVE_INFINITY },
      { id: 'r6', score: -5 },
      { id: 'r7', score: Number.NaN },
    ];
    const asc = dataView(rows, { sortKey: 'score', sortDirection: 'ascending' });
    expect(asc.rows.map((r) => r.id)).toEqual(['r6', 'r3', 'r1', 'r5', 'r2', 'r4', 'r7']);

    const desc = dataView(rows, { sortKey: 'score', sortDirection: 'descending' });
    expect(desc.rows.map((r) => r.id)).toEqual(['r2', 'r4', 'r7', 'r5', 'r1', 'r3', 'r6']);
  });
});
