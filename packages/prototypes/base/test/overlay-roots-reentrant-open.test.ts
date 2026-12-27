import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as alert from '../src/alert-dialog';
import * as drawer from '../src/drawer';
import * as popover from '../src/popover';
import * as tooltip from '../src/tooltip';
import { TOOLTIP_GROUP_CONTEXT } from '../src/tooltip/shared';
import * as contextMenu from '../src/context-menu';
import * as dialog from '../src/dialog';

const prototypes = [
  alert.alertDialogRoot,
  drawer.drawerRoot,
  popover.popoverRoot,
  tooltip.tooltipGroup,
  tooltip.tooltipRoot,
  tooltip.tooltipTrigger,
  tooltip.tooltipContent,
  contextMenu.contextMenuRoot,
  dialog.dialogRoot,
  dialog.dialogContent,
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

describe('Overlay roots reentrant open state and Dialog presence order', () => {
  it.each([
    ['AlertDialogRoot', alert.alertDialogRoot.name, 'openAlertDialog'],
    ['DrawerRoot', drawer.drawerRoot.name, 'openDrawer'],
    ['PopoverRoot', popover.popoverRoot.name, 'openPopover'],
  ] as const)(
    '%s preserves re-entrant close followed by prop update inside openChange without rolling back to open',
    async (_label, tagName, openMethod) => {
      const root = track(document.createElement(tagName));
      setElementProps(root, { defaultOpen: false });
      const events: Array<{ open: boolean; reason: string | null }> = [];
      let closedOnce = false;
      root.addEventListener('openChange', (ev: Event) => {
        const detail = (ev as CustomEvent).detail;
        events.push({ open: detail.open, reason: detail.reason });
        if (detail.open && !closedOnce) {
          closedOnce = true;
          exposes(root).close('reentrant.close');
          setElementProps(root, { disabled: true, a11yLabel: 'Updated' });
        }
      });

      document.body.append(root);
      await flush();

      exposes(root)[openMethod]('initial.open');
      await flush();

      expect(exposes(root).open.get()).toBe(false);
      expect(events.map((e) => e.open)).toEqual([true, false]);
    }
  );

  it('TooltipGroup prop update during tooltip close does not resurrect activeTooltipId', async () => {
    const observed: {
      ctx: { activeTooltipId: string | null; warm: boolean; openDelay: number } | null;
    } = { ctx: null };
    const probe = definePrototype({
      name: 'x-wave9-tooltip-group-probe',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(def) {
        def.context.subscribe(TOOLTIP_GROUP_CONTEXT, (_run, next) => {
          observed.ctx = {
            activeTooltipId: next.activeTooltipId,
            warm: next.warm,
            openDelay: next.openDelay,
          };
        });
        return (r) => r.r.slot();
      },
    });
    AdaptToWebComponent(probe);

    const group = track(document.createElement(tooltip.tooltipGroup.name));
    const probeEl = track(document.createElement(probe.name));
    const root = track(document.createElement(tooltip.tooltipRoot.name));
    const trigger = track(document.createElement(tooltip.tooltipTrigger.name));
    const content = track(document.createElement(tooltip.tooltipContent.name));
    setElementProps(group, { openDelay: 0, closeDelay: 0, skipDelay: 300 });
    setElementProps(root, { defaultOpen: false });
    setElementProps(content, { enterDuration: 0, leaveDuration: 0 });
    root.append(trigger, content);
    group.append(probeEl, root);

    let updated = false;
    root.addEventListener('openChange', (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (detail.open && !updated) {
        updated = true;
        exposes(root).close('reentrant.close');
        setElementProps(group, { openDelay: 50, skipDelay: 150 });
      }
    });

    document.body.append(group);
    await flush();

    exposes(root).openTooltip('initial.open');
    await flush();

    expect(exposes(root).open.get()).toBe(false);
    expect(observed.ctx?.activeTooltipId).toBeNull();
    expect(observed.ctx?.openDelay).toBe(50);
  });

  it('ContextMenuRoot does not emit stale out-of-order openChange after a re-entrant close during open.set', async () => {
    const root = track(document.createElement(contextMenu.contextMenuRoot.name));
    setElementProps(root, { defaultOpen: false });
    const events: Array<{ open: boolean; reason: string | null }> = [];
    root.addEventListener('openChange', (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      events.push({ open: detail.open, reason: detail.reason });
    });

    document.body.append(root);
    await flush();

    let vetoed = false;
    const unsubscribe = exposes(root).open.subscribe((ev: { type: string; next?: boolean }) => {
      if (ev.type === 'next' && ev.next && !vetoed) {
        vetoed = true;
        exposes(root).close('veto');
      }
    });
    try {
      exposes(root).openContextMenu('trigger');
      await flush();

      expect(vetoed).toBe(true);
      expect(exposes(root).open.get()).toBe(false);
      expect(events).toEqual([{ open: false, reason: 'veto' }]);
    } finally {
      unsubscribe();
    }
  });

  it('DialogContent initially open with defaultOpen and appear=false enters cleanly without spurious leave', async () => {
    const root = track(document.createElement(dialog.dialogRoot.name));
    const content = track(document.createElement(dialog.dialogContent.name));
    setElementProps(root, { defaultOpen: true });
    setElementProps(content, {
      defaultOpen: true,
      appear: false,
      enterDuration: 200,
      leaveDuration: 200,
    });
    const transitionEvents: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave']) {
      content.addEventListener(name, () => transitionEvents.push(name));
    }
    root.append(content);
    document.body.append(root);
    await flush();

    expect(exposes(content).isPresent.get()).toBe(true);
    expect(exposes(content).transitionState.get()).toBe('entered');
    expect(transitionEvents).not.toContain('beforeLeave');
    expect(transitionEvents).not.toContain('afterLeave');
  });
});
