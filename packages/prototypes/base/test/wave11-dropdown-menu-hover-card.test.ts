import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { createRuntimeSession } from '@proto.ui/runtime';
import * as dropdown from '../src/dropdown';
import * as menubar from '../src/menubar';
import * as navigationMenu from '../src/navigation-menu';
import * as hoverCard from '../src/hover-card';
import { HOVER_CARD_CONTEXT } from '../src/hover-card/shared';

const wcPrototypes = [
  dropdown.dropdownRoot,
  menubar.menubarRoot,
  menubar.menubarTrigger,
  navigationMenu.navigationMenuRoot,
  navigationMenu.navigationMenuTrigger,
  hoverCard.hoverCardRoot,
  hoverCard.hoverCardTrigger,
];

const owned = new Set<HTMLElement>();
const lives = new Map<string, { created: number; disposed: number }>();

for (const proto of wcPrototypes) {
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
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

describe('Wave 11D-3: Dropdown/Menu re-entrant request guards & HoverCard delay lifecycle', () => {
  it('DropdownRoot does not emit stale out-of-order openChange after a re-entrant close during open.set', async () => {
    const root = track(document.createElement(dropdown.dropdownRoot.name));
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
      exposes(root).openDropdown('trigger');
      await flush();

      expect(vetoed).toBe(true);
      expect(exposes(root).open.get()).toBe(false);
      expect(events).toEqual([{ open: false, reason: 'veto' }]);
    } finally {
      unsubscribe();
    }
  });

  it.each([
    ['MenubarRoot', menubar.menubarRoot.name, menubar.menubarTrigger.name],
    [
      'NavigationMenuRoot',
      navigationMenu.navigationMenuRoot.name,
      navigationMenu.navigationMenuTrigger.name,
    ],
  ] as const)(
    '%s does not emit stale out-of-order valueChange after a re-entrant close during value.set',
    async (_label, rootTag, triggerTag) => {
      const root = track(document.createElement(rootTag));
      const trigger = track(document.createElement(triggerTag));
      setElementProps(trigger, { value: 'file' });
      root.append(trigger);

      const events: Array<{ value: string; reason: string }> = [];
      root.addEventListener('valueChange', (ev: Event) => {
        const detail = (ev as CustomEvent).detail;
        events.push({ value: detail.value, reason: detail.reason });
      });

      document.body.append(root);
      await flush();

      let vetoed = false;
      const unsubscribe = exposes(root).value.subscribe((ev: { type: string; next?: string }) => {
        if (ev.type === 'next' && ev.next === 'file' && !vetoed) {
          vetoed = true;
          exposes(root).close();
        }
      });
      try {
        exposes(root).requestValue('file', 'trigger');
        await flush();

        expect(vetoed).toBe(true);
        expect(exposes(root).value.get()).toBe('');
        expect(events).toEqual([{ value: '', reason: 'dismiss' }]);
      } finally {
        unsubscribe();
      }
    }
  );

  it('HoverCardRoot cancels pending interaction delay when an explicit controlled request arrives', async () => {
    // Open direction: trigger focus starts openDelay, explicit openHoverCard cancels it.
    {
      const root = track(document.createElement(hoverCard.hoverCardRoot.name));
      const trigger = track(document.createElement(hoverCard.hoverCardTrigger.name));
      setElementProps(root, { open: false, openDelay: 35, closeDelay: 35 });
      root.append(trigger);

      const events: Array<{ open: boolean; reason: string | null }> = [];
      root.addEventListener('openChange', (ev: Event) => {
        const detail = (ev as CustomEvent).detail;
        events.push({ open: detail.open, reason: detail.reason });
      });

      document.body.append(root);
      await flush();

      trigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await sleep(10);
      exposes(root).openHoverCard('explicit.open');
      await sleep(60);

      expect(events).toEqual([{ open: true, reason: 'explicit.open' }]);
    }

    // Close direction: focus then blur starts closeDelay, explicit close cancels it.
    {
      const root = track(document.createElement(hoverCard.hoverCardRoot.name));
      const trigger = track(document.createElement(hoverCard.hoverCardTrigger.name));
      setElementProps(root, { open: true, openDelay: 35, closeDelay: 35 });
      root.append(trigger);

      const events: Array<{ open: boolean; reason: string | null }> = [];
      root.addEventListener('openChange', (ev: Event) => {
        const detail = (ev as CustomEvent).detail;
        events.push({ open: detail.open, reason: detail.reason });
      });

      document.body.append(root);
      await flush();

      trigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      trigger.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      await sleep(10);
      exposes(root).close('explicit.close');
      await sleep(60);

      expect(events).toEqual([{ open: false, reason: 'explicit.close' }]);
    }
  });

  it('HoverCardRoot clears pendingDelay on retained unmount so closeDelay works after remount', async () => {
    const token = { id: 'hover-card-retained' };
    const emitted: Array<{ open: boolean; reason: string | null }> = [];
    let rootExposes: any = null;
    const session = createRuntimeSession(hoverCard.hoverCardRoot, {
      prototypeName: hoverCard.hoverCardRoot.name,
      getRawProps: () => ({ defaultOpen: true, openDelay: 30, closeDelay: 30 }),
      commit: (_children, signal) => signal?.done(),
      schedule: (fn) => fn(),
      scheduleDelay: (ms, fn) => {
        const id = setTimeout(fn, ms);
        return { cancel: () => clearTimeout(id) };
      },
      onRuntimeReady(w) {
        w.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, token],
          [ANATOMY_PARENT_CAP, () => null],
          [ANATOMY_GET_PROTO_CAP, () => hoverCard.hoverCardRoot],
        ]);
        w.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, token],
          [CONTEXT_PARENT_CAP, () => null],
        ]);
        w.attach('expose-state', [[EXPOSES_RECORD_SINK_CAP, (next: any) => (rootExposes = next)]]);
        w.attach('expose-event', [
          [
            EXPOSE_EVENT_SINK_CAP,
            (key: string, payload: any) => {
              if (key === 'openChange')
                emitted.push({ open: payload.open, reason: payload.reason });
            },
          ],
        ]);
      },
    });

    const triggerInteraction = (reason: 'trigger.blur' | 'trigger.pointerleave') => {
      session.invokeInCallbackScope(() => {
        const current = session.kernel.run.context.read(HOVER_CARD_CONTEXT);
        session.kernel.run.context.update(HOVER_CARD_CONTEXT, {
          ...current,
          triggerHovered: false,
          triggerFocused: false,
          contentHovered: false,
          interactionVersion: current.interactionVersion + 1,
          interactionReason: reason,
        });
      });
    };

    try {
      await session.mount();
      expect(rootExposes.open.get()).toBe(true);

      // Arm closeDelay, then perform a retained unmount (like <KeepAlive> deactivation) before it fires.
      triggerInteraction('trigger.blur');
      await session.unmount();
      await sleep(50);

      // Remount and trigger another close interaction -> must not stay wedged on dead pendingDelay.
      await session.mount();
      triggerInteraction('trigger.pointerleave');
      await sleep(60);

      expect(rootExposes.open.get()).toBe(false);
      expect(emitted).toEqual([{ open: false, reason: 'trigger.pointerleave' }]);
    } finally {
      await session.dispose();
    }
  });
});
