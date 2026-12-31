import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { definePrototype as defineAuthoringPrototype } from '@proto.ui/core/authoring';
import { createRuntimeSession } from '@proto.ui/runtime';
import { definePrototype, type Prototype } from '@proto.ui/core';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import {
  AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP,
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import { radioGroupRoot, radioGroupItem } from '../src/radio-group';
import { RADIO_GROUP_CONTEXT } from '../src/radio-group/shared';
import {
  checkboxGroupRoot,
  checkboxGroupItem,
  CHECKBOX_GROUP_CONTEXT,
} from '../src/checkbox-group';
import { checkboxRoot, checkboxIndicator } from '../src/checkbox';
import { fieldRoot, fieldSwitch, fieldControl, fieldCheckbox, FIELD_CONTEXT } from '../src/field';
import { tabsRoot, tabsList, tabsTrigger, tabsContent } from '../src/tabs';
import { switchRoot, switchThumb } from '../src/switch';
import {
  sliderRoot,
  sliderTrack,
  sliderFieldThumb,
  sliderValuesRoot,
  sliderValuesTrack,
  sliderValuesThumb,
} from '../src/slider';
import { numberFieldRoot, numberFieldControl } from '../src/number-field';

let tagSeq = 0;
function define<P extends Record<string, any>, E extends Record<string, any>>(
  proto: Prototype<P, E>,
  label: string
) {
  const tag = `pui-w2a-${label}-${++tagSeq}`;
  AdaptToWebComponent(proto, { registerAs: tag });
  return tag;
}

async function flush() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

function createRuntimeHarness() {
  const parents = new Map<object, object | null>();
  const prototypes = new Map<object, Prototype<any, any>>();
  const globalTarget = new EventTarget();
  const cleanups: Array<() => Promise<void>> = [];

  async function mount(proto: Prototype<any, any>, parent: object | null = null, props: any = {}) {
    const identity = document.createElement('div');
    parents.set(identity, parent);
    prototypes.set(identity, proto);
    const rootTarget = new EventTarget();
    let exposes: any;
    const events: Array<{ key: string; payload: unknown }> = [];
    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => props,
      schedule: (fn) => fn(),
      scheduleDelay: (ms, fn) => {
        const id = setTimeout(fn, ms);
        return { cancel: () => clearTimeout(id) };
      },
      commit: (_children, signal) => signal?.done(),
      onRuntimeReady(wiring) {
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, identity],
          [ANATOMY_PARENT_CAP, (token: object) => parents.get(token) ?? null],
          [ANATOMY_GET_PROTO_CAP, (token: object) => prototypes.get(token)],
          [ANATOMY_ROOT_TARGET_CAP, (token: object) => token],
        ]);
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, identity],
          [CONTEXT_PARENT_CAP, (token: object) => parents.get(token) ?? null],
        ]);
        wiring.attach('event', [
          [EVENT_ROOT_TARGET_CAP, () => rootTarget],
          [EVENT_GLOBAL_TARGET_CAP, () => globalTarget],
        ]);
        wiring.attach('as-trigger', [
          [AS_TRIGGER_INSTANCE_CAP, identity],
          [AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP, () => rootTarget],
          [AS_TRIGGER_PARENT_CAP, (token: object) => parents.get(token) ?? null],
          [AS_TRIGGER_GET_PROTO_CAP, (token: object) => prototypes.get(token)],
        ]);
        wiring.attach('expose-state', [[EXPOSES_RECORD_SINK_CAP, (next: any) => (exposes = next)]]);
        wiring.attach('expose-event', [
          [EXPOSE_EVENT_SINK_CAP, (key: string, payload: unknown) => events.push({ key, payload })],
        ]);
      },
    });
    await session.mount();
    cleanups.push(() => session.dispose());
    return {
      identity,
      session,
      rootTarget,
      events,
      get exposes() {
        return exposes;
      },
      emit(type: string) {
        rootTarget.dispatchEvent(new CustomEvent(type, { detail: { type } }));
      },
    };
  }

  return {
    mount,
    globalTarget,
    async dispose() {
      for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function pointerClick(target: HTMLElement) {
  target.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, button: 0 })
  );
  target.dispatchEvent(
    new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true, button: 0 })
  );
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, detail: 1 }));
}

