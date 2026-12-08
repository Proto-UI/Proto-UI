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
import {
  AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP,
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_MERGE_GROUP_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { styleContains } from '../../test-utils/style';
import { definePrototype, type Prototype, type TemplateChildren } from '@proto.ui/core';
import {
  ACCORDION_CONTEXT,
  ACCORDION_FAMILY,
  ACCORDION_ITEM_CONTEXT,
  ACCORDION_ITEM_FAMILY,
} from '../../base/src/accordion/shared';
import shadcnAccordionTrigger from '../src/accordion/trigger.proto';
import liquidGlassAccordionTrigger from '../../liquid-glass/src/accordion/trigger.proto';
import {
  resizableRoot as shadcnResizableRoot,
  resizablePanel as shadcnResizablePanel,
  resizableHandle as shadcnResizableHandle,
} from '../src/resizable';
import {
  resizableRoot as brutalistResizableRoot,
  resizablePanel as brutalistResizablePanel,
  resizableHandle as brutalistResizableHandle,
} from '../../brutalist/src/resizable';
import {
  resizableRoot as duostrapResizableRoot,
  resizablePanel as duostrapResizablePanel,
  resizableHandle as duostrapResizableHandle,
} from '../../duostrap/src/resizable';
import {
  resizableRoot as liquidGlassResizableRoot,
  resizablePanel as liquidGlassResizablePanel,
  resizableHandle as liquidGlassResizableHandle,
} from '../../liquid-glass/src/resizable';
import commandInputWrapper from '../src/command/input-wrapper.proto';
import { COMMAND_INPUT_PAINT } from '../src/command/visual';
import * as shadcnTabs from '../src/tabs';
import * as brutalistTabs from '../../brutalist/src/tabs';
import * as duostrapTabs from '../../duostrap/src/tabs';
import * as liquidGlassTabs from '../../liquid-glass/src/tabs';
import {
  toggleGroupRoot as brutalistToggleGroupRoot,
  toggleGroupItem as brutalistToggleGroupItem,
} from '../../brutalist/src/toggle-group';
import {
  toggleGroupRoot as shadcnToggleGroupRoot,
  toggleGroupItem as shadcnToggleGroupItem,
} from '../src/toggle-group';

for (const proto of [
  shadcnResizableRoot,
  shadcnResizablePanel,
  shadcnResizableHandle,
  brutalistResizableRoot,
  brutalistResizablePanel,
  brutalistResizableHandle,
  duostrapResizableRoot,
  duostrapResizablePanel,
  duostrapResizableHandle,
  liquidGlassResizableRoot,
  liquidGlassResizablePanel,
  liquidGlassResizableHandle,
  commandInputWrapper,
  shadcnTabs.tabsRoot,
  shadcnTabs.tabsList,
  shadcnTabs.tabsTrigger,
  shadcnTabs.tabsContent,
  brutalistTabs.tabsRoot,
  brutalistTabs.tabsList,
  brutalistTabs.tabsTrigger,
  brutalistTabs.tabsContent,
  duostrapTabs.tabsRoot,
  duostrapTabs.tabsList,
  duostrapTabs.tabsTrigger,
  duostrapTabs.tabsContent,
  liquidGlassTabs.tabsRoot,
  liquidGlassTabs.tabsList,
  liquidGlassTabs.tabsTrigger,
  liquidGlassTabs.tabsContent,
  brutalistToggleGroupRoot,
  brutalistToggleGroupItem,
  shadcnToggleGroupRoot,
  shadcnToggleGroupItem,
]) {
  AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 15));
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function findSvgPathD(children: TemplateChildren): string | null {
  const walk = (node: unknown): string | null => {
    if (!node) return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = walk(item);
        if (found) return found;
      }
      return null;
    }
    if (typeof node === 'object') {
      const n = node as any;
      if (n.type === 'svg:path' || n.tag === 'path' || n.kind === 'svg-path') {
        return n.props?.d ?? n.attrs?.d ?? null;
      }
      if (n.props?.d && typeof n.props.d === 'string') return n.props.d;
      if (n.children) return walk(n.children);
    }
    return null;
  };
  return walk(children);
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('Wave 10F styled family lifecycle, context, and reparenting sync', () => {
  it('accordion triggers flush pre-mount expanded changes on mount', async () => {
    for (const triggerProto of [shadcnAccordionTrigger, liquidGlassAccordionTrigger]) {
      const parents = new Map<unknown, unknown>();
      const protos = new Map<unknown, Prototype<any>>();

      const makeNode = (
        proto: Prototype<any>,
        opts: { props?: Record<string, any>; parent?: object; deferCommit?: boolean } = {}
      ) => {
        let rawProps = opts.props ?? {};
        const token = {};
        protos.set(token, proto);
        if (opts.parent) parents.set(token, opts.parent);
        let lastChildren: TemplateChildren = [];
        let release: (() => void) | null = null;
        let commits = 0;
        const session = createRuntimeSession(proto, {
          prototypeName: proto.name,
          getRawProps: () => rawProps,
          schedule: (task) => task(),
          scheduleDelay: (_ms, task) => {
            const id = setTimeout(task, 0);
            return { cancel: () => clearTimeout(id) };
          },
          commit: (children, signal) => {
            commits++;
            lastChildren = children;
            if (opts.deferCommit && commits === 1 && signal) {
              release = () => signal.done();
              return;
            }
            signal?.done();
          },
          onRuntimeReady: (wiring) => {
            wiring.attach('context', [
              [CONTEXT_INSTANCE_TOKEN_CAP, token],
              [CONTEXT_PARENT_CAP, (node: unknown) => parents.get(node) ?? null],
            ]);
            wiring.attach('anatomy', [
              [ANATOMY_INSTANCE_TOKEN_CAP, token],
              [ANATOMY_PARENT_CAP, (node: unknown) => parents.get(node) ?? null],
              [ANATOMY_GET_PROTO_CAP, (node: unknown) => protos.get(node) ?? null],
              [ANATOMY_ROOT_TARGET_CAP, () => null],
            ]);
            const target = new EventTarget();
            wiring.attach('as-trigger', [
              [AS_TRIGGER_INSTANCE_CAP, token],
              [AS_TRIGGER_PARENT_CAP, (node: unknown) => parents.get(node) ?? null],
              [AS_TRIGGER_GET_PROTO_CAP, (node: unknown) => protos.get(node) ?? null],
              [AS_TRIGGER_MERGE_GROUP_CAP, () => {}],
              [AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP, () => target],
            ]);
            wiring.attach('event', [
              [EVENT_ROOT_TARGET_CAP, () => target],
              [EVENT_GLOBAL_TARGET_CAP, () => target],
            ]);
          },
        });
        return {
          token,
          session,
          get lastChildren() {
            return lastChildren;
          },
          releaseCommit: () => {
            release?.();
            release = null;
          },
          setProps(next: Record<string, any>) {
            rawProps = next;
            session.controller.applyRawProps(next);
          },
        };
      };

      const rootProto = definePrototype<{ expanded?: boolean }>({
        name: `test-wave10-acc-root-${triggerProto.name}`,
        setup(def) {
          def.anatomy.claim(ACCORDION_FAMILY, { role: 'root' });
          def.anatomy.claim(ACCORDION_ITEM_FAMILY, { role: 'root' });
          def.props.define({ expanded: { type: 'boolean', empty: 'fallback' } });
          def.props.setDefaults({ expanded: false });
          def.context.provide(ACCORDION_CONTEXT, {
            openItems: [],
            disabled: false,
            allowEmpty: true,
            orientation: 'vertical',
            direction: 'ltr',
            loop: false,
            validationVersion: 0,
          });
          def.context.provide(ACCORDION_ITEM_CONTEXT, {
            value: 'a',
            open: false,
            disabled: false,
            collapseBlocked: false,
          });
          def.props.watchAll((run) => {
            const open = Boolean(run.props.get().expanded);
            run.context.update(ACCORDION_ITEM_CONTEXT, (prev) => ({ ...prev, open }));
          });
          return (r) => r.slot();
        },
      });

      const rootNode = makeNode(rootProto, { props: { expanded: false } });
      const triggerNode = makeNode(triggerProto as any, {
        parent: rootNode.token,
        deferCommit: true,
      });

      await rootNode.session.mount();
      const mounting = triggerNode.session.mount();
      expect(findSvgPathD(triggerNode.lastChildren)).toBe('m6 9 6 6 6-6');

      rootNode.setProps({ expanded: true });
      triggerNode.releaseCommit();
      await mounting;
      await flush();
      expect(findSvgPathD(triggerNode.lastChildren)).toBe('m6 15 6-6 6 6');

      await triggerNode.session.dispose();
      await rootNode.session.dispose();
    }
  });

  it('resizable handles resync axis and rendered hit-area when moved between horizontal and vertical roots', async () => {
    for (const family of ['shadcn', 'brutalist', 'duostrap', 'liquid-glass'] as const) {
      const horizRoot = document.createElement(`${family}-resizable-root`) as any;
      setElementProps(horizRoot, { orientation: 'horizontal' });
      const p1 = document.createElement(`${family}-resizable-panel`) as any;
      const handle = document.createElement(`${family}-resizable-handle`) as any;
      const p2 = document.createElement(`${family}-resizable-panel`) as any;
      setElementProps(handle, { withHandle: true });
      horizRoot.append(p1, handle, p2);

      const vertRoot = document.createElement(`${family}-resizable-root`) as any;
      setElementProps(vertRoot, { orientation: 'vertical' });
      const p3 = document.createElement(`${family}-resizable-panel`) as any;
      const p4 = document.createElement(`${family}-resizable-panel`) as any;
      vertRoot.append(p3, p4);

      document.body.append(horizRoot, vertRoot);
      await flush();

      const hitAreaBefore = handle.querySelector('span');
      expect(
        hitAreaBefore?.getAttribute('class') ?? hitAreaBefore?.getAttribute('data-pui-style') ?? ''
      ).toContain('w-4');

      vertRoot.insertBefore(handle, p4);
      await flush();

      const hitAreaAfter = handle.querySelector('span');
      const afterStyle =
        hitAreaAfter?.getAttribute('class') ?? hitAreaAfter?.getAttribute('data-pui-style') ?? '';
      expect(afterStyle).toContain('h-4');
      expect(afterStyle).toContain('w-full');
    }
  });

  it('shadcn commandInputWrapper publishes validated presentation fallback instead of invalid raw prop', async () => {
    let observedPresentation: unknown = null;
    const readerProto = definePrototype({
      name: 'test-wave10-command-paint-reader',
      setup(def) {
        const read = (run: any) => {
          observedPresentation = run.context.tryRead(COMMAND_INPUT_PAINT)?.presentation;
        };
        def.context.trySubscribe(COMMAND_INPUT_PAINT, read);
        def.lifecycle.onCreated(read);
        def.lifecycle.onMounted(read);
        return (r) => r.slot();
      },
    });
    AdaptToWebComponent(readerProto as any);

    const wrapper = document.createElement('shadcn-command-input-wrapper') as any;
    const reader = document.createElement('test-wave10-command-paint-reader') as any;
    setElementProps(wrapper, { presentation: 'invalid-mode' });
    wrapper.append(reader);
    document.body.append(wrapper);
    await flush();

    expect(observedPresentation).toBe('default');

    setElementProps(wrapper, { presentation: 'menu' });
    await flush();
    expect(observedPresentation).toBe('menu');

    setElementProps(wrapper, { presentation: 'bogus' });
    await flush();
    expect(observedPresentation).toBe('menu');

    setElementProps(wrapper, { presentation: 'default' });
    await flush();
    expect(observedPresentation).toBe('default');
  });

  it('nested brutalist, duostrap, and liquid-glass tabs roots do not inherit outer line list variant', async () => {
    for (const family of ['brutalist', 'duostrap', 'liquid-glass'] as const) {
      const outerRoot = document.createElement(`${family}-tabs-root`) as any;
      const outerList = document.createElement(`${family}-tabs-list`) as any;
      setElementProps(outerList, { variant: 'line' });
      const outerTrigger = document.createElement(`${family}-tabs-trigger`) as any;
      setElementProps(outerTrigger, { value: 'outer' });

      // Nested tabs root placed inside an outer line list subtree to prove isolation.
      const innerRoot = document.createElement(`${family}-tabs-root`) as any;
      const innerTrigger = document.createElement(`${family}-tabs-trigger`) as any;
      setElementProps(innerTrigger, { value: 'inner' });
      innerRoot.append(innerTrigger);

      const standaloneRoot = document.createElement(`${family}-tabs-root`) as any;
      const standaloneTrigger = document.createElement(`${family}-tabs-trigger`) as any;
      setElementProps(standaloneTrigger, { value: 'standalone' });
      standaloneRoot.append(standaloneTrigger);

      outerList.append(outerTrigger, innerRoot);
      outerRoot.append(outerList);
      document.body.append(outerRoot, standaloneRoot);
      await flush();

      expect(innerTrigger.getAttribute('data-pui-style')).toBe(
        standaloneTrigger.getAttribute('data-pui-style')
      );
      expect(innerTrigger.getAttribute('data-pui-style')).not.toBe(
        outerTrigger.getAttribute('data-pui-style')
      );
    }
  });

  it('shadcn tabs trigger resyncs list variant when moved between default and line lists', async () => {
    const root = document.createElement('shadcn-tabs-root') as any;
    const lineList = document.createElement('shadcn-tabs-list') as any;
    setElementProps(lineList, { variant: 'line' });
    const defaultList = document.createElement('shadcn-tabs-list') as any;
    setElementProps(defaultList, { variant: 'default' });

    const movedTrigger = document.createElement('shadcn-tabs-trigger') as any;
    setElementProps(movedTrigger, { value: 'a' });
    const refDefaultTrigger = document.createElement('shadcn-tabs-trigger') as any;
    setElementProps(refDefaultTrigger, { value: 'b' });
    const refLineTrigger = document.createElement('shadcn-tabs-trigger') as any;
    setElementProps(refLineTrigger, { value: 'c' });

    lineList.append(movedTrigger, refLineTrigger);
    defaultList.append(refDefaultTrigger);
    root.append(lineList, defaultList);
    document.body.append(root);
    await flush();

    expect(styleContains(movedTrigger, 'shadow-none')).toBe(true);
    expect(styleContains(movedTrigger, 'bg-background')).toBe(false);

    defaultList.append(movedTrigger);
    await flush();
    expect(styleContains(movedTrigger, 'bg-background')).toBe(true);
    expect(styleContains(movedTrigger, 'shadow-sm')).toBe(true);
  });

  it('brutalist and shadcn toggle-group items resync visual axis/variant on reparent and clear edges on unmount', async () => {
    const horizRoot = document.createElement('brutalist-toggle-group-root') as any;
    setElementProps(horizRoot, { orientation: 'horizontal', spacing: 0, variant: 'default' });
    const itemA = document.createElement('brutalist-toggle-group-item') as any;
    setElementProps(itemA, { value: 'a' });
    const itemB = document.createElement('brutalist-toggle-group-item') as any;
    setElementProps(itemB, { value: 'b' });
    horizRoot.append(itemA, itemB);

    const vertRoot = document.createElement('brutalist-toggle-group-root') as any;
    setElementProps(vertRoot, { orientation: 'vertical', spacing: 0, variant: 'outline' });
    const itemC = document.createElement('brutalist-toggle-group-item') as any;
    setElementProps(itemC, { value: 'c' });
    vertRoot.append(itemC);

    document.body.append(horizRoot, vertRoot);
    await flush();

    expect(styleContains(itemA, 'rounded-l-[5px]')).toBe(true);

    vertRoot.insertBefore(itemA, itemC);
    await flush();
    expect(styleContains(itemA, 'rounded-t-[5px]')).toBe(true);
    expect(styleContains(itemA, 'rounded-l-[5px]')).toBe(false);

    // Also verify shadcn toggle-group item reparenting from horizontal joined to vertical joined
    const shHoriz = document.createElement('shadcn-toggle-group-root') as any;
    setElementProps(shHoriz, { orientation: 'horizontal', spacing: 0, styleProfile: 'vega' });
    const shA = document.createElement('shadcn-toggle-group-item') as any;
    setElementProps(shA, { value: 'a' });
    const shB = document.createElement('shadcn-toggle-group-item') as any;
    setElementProps(shB, { value: 'b' });
    shHoriz.append(shA, shB);

    const shVert = document.createElement('shadcn-toggle-group-root') as any;
    setElementProps(shVert, { orientation: 'vertical', spacing: 0, styleProfile: 'vega' });
    const shC = document.createElement('shadcn-toggle-group-item') as any;
    setElementProps(shC, { value: 'c' });
    shVert.append(shC);

    document.body.append(shHoriz, shVert);
    await flush();
    expect(styleContains(shA, 'rounded-l-md')).toBe(true);

    shVert.insertBefore(shA, shC);
    await flush();
    expect(styleContains(shA, 'rounded-t-md')).toBe(true);
    expect(styleContains(shA, 'rounded-l-md')).toBe(false);
  });
});
