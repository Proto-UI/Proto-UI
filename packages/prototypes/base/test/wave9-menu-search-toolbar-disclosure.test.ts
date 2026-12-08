import { afterEach, describe, expect, it } from 'vitest';
import { createRuntimeSession } from '@proto.ui/runtime';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as dropdown from '../src/dropdown';
import * as combobox from '../src/combobox';
import * as toolbar from '../src/toolbar';
import * as accordion from '../src/accordion';
import * as collapsible from '../src/collapsible';

const prototypes = [
  dropdown.dropdownRoot,
  dropdown.dropdownTrigger,
  dropdown.dropdownContent,
  dropdown.dropdownCheckboxItem,
  dropdown.dropdownRadioGroup,
  dropdown.dropdownRadioItem,
  dropdown.dropdownSub,
  dropdown.dropdownSubTrigger,
  dropdown.dropdownSubContent,
  combobox.comboboxRoot,
  combobox.comboboxInput,
  combobox.comboboxContent,
  combobox.comboboxItem,
  toolbar.toolbarRoot,
  accordion.accordionRoot,
  accordion.accordionItem,
  accordion.accordionContent,
  collapsible.collapsibleRoot,
  collapsible.collapsibleContent,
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

function createTreeSession(
  proto: any,
  token: symbol,
  parents: Map<symbol, symbol | null>,
  protos: Map<symbol, any>,
  rawProps: Record<string, unknown> = {}
) {
  protos.set(token, proto);
  const hostEl = document.createElement('div');
  let externalExposes: Record<string, any> = {};
  const session = createRuntimeSession(proto, {
    prototypeName: proto.name,
    getRawProps: () => rawProps as any,
    schedule: (task) => queueMicrotask(task),
    scheduleDelay: (ms, task) => {
      const id = setTimeout(task, ms);
      return { cancel: () => clearTimeout(id) };
    },
    commit: (_children, signal) => signal?.done(),
    onRuntimeReady: (wiring) => {
      wiring.attach('event', [
        [EVENT_ROOT_TARGET_CAP, () => hostEl],
        [EVENT_GLOBAL_TARGET_CAP, () => window],
      ]);
      wiring.attach('context', [
        [CONTEXT_INSTANCE_TOKEN_CAP, token],
        [CONTEXT_PARENT_CAP, (instance: unknown) => parents.get(instance as symbol) ?? null],
      ]);
      wiring.attach('anatomy', [
        [ANATOMY_INSTANCE_TOKEN_CAP, token],
        [ANATOMY_PARENT_CAP, (instance: unknown) => parents.get(instance as symbol) ?? null],
        [ANATOMY_GET_PROTO_CAP, (instance: unknown) => protos.get(instance as symbol) ?? null],
      ]);
      wiring.attach('expose-state', [
        [EXPOSES_RECORD_SINK_CAP, (next: Record<string, any>) => (externalExposes = next)],
      ]);
    },
  });
  return {
    session,
    getExposes: () => ({
      ...(session.caps.getPort<any>('expose')?.getAll?.() ?? {}),
      ...externalExposes,
    }),
  };
}

afterEach(async () => {
  for (const el of owned) el.remove();
  await expect.poll(() => [...lives.values()].every((x) => x.created === x.disposed)).toBe(true);
  owned.clear();
});

describe('Wave 9H: Menu extensions, Search content, Toolbar, and Disclosure regressions', () => {
  it('MenuRadioItem outside MenuRadioGroup does not throw ANATOMY_CLAIM_INVALID, and MenuRadioGroup respects disabled submenu', async () => {
    const root = track(document.createElement(dropdown.dropdownRoot.name));
    const trigger = track(document.createElement(dropdown.dropdownTrigger.name));
    const content = track(document.createElement(dropdown.dropdownContent.name));
    const orphanRadio = track(document.createElement(dropdown.dropdownRadioItem.name));
    const sub = track(document.createElement(dropdown.dropdownSub.name));
    const subTrigger = track(document.createElement(dropdown.dropdownSubTrigger.name));
    const subContent = track(document.createElement(dropdown.dropdownSubContent.name));
    const radioGroup = track(document.createElement(dropdown.dropdownRadioGroup.name));
    const groupedRadio = track(document.createElement(dropdown.dropdownRadioItem.name));

    setElementProps(root, { defaultOpen: true });
    setElementProps(content, { enterDuration: 0, leaveDuration: 0 });
    setElementProps(orphanRadio, { value: 'standalone', closeOnCommit: false });
    setElementProps(sub, { disabled: true, defaultOpen: true });
    setElementProps(subContent, { enterDuration: 0, leaveDuration: 0 });
    setElementProps(radioGroup, { defaultValue: 'light' });
    setElementProps(groupedRadio, { value: 'dark' });

    const orphanSelects: unknown[] = [];
    const groupChanges: unknown[] = [];
    orphanRadio.addEventListener('select', (ev: Event) =>
      orphanSelects.push((ev as CustomEvent).detail)
    );
    radioGroup.addEventListener('valueChange', (ev: Event) =>
      groupChanges.push((ev as CustomEvent).detail)
    );

    radioGroup.append(groupedRadio);
    subContent.append(radioGroup);
    sub.append(subTrigger, subContent);
    content.append(orphanRadio, sub);
    root.append(trigger, content);
    document.body.append(root);
    await flush();

    // 1. Orphan radio item without enclosing MenuRadioGroup emits select cleanly without throwing.
    expect(() => orphanRadio.click()).not.toThrow();
    await flush();
    expect(orphanSelects).toHaveLength(1);

    // 2. MenuRadioGroup inside a disabled submenu inherits disabled state and rejects requestValue.
    expect(exposes(radioGroup).disabled.get()).toBe(true);
    expect(radioGroup.getAttribute('aria-disabled')).toBe('true');
    expect(exposes(radioGroup).requestValue('dark')).toBe(false);
    expect(groupChanges).toEqual([]);
  });

  it('MenuRadioGroup and ToolbarRoot clear currentRun on dispose-without-mount', async () => {
    const protos = new Map<symbol, any>();
    const rootToken = Symbol('dropdown-root');
    const radioGroupToken = Symbol('dropdown-radio-group');
    const toolbarToken = Symbol('toolbar-root');
    const parents = new Map<symbol, symbol | null>([
      [rootToken, null],
      [radioGroupToken, rootToken],
      [toolbarToken, null],
    ]);

    const dRoot = createTreeSession(dropdown.dropdownRoot, rootToken, parents, protos);
    const rg = createTreeSession(dropdown.dropdownRadioGroup, radioGroupToken, parents, protos, {
      defaultValue: 'light',
    });
    const tb = createTreeSession(toolbar.toolbarRoot, toolbarToken, parents, protos);

    const rgExposes = rg.getExposes();
    const tbExposes = tb.getExposes();

    // Dispose MenuRadioGroup and ToolbarRoot without ever calling mount().
    await rg.session.dispose();
    await tb.session.dispose();
    await dRoot.session.dispose();

    // Calling exposed methods after dispose-without-mount must not throw on a stale currentRun.
    expect(() => rgExposes.requestValue('dark')).not.toThrow();
    expect(rgExposes.requestValue('dark')).toBe(false);
    expect(() => tbExposes.setCurrent('btn-1')).not.toThrow();
  });

  it('SearchContent handles initial open without spurious leave and anchors late-mounted Input', async () => {
    const root = track(document.createElement(combobox.comboboxRoot.name));
    const content = track(document.createElement(combobox.comboboxContent.name));
    const item = track(document.createElement(combobox.comboboxItem.name));
    setElementProps(root, { defaultOpen: true });
    setElementProps(content, {
      defaultOpen: true,
      appear: false,
      enterDuration: 200,
      leaveDuration: 200,
    });
    setElementProps(item, { value: 'apple' });
    item.textContent = 'Apple';

    const transitionEvents: string[] = [];
    for (const name of ['beforeLeave', 'afterLeave']) {
      content.addEventListener(name, () => transitionEvents.push(name));
    }

    content.append(item);
    // Append Content BEFORE Input to exercise late-mounted Input anchor subscription.
    root.append(content);
    document.body.append(root);
    await flush();

    expect(exposes(content).open.get()).toBe(true);
    expect(exposes(content).isPresent.get()).toBe(true);
    expect(exposes(content).transitionState.get()).toBe('entered');
    expect(transitionEvents).toEqual([]);

    // Now mount Input after Content is already mounted — subscribeParts registers anchor cleanly.
    const input = track(document.createElement(combobox.comboboxInput.name));
    expect(() => root.append(input)).not.toThrow();
    await flush();
    expect(exposes(content).isPresent.get()).toBe(true);
  });

  it('AccordionContent and CollapsibleContent invalidate syncRevision when disposed during open state watcher', async () => {
    const protos = new Map<symbol, any>();
    const accRootToken = Symbol('acc-root');
    const accItemToken = Symbol('acc-item');
    const accContentToken = Symbol('acc-content');
    const colRootToken = Symbol('col-root');
    const colContentToken = Symbol('col-content');
    const parents = new Map<symbol, symbol | null>([
      [accRootToken, null],
      [accItemToken, accRootToken],
      [accContentToken, accItemToken],
      [colRootToken, null],
      [colContentToken, colRootToken],
    ]);

    const accRoot = createTreeSession(accordion.accordionRoot, accRootToken, parents, protos, {
      mode: 'multiple',
      openItems: [],
    });
    const accItem = createTreeSession(accordion.accordionItem, accItemToken, parents, protos, {
      value: 'a',
    });
    const accContent = createTreeSession(
      accordion.accordionContent,
      accContentToken,
      parents,
      protos
    );

    const colRoot = createTreeSession(collapsible.collapsibleRoot, colRootToken, parents, protos, {
      open: false,
    });
    const colContent = createTreeSession(
      collapsible.collapsibleContent,
      colContentToken,
      parents,
      protos
    );

    try {
      await Promise.all([
        accRoot.session.mount(),
        accItem.session.mount(),
        accContent.session.mount(),
        colRoot.session.mount(),
        colContent.session.mount(),
      ]);

      let accDisposed = false;
      const unsubAcc = accContent
        .getExposes()
        .open.subscribe((ev: { type: string; next?: boolean }) => {
          if (ev.type === 'next' && ev.next && !accDisposed) {
            accDisposed = true;
            void accContent.session.dispose();
          }
        });

      let colDisposed = false;
      const unsubCol = colContent
        .getExposes()
        .open.subscribe((ev: { type: string; next?: boolean }) => {
          if (ev.type === 'next' && ev.next && !colDisposed) {
            colDisposed = true;
            void colContent.session.dispose();
          }
        });

      try {
        // Trigger open=true on both; open.subscribe synchronously begins disposal mid-sync().
        // Regression: without onUnmounted/onBeforeDispose bumping syncRevision, the resumed
        // sync frame called run.context.read / run.lifecycle.setPresent on the disposed instance.
        expect(() =>
          accRoot.session.controller.applyRawProps({ mode: 'multiple', openItems: ['a'] })
        ).not.toThrow();
        expect(() => colRoot.session.controller.applyRawProps({ open: true })).not.toThrow();
        await flush();

        expect(accDisposed).toBe(true);
        expect(colDisposed).toBe(true);
      } finally {
        unsubAcc();
        unsubCol();
      }
    } finally {
      await Promise.all([
        accContent.session.dispose(),
        accItem.session.dispose(),
        accRoot.session.dispose(),
        colContent.session.dispose(),
        colRoot.session.dispose(),
      ]);
    }
  });
});