describe('Base radio, checkbox, and group state transitions', () => {
  it('RadioGroup restores roving tabIndex and accepts same-turn requestValue after re-enabling', async () => {
    const Root = define(radioGroupRoot, 'rg-root');
    const Item = define(radioGroupItem, 'rg-item');

    const root = document.createElement(Root) as any;
    setElementProps(root, { disabled: true });
    const a = document.createElement(Item) as any;
    const b = document.createElement(Item) as any;
    setElementProps(a, { value: 'a' });
    setElementProps(b, { value: 'b' });
    root.append(a, b);
    document.body.append(root);
    await flush();

    expect(a.getAttribute('tabindex')).toBeNull();
    expect(b.getAttribute('tabindex')).toBeNull();

    setElementProps(root, { disabled: false });
    await flush();
    expect(a.getAttribute('tabindex')).toBe('0');
    expect(b.getAttribute('tabindex')).toBe('-1');

    // Toggle false -> true -> false and verify same-turn requestValue succeeds.
    setElementProps(root, { disabled: true });
    await flush();
    expect(a.getAttribute('tabindex')).toBeNull();

    setElementProps(root, { disabled: false });
    expect(root.getExposes().requestValue('b')).toBe(true);
    await flush();
    expect(root.getExposes().value.get()).toBe('b');
    expect(b.getAttribute('tabindex')).toBe('0');
  });

  it('CheckboxGroup resetValue does not crash or emit stale valueChange when publish() unmounts root', async () => {
    const h = createRuntimeHarness();
    let unmountOnContext: (() => void) | null = null;
    const cgObserver = definePrototype({
      name: 'test-cg-observer',
      setup(def) {
        def.context.subscribe(CHECKBOX_GROUP_CONTEXT, () => {
          unmountOnContext?.();
        });
      },
    });
    const root = await h.mount(checkboxGroupRoot, null, { value: ['a'] });
    const item = await h.mount(checkboxGroupItem, root.identity, { value: 'a' });
    await h.mount(cgObserver, root.identity, {});
    expect(item.exposes.checked.get()).toBe(true);

    // Context subscriber synchronously unmounts Root during publish() inside resetValue().
    let unmounted = false;
    unmountOnContext = () => {
      if (!unmounted) {
        unmounted = true;
        void root.session.unmount();
      }
    };

    expect(() => root.session.invokeInCallbackScope(() => root.exposes.resetValue())).not.toThrow();
    expect(unmounted).toBe(true);
    expect(root.events.filter((e) => e.key === 'valueChange')).toEqual([]);

    // Also verify onBeforeDispose cancels pending focusTask cleanly without throwing.
    unmountOnContext = null;
    const root2 = await h.mount(checkboxGroupRoot, null, { defaultValue: [] });
    root2.session.invokeInCallbackScope(() => root2.exposes.__focus());
    await root2.session.dispose();
    await flush();
    await h.dispose();
  });

  it('FieldRoot validate() and resolveValidation() suppress stale validityChange when publish() resets or unmounts', async () => {
    const h = createRuntimeHarness();
    let onContextUpdate: (() => void) | null = null;
    const observerProto = definePrototype({
      name: 'test-field-observer',
      setup(def) {
        def.context.subscribe(FIELD_CONTEXT, () => {
          onContextUpdate?.();
        });
      },
    });

    const field = await h.mount(fieldRoot, null, { required: true });
    await h.mount(fieldControl, field.identity, {});
    await h.mount(observerProto, field.identity, {});

    // 1) Subscriber calls resetValidation() during synchronous validate() -> no validityChange.
    let triggeredReset = false;
    onContextUpdate = () => {
      if (!triggeredReset && field.exposes.getValidity().status === 'invalid') {
        triggeredReset = true;
        field.exposes.resetValidation();
      }
    };
    field.session.invokeInCallbackScope(() => field.exposes.validate());
    expect(triggeredReset).toBe(true);
    expect(field.events.filter((e) => e.key === 'validityChange')).toEqual([]);

    // 2) Subscriber calls resetValidation() during resolveValidation() -> no stale validityChange.
    onContextUpdate = null;
    const asyncField = await h.mount(fieldRoot, null, { externalValidation: true });
    await h.mount(fieldControl, asyncField.identity, {});
    await h.mount(observerProto, asyncField.identity, {});
    let reqId: string | null = null;
    asyncField.session.invokeInCallbackScope(() => {
      reqId = asyncField.exposes.validate();
    });
    expect(typeof reqId).toBe('string');

    let resetOnResolve = false;
    onContextUpdate = () => {
      if (!resetOnResolve && asyncField.exposes.getValidity().status === 'invalid') {
        resetOnResolve = true;
        asyncField.exposes.resetValidation();
      }
    };
    asyncField.session.invokeInCallbackScope(() =>
      asyncField.exposes.resolveValidation(reqId!, { invalid: true, errors: ['bad'] })
    );
    expect(resetOnResolve).toBe(true);
    expect(asyncField.events.filter((e) => e.key === 'validityChange')).toEqual([]);

    await h.dispose();
  });

  it('Tabs blocks disabled post-click selection, falls back roving entry on controlled disabled value, and ignores empty value=""', async () => {
    const Root = define(tabsRoot, 'tabs-root');
    const List = define(tabsList, 'tabs-list');
    const Trigger = define(tabsTrigger, 'tabs-trigger');
    const Content = define(tabsContent, 'tabs-content');

    // 1) Controlled value targeting a disabled tab falls back activeValue to enabled tab.
    const root = document.createElement(Root) as any;
    setElementProps(root, { value: 'a' });
    const list = document.createElement(List) as any;
    const tA = document.createElement(Trigger) as any;
    setElementProps(tA, { value: 'a', disabled: true });
    const tB = document.createElement(Trigger) as any;
    setElementProps(tB, { value: 'b' });
    const tEmpty = document.createElement(Trigger) as any; // omitted value === ''
    const cEmpty = document.createElement(Content) as any; // omitted value === ''
    list.append(tA, tB, tEmpty);
    root.append(list, cEmpty);
    document.body.append(root);
    await flush();

    expect(tB.getAttribute('tabindex')).toBe('0');

    // 2) Empty value="" does not match ctx.value === "".
    setElementProps(root, { value: '' });
    await flush();
    expect(tEmpty.getExposes().selected.get()).toBe(false);
    expect(cEmpty.getExposes().current.get()).toBe(false);
    expect(cEmpty.getExposes().hidden.get()).toBe(true);

    // 3) Disabling a trigger mid-press before release blocks activation at confirmation.
    const changes: string[] = [];
    root.addEventListener('valueChange', (e: any) => changes.push(e.detail.value));
    tB.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, isPrimary: true, button: 0 })
    );
    setElementProps(tB, { value: 'b', disabled: true });
    await flush();
    tB.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: 1, isPrimary: true, button: 0 })
    );
    tB.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, detail: 1 }));
    await flush();
    expect(changes).toEqual([]);
  });

  it('Controlled Field controls (FieldSwitch, CheckboxGroup, Slider, NumberField) validate microtask commits and suppress rejected proposals', async () => {
    const Field = define(fieldRoot, 'f-root');

    // 1) FieldSwitch async microtask acceptance triggers onChange validation.
    const Switch = define(fieldSwitch, 'f-sw');
    const f1 = document.createElement(Field) as any;
    setElementProps(f1, { validationMode: 'onChange', externalValidation: true });
    const sw = document.createElement(Switch) as any;
    setElementProps(sw, { checked: false });
    f1.append(sw);
    document.body.append(f1);
    await flush();

    const swReqs: any[] = [];
    f1.addEventListener('validationRequest', (e: any) => swReqs.push(e.detail));
    // Rejection emits nothing.
    pointerClick(sw);
    await flush();
    expect(swReqs).toEqual([]);

    // Async microtask acceptance emits validationRequest with new truth.
    sw.addEventListener('checkedChange', (e: any) => {
      queueMicrotask(() => setElementProps(sw, { checked: e.detail.checked }));
    });
    pointerClick(sw);
    await flush();
    expect(swReqs.map((r) => r.value)).toEqual([true]);

    // 2) CheckboxGroup controlled rejection vs microtask acceptance.
    const CgRoot = define(checkboxGroupRoot, 'f-cg-root');
    const CgItem = define(checkboxGroupItem, 'f-cg-item');
    const f2 = document.createElement(Field) as any;
    setElementProps(f2, { validationMode: 'onChange', externalValidation: true });
    const cg = document.createElement(CgRoot) as any;
    setElementProps(cg, { value: ['a'] });
    const cgA = document.createElement(CgItem) as any;
    const cgB = document.createElement(CgItem) as any;
    setElementProps(cgA, { value: 'a' });
    setElementProps(cgB, { value: 'b' });
    cg.append(cgA, cgB);
    f2.append(cg);
    document.body.append(f2);
    await flush();

    const cgReqs: any[] = [];
    f2.addEventListener('validationRequest', (e: any) => cgReqs.push(e.detail));
    cg.getExposes().requestToggle('b');
    await flush();
    expect(cgReqs).toEqual([]);

    cg.addEventListener('valueChange', (e: any) => {
      queueMicrotask(() => setElementProps(cg, { value: e.detail.value }));
    });
    cg.getExposes().requestToggle('b');
    await flush();
    expect(cgReqs.map((r) => r.value)).toEqual([['a', 'b']]);

    // 3) Scalar Slider controlled rejection vs microtask acceptance.
    const SlRoot = define(sliderRoot, 'f-sl-root');
    const SlTrack = define(sliderTrack, 'f-sl-track');
    const SlThumb = define(sliderFieldThumb, 'f-sl-thumb');
    const f3 = document.createElement(Field) as any;
    setElementProps(f3, { validationMode: 'onChange', externalValidation: true });
    const sl = document.createElement(SlRoot) as any;
    setElementProps(sl, { value: 25 });
    const track = document.createElement(SlTrack) as any;
    const thumb = document.createElement(SlThumb) as any;
    track.append(thumb);
    sl.append(track);
    f3.append(sl);
    document.body.append(f3);
    await flush();

    const slReqs: any[] = [];
    f3.addEventListener('validationRequest', (e: any) => slReqs.push(e.detail));
    sl.getExposes().requestValue(75);
    await flush();
    expect(slReqs).toEqual([]);

    sl.addEventListener('valueChange', (e: any) => {
      queueMicrotask(() => setElementProps(sl, { value: e.detail.value }));
    });
    sl.getExposes().requestValue(75);
    await flush();
    expect(slReqs.map((r) => r.value)).toEqual([75]);

    // 4) NumberField controlled rejection vs microtask acceptance.
    const NfRoot = define(numberFieldRoot, 'f-nf-root');
    const NfCtrl = define(numberFieldControl, 'f-nf-ctrl');
    const f4 = document.createElement(Field) as any;
    setElementProps(f4, { validationMode: 'onChange', externalValidation: true });
    const nf = document.createElement(NfRoot) as any;
    setElementProps(nf, { value: 10 });
    const ctrl = document.createElement(NfCtrl) as any;
    nf.append(ctrl);
    f4.append(nf);
    document.body.append(f4);
    await flush();

    const nfReqs: any[] = [];
    f4.addEventListener('validationRequest', (e: any) => nfReqs.push(e.detail));
    nf.getExposes().stepBy(1);
    await flush();
    expect(nfReqs).toEqual([]);

    nf.addEventListener('valueChange', (e: any) => {
      queueMicrotask(() => setElementProps(nf, { value: e.detail.value }));
    });
    nf.getExposes().stepBy(1);
    await flush();
    expect(nfReqs.map((r) => r.value)).toEqual([11]);
  });

  it('Switch, Checkbox, RadioGroupItem, TabsTrigger, and SliderValuesThumb clear transient pointer states on press.cancel, pointer.cancel, readOnly, and unmount', async () => {
    const h = createRuntimeHarness();

    const sw = await h.mount(switchRoot, null, {});
    const cb = await h.mount(checkboxRoot, null, {});
    const rg = await h.mount(radioGroupRoot, null, {});
    const rgItem = await h.mount(radioGroupItem, rg.identity, { value: 'a' });
    const tb = await h.mount(tabsRoot, null, { defaultValue: 'a' });
    const tbList = await h.mount(tabsList, tb.identity, {});
    const tbTrig = await h.mount(tabsTrigger, tbList.identity, { value: 'a' });

    for (const part of [sw, cb, rgItem, tbTrig]) {
      part.emit('pointer.enter');
      part.emit('pointer.down');
      expect(part.exposes.hovered.get()).toBe(true);
      expect(part.exposes.pressed.get()).toBe(true);

      part.emit('press.cancel');
      expect(part.exposes.hovered.get()).toBe(false);
      expect(part.exposes.pressed.get()).toBe(false);

      part.emit('pointer.enter');
      part.emit('pointer.down');
      await part.session.unmount();
      expect(part.exposes.hovered.get()).toBe(false);
      expect(part.exposes.pressed.get()).toBe(false);
    }

    // readOnly FieldSwitch ignores pointer.down
    const f = await h.mount(fieldRoot, null, { readOnly: true });
    const fsw = await h.mount(fieldSwitch, f.identity, {});
    fsw.emit('pointer.down');
    expect(fsw.exposes.pressed.get()).toBe(false);

    // SliderValuesThumb clears hovered on pointer.cancel
    const svRoot = await h.mount(sliderValuesRoot, null, { defaultValues: [25, 75] });
    const svTrack = await h.mount(sliderValuesTrack, svRoot.identity, {});
    const svThumb = await h.mount(sliderValuesThumb, svTrack.identity, {});
    svThumb.emit('pointer.enter');
    expect(svThumb.exposes.hovered.get()).toBe(true);
    svThumb.emit('pointer.cancel');
    expect(svThumb.exposes.hovered.get()).toBe(false);

    await h.dispose();
  });

  it('SliderRoot cancels active logical interaction when inherited FIELD_CONTEXT becomes disabled or readOnly', async () => {
    const Field = define(fieldRoot, 'sl-fc-field');
    const SlRoot = define(sliderRoot, 'sl-fc-root');
    const SlTrack = define(sliderTrack, 'sl-fc-track');
    const SlThumb = define(sliderFieldThumb, 'sl-fc-thumb');

    const field = document.createElement(Field) as any;
    const sl = document.createElement(SlRoot) as any;
    setElementProps(sl, { value: 25 });
    const track = document.createElement(SlTrack) as any;
    const thumb = document.createElement(SlThumb) as any;
    track.append(thumb);
    sl.append(track);
    field.append(sl);
    document.body.append(field);
    await flush();

    expect(sl.getExposes().beginInteraction()).toBe(true);
    sl.getExposes().requestValue(60);
    expect(sl.getExposes().dragging.get()).toBe(true);
    expect(sl.getExposes().displayPercentage.get()).toBe(60);

    setElementProps(field, { readOnly: true });
    await flush();
    expect(sl.getExposes().dragging.get()).toBe(false);
    expect(sl.getExposes().displayPercentage.get()).toBe(25);
  });

  it('CheckboxRoot publishes aria-checked and CheckboxIndicator context before emitting uncontrolled checkedChange', async () => {
    const Root = define(checkboxRoot, 'cb-pub-root');
    const Indicator = define(checkboxIndicator, 'cb-pub-ind');

    const root = document.createElement(Root) as any;
    setElementProps(root, { defaultChecked: false });
    const indicator = document.createElement(Indicator) as any;
    root.append(indicator);
    document.body.append(root);
    await flush();

    let observedAria: string | null = null;
    let observedIndicatorChecked: boolean | null = null;
    root.addEventListener('checkedChange', () => {
      observedAria = root.getAttribute('aria-checked');
      observedIndicatorChecked = indicator.getExposes().checked.get();
    });

    pointerClick(root);
    await flush();

    expect(observedAria).toBe('true');
    expect(observedIndicatorChecked).toBe(true);
  });

  it('preserves the earliest pending baseline when coalescing controlled reports in CheckboxGroup, Slider, and NumberField', async () => {
    const Field = define(fieldRoot, 'coal-field');
    const CgRoot = define(checkboxGroupRoot, 'coal-cg-root');
    const CgItem = define(checkboxGroupItem, 'coal-cg-item');
    const SlRoot = define(sliderRoot, 'coal-sl-root');
    const SlTrack = define(sliderTrack, 'coal-sl-track');
    const SlThumb = define(sliderFieldThumb, 'coal-sl-thumb');
    const NfRoot = define(numberFieldRoot, 'coal-nf-root');
    const NfControl = define(numberFieldControl, 'coal-nf-control');

    // 1. CheckboxGroup: proposal 1 accepted in microtask, proposal 2 rejected before delay(0)
    const cgField = document.createElement(Field) as any;
    setElementProps(cgField, { validationMode: 'onChange', externalValidation: true });
    const cg = document.createElement(CgRoot) as any;
    setElementProps(cg, { value: ['a'] });
    const cgA = document.createElement(CgItem) as any;
    setElementProps(cgA, { value: 'a' });
    const cgB = document.createElement(CgItem) as any;
    setElementProps(cgB, { value: 'b' });
    const cgC = document.createElement(CgItem) as any;
    setElementProps(cgC, { value: 'c' });
    cg.append(cgA, cgB, cgC);
    cgField.append(cg);
    document.body.append(cgField);
    await flush();

    const cgReqs: any[] = [];
    cgField.addEventListener('validationRequest', (e: any) => cgReqs.push(e.detail));
    let cgProposal = 0;
    cg.addEventListener('valueChange', (e: any) => {
      cgProposal += 1;
      if (cgProposal === 1) {
        queueMicrotask(() => setElementProps(cg, { value: e.detail.value }));
      }
      // 2nd proposal rejected
    });
    cg.getExposes().requestToggle('b');
    await Promise.resolve();
    await Promise.resolve();
    cg.getExposes().requestToggle('c');
    await new Promise((r) => setTimeout(r, 10));
    expect(cgReqs.map((r) => r.value)).toEqual([['a', 'b']]);

    // 2. Slider: proposal 1 accepted in microtask, proposal 2 rejected before delay(0)
    const slField = document.createElement(Field) as any;
    setElementProps(slField, { validationMode: 'onChange', externalValidation: true });
    const sl = document.createElement(SlRoot) as any;
    setElementProps(sl, { value: 20 });
    const slTrack = document.createElement(SlTrack) as any;
    const slThumb = document.createElement(SlThumb) as any;
    slTrack.append(slThumb);
    sl.append(slTrack);
    slField.append(sl);
    document.body.append(slField);
    await flush();

    const slReqs: any[] = [];
    slField.addEventListener('validationRequest', (e: any) => slReqs.push(e.detail));
    let slProposal = 0;
    sl.addEventListener('valueChange', (e: any) => {
      slProposal += 1;
      if (slProposal === 1) {
        queueMicrotask(() => setElementProps(sl, { value: e.detail.value }));
      }
    });
    sl.getExposes().requestValue(40);
    await Promise.resolve();
    await Promise.resolve();
    sl.getExposes().requestValue(60);
    await new Promise((r) => setTimeout(r, 10));
    expect(slReqs.map((r) => r.value)).toEqual([40]);

    // 3. NumberField: null baseline preserved across coalesced proposals
    const nfField = document.createElement(Field) as any;
    setElementProps(nfField, { validationMode: 'onChange', externalValidation: true });
    const nf = document.createElement(NfRoot) as any;
    setElementProps(nf, { value: null, allowEmpty: true });
    const nfCtrl = document.createElement(NfControl) as any;
    nf.append(nfCtrl);
    nfField.append(nf);
    document.body.append(nfField);
    await flush();

    const nfReqs: any[] = [];
    nfField.addEventListener('validationRequest', (e: any) => nfReqs.push(e.detail));
    let nfProposal = 0;
    nf.addEventListener('valueChange', (e: any) => {
      nfProposal += 1;
      if (nfProposal === 1) {
        queueMicrotask(() => setElementProps(nf, { value: e.detail.value, allowEmpty: true }));
      }
    });
    nf.getExposes().requestValue(10);
    await Promise.resolve();
    await Promise.resolve();
    nf.getExposes().requestValue(20);
    await new Promise((r) => setTimeout(r, 10));
    expect(nfReqs.map((r) => r.value)).toEqual([10]);
  });

  it('retires CheckboxRoot before clearing pressed state on unmount so subscribers cannot emit stale checkedChange via resetValue()', async () => {
    const h = createRuntimeHarness();
    const cb = await h.mount(fieldCheckbox, null, { checked: true });

    let resetResult: boolean | null = null;
    const unsub = cb.exposes.pressed.subscribe((ev: any) => {
      if (ev.type === 'next' && ev.next === false) {
        resetResult = cb.exposes.resetValue();
      }
    });

    cb.emit('pointer.down');
    expect(cb.exposes.pressed.get()).toBe(true);

    await cb.session.unmount();
    unsub();

    expect(resetResult).toBe(false);
    expect(cb.events.filter((e) => e.key === 'checkedChange')).toEqual([]);
    await h.dispose();
  });

  it('base-checkbox-root (0.4 atomic contract) clears transient hover/press on unmount and emits no stale checkedChange after dispose', async () => {
    const h = createRuntimeHarness();
    const cb = await h.mount(checkboxRoot, null, { checked: true });
    cb.emit('pointer.enter');
    cb.emit('pointer.down');
    expect(cb.exposes.hovered.get()).toBe(true);
    expect(cb.exposes.pressed.get()).toBe(true);
    const resetValue = cb.exposes.resetValue;
    expect(typeof resetValue).toBe('function');
    await cb.session.unmount();
    expect(cb.exposes.hovered.get()).toBe(false);
    expect(cb.exposes.pressed.get()).toBe(false);
    await cb.session.dispose();
    expect(resetValue()).toEqual({ status: 'disposed' });
    expect(cb.events.filter((e) => e.key === 'checkedChange')).toEqual([]);
    await h.dispose();
  });

  it('applies inherited Field policy on SliderRoot before cancel callbacks so reentrant requestValue() is rejected', async () => {
    const Field = define(fieldRoot, 'sl-pol-order-field');
    const SlRoot = define(sliderRoot, 'sl-pol-order-root');
    const SlTrack = define(sliderTrack, 'sl-pol-order-track');
    const SlThumb = define(sliderFieldThumb, 'sl-pol-order-thumb');

    const field = document.createElement(Field) as any;
    const sl = document.createElement(SlRoot) as any;
    setElementProps(sl, { defaultValue: 20 });
    const track = document.createElement(SlTrack) as any;
    const thumb = document.createElement(SlThumb) as any;
    track.append(thumb);
    sl.append(track);
    field.append(sl);
    document.body.append(field);
    await flush();

    expect(sl.getExposes().beginInteraction()).toBe(true);
    expect(sl.getExposes().requestValue(60)).toBe(true);
    expect(sl.getExposes().value.get()).toBe(60);

    let reentrantResult: unknown;
    const cancellations: { value: number; readOnly: boolean }[] = [];
    sl.addEventListener('valueChange', (event: CustomEvent) => {
      const api = sl.getExposes();
      cancellations.push({ value: event.detail.value, readOnly: api.readOnly.get() });
      if (cancellations.length === 1) reentrantResult = api.requestValue(80);
    });

    setElementProps(field, { readOnly: true });
    await flush();

    expect(reentrantResult).toMatchObject({ status: 'queued' });
    const { completion } = reentrantResult as { completion: Promise<unknown> };
    await expect(completion).resolves.toEqual({ status: 'committed', value: false });
    expect(cancellations).toEqual([{ value: 20, readOnly: true }]);
    expect(sl.getExposes().dragging.get()).toBe(false);
    expect(sl.getExposes().value.get()).toBe(20);
  });

  it('keeps RadioGroupItem press.cancel from resetting roving focus/currentItemId back to the selected item', async () => {
    const RgRoot = define(radioGroupRoot, 'rg-pc-root');
    const RgItem = define(radioGroupItem, 'rg-pc-item');

    const rg = document.createElement(RgRoot) as any;
    setElementProps(rg, { value: 'a', readOnly: true });
    const itemA = document.createElement(RgItem) as any;
    setElementProps(itemA, { value: 'a' });
    const itemB = document.createElement(RgItem) as any;
    setElementProps(itemB, { value: 'b' });
    rg.append(itemA, itemB);
    document.body.append(rg);
    await flush();

    expect(itemA.getAttribute('tabindex')).toBe('0');
    expect(itemB.getAttribute('tabindex')).toBe('-1');

    // Move roving current item onto unselected item B in readOnly group via pointerdown.
    itemB.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 })
    );
    await flush();
    expect(itemB.getExposes().pressed.get()).toBe(true);
    expect(itemB.getAttribute('tabindex')).toBe('0');
    expect(itemA.getAttribute('tabindex')).toBe('-1');

    // Keyboard/portable press.cancel (e.g. Escape/blur cancelling an active press) must not
    // move roving tabindex away from focused item B.
    const h = createRuntimeHarness();
    const hRoot = await h.mount(radioGroupRoot, null, { value: 'a', readOnly: true });
    await h.mount(radioGroupItem, hRoot.identity, { value: 'a' });
    const hB = await h.mount(radioGroupItem, hRoot.identity, { value: 'b' });
    const observer = defineAuthoringPrototype({
      name: 'test-radio-current-item',
      setup(def) {
        const group = def.context.consume(RADIO_GROUP_CONTEXT);
        const current = def.derive('current', (read) => read.get(group).currentItemId);
        def.expose.state('current', current);
        return () => null;
      },
    });
    const probe = await h.mount(observer, hRoot.identity);
    const readCurrentItemId = () => probe.exposes.current.get();
    const initialId = readCurrentItemId();
    expect(initialId).toBeTruthy();

    // Move roving current item onto unselected item B, then fire portable press.cancel.
    hB.emit('pointer.down');
    const itemBId = readCurrentItemId();
    expect(itemBId).toBeTruthy();
    expect(itemBId).not.toBe(initialId);
    expect(hB.exposes.pressed.get()).toBe(true);

    hB.emit('press.cancel');
    expect(hB.exposes.pressed.get()).toBe(false);
    expect(readCurrentItemId()).toBe(itemBId);

    // Contrast: pointer.cancel still restores currentItemId to the selected item (item A).
    hB.emit('pointer.cancel');
    expect(readCurrentItemId()).toBe(initialId);

    // And via WC DOM: pointercancel restores roving tabindex to selected item A.
    itemB.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 }));
    await flush();
    expect(itemA.getAttribute('tabindex')).toBe('0');
    expect(itemB.getAttribute('tabindex')).toBe('-1');

    await h.dispose();
  });
});
