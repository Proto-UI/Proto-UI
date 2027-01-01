import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype as defineControl } from '@proto.ui/core/authoring';
import { createRuntimeSession } from '@proto.ui/runtime';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as form from '../src/form';
import * as field from '../src/field';
import { setupFieldControl } from '../src/field/control-setup';
import * as checkboxGroup from '../src/checkbox-group';
import * as calendar from '../src/calendar';
import { addDays, addMonths, monthDays, parseDate } from '../src/calendar/model';

const probeFieldControl = defineControl({
  name: 'x-wave8-field-control-probe',
  setup(def) {
    const props = def.props.define({ disabled: { type: 'boolean', default: false } });
    const value = def.state.define<string>('value', { initialize: () => '' });
    const focused = def.state.define<boolean>('focused', { initialize: () => false });
    const start = def.derive<string>('start', () => '');
    const never = def.derive<boolean>('never', () => false);
    const field = setupFieldControl(def, {
      value,
      initialValue: start,
      focused,
      composing: never,
      disabled: props.disabled,
      readOnly: never,
      required: never,
      reset: def.action<[], boolean>('reset', (run) => {
        run.set(value, '');
        return true;
      }),
    });
    def.expose.action(
      'edit',
      def.action<[string], void>('edit', (run, next) => {
        run.set(value, next);
        run.set(focused, true);
        field.notify(run, 'input');
      })
    );
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

const prototypes = [
  form.formRoot,
  form.formField,
  form.formSubmit,
  form.formReset,
  field.fieldRoot,
  field.fieldValidity,
  probeFieldControl,
  checkboxGroup.checkboxGroupRoot,
  checkboxGroup.checkboxGroupItem,
  checkboxGroup.checkboxGroupAll,
  calendar.calendarRoot,
  calendar.calendarGrid,
  calendar.calendarRow,
  calendar.calendarHeading,
  calendar.calendarPrevious,
  calendar.calendarNext,
  calendar.calendarWeekday,
  calendar.calendarDay,
];

const owned = new Set<HTMLElement>();
const lives = new Map<string, { created: number; disposed: number }>();

for (const proto of prototypes) {
  AdaptToWebComponent(proto as any, {
    diagnostics: {
      onLifecycleEvent(event) {
        const count = lives.get(proto.name) ?? { created: 0, disposed: 0 };
        if (event.type === 'instance.created') count.created++;
        if (event.type === 'instance.dispose.done') count.disposed++;
        lives.set(proto.name, count);
      },
    },
  });
}

const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};

const exposes = (el: HTMLElement) => (el as any).getExposes();

function track<T extends HTMLElement>(el: T): T {
  owned.add(el);
  return el;
}

afterEach(async () => {
  for (const el of owned) el.remove();
  await expect.poll(() => [...lives.values()].every((x) => x.created === x.disposed)).toBe(true);
  owned.clear();
});

describe('Form, Field, CheckboxGroup, and Calendar sync', () => {
  it('FormField cancels an in-flight FormRoot async submission when an already-dirty field is edited', async () => {
    const root = track(document.createElement(form.formRoot.name));
    const fieldA = track(document.createElement(form.formField.name));
    const controlA = track(document.createElement(probeFieldControl.name));
    const fieldB = track(document.createElement(form.formField.name));
    const controlB = track(document.createElement(probeFieldControl.name));

    setElementProps(fieldA, { name: 'a', validationMode: 'manual' });
    setElementProps(fieldB, { name: 'b', validationMode: 'manual', externalValidation: true });
    fieldA.append(controlA);
    fieldB.append(controlB);
    root.append(fieldA, fieldB);

    const pendingRequests: string[] = [];
    const submits: unknown[] = [];
    const invalids: unknown[] = [];
    fieldB.addEventListener('validationRequest', (ev: Event) => {
      pendingRequests.push((ev as CustomEvent).detail.requestId);
    });
    root.addEventListener('submit', (ev: Event) => submits.push((ev as CustomEvent).detail));
    root.addEventListener('invalid', (ev: Event) => invalids.push((ev as CustomEvent).detail));

    document.body.append(root);
    await flush();

    // Make fieldA already dirty + filled + focused before submit so subsequent edits change
    // FIELD_CONTEXT.status ('valid' -> 'unvalidated') without flipping any boolean state handle.
    exposes(controlA).edit('alice');
    exposes(controlB).edit('ok');
    await flush();
    expect(exposes(fieldA).dirty.get()).toBe(true);
    expect(exposes(fieldA).filled.get()).toBe(true);
    expect(exposes(fieldA).focused.get()).toBe(true);

    // Start async form submission: fieldA becomes status='valid', fieldB becomes pending.
    expect(exposes(root).requestSubmit()).toBe(true);
    await flush();
    expect(exposes(root).pending.get()).toBe(true);
    expect(pendingRequests).toHaveLength(1);

    // Edit fieldA while fieldB's async validation is still in flight.
    // Regression: FormField previously only watched boolean state handles, so FormRoot stayed
    // pending=true and later emitted a spurious `invalid` when fieldA was edited back.
    exposes(controlA).edit('bob');
    await flush();
    expect(exposes(root).pending.get()).toBe(false);

    // Even if fieldA is edited back to 'alice' and fieldB's old async validation resolves valid,
    // the canceled submission must not emit submit or invalid.
    exposes(controlA).edit('alice');
    exposes(fieldB).resolveValidation(pendingRequests[0]!, { invalid: false, errors: [] });
    await flush();
    expect(submits).toEqual([]);
    expect(invalids).toEqual([]);
  });

  it('Form actions and CheckboxGroup items resync on reparent and tolerate detach', async () => {
    const fEnabled = track(document.createElement(form.formRoot.name));
    const fDisabled = track(document.createElement(form.formRoot.name));
    const submit = track(document.createElement(form.formSubmit.name));
    const reset = track(document.createElement(form.formReset.name));
    setElementProps(fEnabled, { disabled: false });
    setElementProps(fDisabled, { disabled: true });
    fEnabled.append(submit, reset);

    const gEnabled = track(document.createElement(checkboxGroup.checkboxGroupRoot.name));
    const gDisabled = track(document.createElement(checkboxGroup.checkboxGroupRoot.name));
    const item = track(document.createElement(checkboxGroup.checkboxGroupItem.name));
    const all = track(document.createElement(checkboxGroup.checkboxGroupAll.name));
    setElementProps(gEnabled, { defaultValue: [], disabled: false });
    setElementProps(gDisabled, { defaultValue: ['a'], disabled: true });
    setElementProps(item, { value: 'a' });
    gEnabled.append(item, all);

    document.body.append(fEnabled, fDisabled, gEnabled, gDisabled);
    await flush();

    expect(exposes(submit).disabled.get()).toBe(false);
    expect(exposes(reset).disabled.get()).toBe(false);
    expect(exposes(item).disabled.get()).toBe(false);
    expect(exposes(item).checked.get()).toBe(false);

    // Reparent into disabled roots.
    fDisabled.append(submit, reset);
    gDisabled.append(item, all);
    await flush();

    expect(exposes(submit).disabled.get()).toBe(true);
    expect(exposes(reset).disabled.get()).toBe(true);
    expect(exposes(item).disabled.get()).toBe(true);
    expect(exposes(item).checked.get()).toBe(true);
    expect(exposes(all).disabled.get()).toBe(true);

    // Synchronously detach before microtask disposal: prop changes, focus, and click must not throw.
    for (const el of [submit, reset, item, all]) {
      el.remove();
      expect(() => setElementProps(el, { disabled: false })).not.toThrow();
      expect(() => setElementProps(el, { disabled: true })).not.toThrow();
      expect(() => el.click()).not.toThrow();
    }
    await flush();
  });

  it('Field control binding and FieldValidity tolerate CONTEXT_DISCONNECTED and resync on mount', async () => {
    const protos = new Map<symbol, any>();
    const rootAToken = Symbol('field-root-a');
    const rootBToken = Symbol('field-root-b');
    const validityToken = Symbol('field-validity');
    const controlToken = Symbol('field-control');
    protos.set(rootAToken, field.fieldRoot);
    protos.set(rootBToken, field.fieldRoot);
    protos.set(validityToken, field.fieldValidity);
    protos.set(controlToken, probeFieldControl);

    const parents = new Map<symbol, symbol | null>([
      [rootAToken, null],
      [rootBToken, null],
      [validityToken, rootAToken],
      [controlToken, rootAToken],
    ]);

    const makeNode = (token: symbol, proto: any, props: Record<string, unknown>) => {
      let raw = { ...props };
      const session = createRuntimeSession(proto, {
        prototypeName: proto.name,
        getRawProps: () => raw as any,
        schedule: (task) => queueMicrotask(task),
        commit: (_children, signal) => signal?.done(),
        onRuntimeReady: (wiring) => {
          wiring.attach('context', [
            [CONTEXT_INSTANCE_TOKEN_CAP, token],
            [CONTEXT_PARENT_CAP, (instance: unknown) => parents.get(instance as symbol) ?? null],
          ]);
          wiring.attach('anatomy', [
            [ANATOMY_INSTANCE_TOKEN_CAP, token],
            [ANATOMY_PARENT_CAP, (instance: unknown) => parents.get(instance as symbol) ?? null],
            [ANATOMY_GET_PROTO_CAP, (instance: unknown) => protos.get(instance as symbol) ?? null],
          ]);
        },
      });
      return {
        session,
        exposes: () => session.caps.getPort<any>('expose')?.getAll?.() ?? {},
        setProps(next: Record<string, unknown>) {
          raw = { ...raw, ...next };
          session.controller.applyRawProps(raw as any);
        },
      };
    };

    const rootA = makeNode(rootAToken, field.fieldRoot, { invalid: false });
    const rootB = makeNode(rootBToken, field.fieldRoot, { invalid: true, errors: ['Bad'] });
    const validity = makeNode(validityToken, field.fieldValidity, {});
    const control = makeNode(controlToken, probeFieldControl, {});

    try {
      await Promise.all([rootA.session.mount(), rootB.session.mount()]);
      // Reparent validity to invalid rootB before mount -> onMounted must sync invalid=true.
      parents.set(validityToken, rootBToken);
      await Promise.all([validity.session.mount(), control.session.mount()]);
      expect(validity.exposes().invalid.get()).toBe(true);
      expect(validity.exposes().getValidity().errors).toEqual(['Bad']);

      // Disconnect both from their Field roots -> updates and prop changes must not throw.
      parents.set(validityToken, null);
      parents.set(controlToken, null);
      expect(() => validity.session.controller.update()).not.toThrow();
      expect(() => control.session.controller.update()).not.toThrow();
      expect(() => control.setProps({ disabled: true })).not.toThrow();
      expect(validity.exposes().invalid.get()).toBe(false);
      expect(control.exposes().fieldDisabled.get()).toBe(true);
    } finally {
      await Promise.all([
        validity.session.dispose(),
        control.session.dispose(),
        rootA.session.dispose(),
        rootB.session.dispose(),
      ]);
    }
  });

  it('Calendar model clamps out-of-range years and Calendar parts tolerate detach and reparent', async () => {
    expect(addDays('9999-12-31', 1)).toBe('9999-12-31');
    expect(addDays('0000-01-01', -1)).toBe('0000-01-01');
    expect(addMonths('9999-12-15', 1)).toBe('9999-12-15');
    expect(addMonths('0000-01-15', -1)).toBe('0000-01-15');

    const jan0000 = monthDays('0000-01', 0, false);
    expect(jan0000.some((d) => d === '')).toBe(true);
    expect(jan0000.filter((d) => d === '0000-01-01')).toHaveLength(1);
    expect(jan0000.every((d) => d === '' || parseDate(d) !== null)).toBe(true);

    const dec9999 = monthDays('9999-12', 0, true);
    expect(dec9999.some((d) => d === '')).toBe(true);
    expect(dec9999.filter((d) => d === '9999-12-31')).toHaveLength(1);
    expect(dec9999.every((d) => d === '' || parseDate(d) !== null)).toBe(true);

    // DOM reparent + detach safety across all Calendar parts.
    const calEnabled = track(document.createElement(calendar.calendarRoot.name));
    const calDisabled = track(document.createElement(calendar.calendarRoot.name));
    const grid = track(document.createElement(calendar.calendarGrid.name));
    const row = track(document.createElement(calendar.calendarRow.name));
    const heading = track(document.createElement(calendar.calendarHeading.name));
    const prev = track(document.createElement(calendar.calendarPrevious.name));
    const next = track(document.createElement(calendar.calendarNext.name));
    const weekday = track(document.createElement(calendar.calendarWeekday.name));
    const day = track(document.createElement(calendar.calendarDay.name));

    setElementProps(calEnabled, { defaultMonth: '2026-04', disabled: false });
    setElementProps(calDisabled, { defaultMonth: '2026-05', disabled: true });
    setElementProps(row, { index: 0 });
    setElementProps(weekday, { offset: 0 });
    setElementProps(day, { date: '2026-04-15' });
    row.append(day);
    grid.append(row);
    calEnabled.append(heading, prev, next, weekday, grid);
    document.body.append(calEnabled, calDisabled);
    await flush();

    expect(exposes(prev).disabled.get()).toBe(false);
    expect(exposes(day).disabled.get()).toBe(false);

    // Reparent into disabled calendar -> disabled and month resync cleanly.
    calDisabled.append(heading, prev, next, weekday, grid);
    await flush();
    expect(exposes(prev).disabled.get()).toBe(true);
    expect(exposes(next).disabled.get()).toBe(true);
    expect(exposes(day).disabled.get()).toBe(true);
    expect(exposes(heading).month.get()).toBe('2026-05');

    // Synchronously detach before microtask disposal -> prop changes, clicks, and keys must not throw.
    for (const el of [grid, row, heading, prev, next, weekday, day]) {
      el.remove();
      expect(() => setElementProps(el, { disabled: false })).not.toThrow();
      expect(() => el.click()).not.toThrow();
      expect(() =>
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      ).not.toThrow();
    }
    await flush();
  });
});
