import { describe, expect, it } from 'vitest';
import { definePrototype, type Prototype } from '@proto.ui/core';
import button from '../../../../prototypes/base/src/button';
import text from '../../../../prototypes/base/src/text';
import input from '../../../../prototypes/base/src/input';
import textarea from '../../../../prototypes/base/src/textarea';
import {
  tableCell,
  tableRow,
  tableRoot,
  tableHeaderCell,
} from '../../../../prototypes/base/src/table';
import dialog, { asDialogRoot } from '../../../../prototypes/base/src/dialog/root.proto';
import { DIALOG_CONTEXT } from '../../../../prototypes/base/src/dialog/shared';
import transition from '../../../../prototypes/base/src/transition/transition.proto';
import styledButton from '../../../../prototypes/shadcn/src/button/button.proto';
import type { Mount } from './authoring-conformance';

const neutral = { resolution: { kind: 'host' }, layout: { kind: 'neutral' } } as const;

/** Real corpus exports, not parallel toy definitions of their behavior. */
export function rootSurfacePilotConformance(target: string, mount: Mount) {
  describe('Root Surface corpus pilot', () => {
    const surface = (node: HTMLElement, proto: Prototype) =>
      target === 'web-components' && proto.rootSurface?.resolution.kind !== 'host'
        ? (Array.from(node.children).find(
            (child) => child.getAttribute('part') === 'surface'
          ) as HTMLElement)
        : node;
    it.each([button, text, styledButton])(
      '%s preserves slotted content without a duplicate template wrapper',
      async (proto) => {
        const view = await mount(proto, {}, {}, 'pilot content');
        try {
          const carrier = surface(view.root(), proto);
          expect(carrier.textContent).toBe('pilot content');
          expect(carrier.firstElementChild?.localName).toBe('span');
          expect(carrier.children).toHaveLength(1);
          expect(carrier.getAttribute('data-pui-root-layout')).toBe(
            proto === text ? 'contents' : proto === styledButton ? 'inline-flex' : 'block'
          );
          expect(carrier.getAttribute('role')).toBe(proto === text ? null : 'button');
          expect(carrier.firstElementChild?.getAttribute('role')).toBeNull();
        } finally {
          await view.dispose();
        }
      }
    );
    it.each([button, styledButton])(
      '%s owns root focus, disabled semantics and event behavior',
      async (proto) => {
        const view = await mount(proto, {}, { disabled: false });
        try {
          const root = surface(view.root(), proto);
          expect(root.getAttribute('role')).toBe('button');
          await view.flush(() => view.exposes().focusSelf());
          expect(document.activeElement).toBe(root);
          await view.flush(() => root.dispatchEvent(new Event('pointerenter')));
          const hovered = view.exposes().hovered as unknown as { get(): boolean };
          expect(hovered.get()).toBe(true);
          await view.update({ disabled: true });
          expect(root.getAttribute('aria-disabled')).toBe('true');
          expect(hovered.get()).toBe(false);
          expect(root.querySelector('[role="button"]')).toBeNull();
        } finally {
          await view.dispose();
        }
      }
    );
    it.each([
      [input, 'input'],
      [textarea, 'textarea'],
    ] as const)(
      '%s has one declared physical editor and no sentinel/child owner',
      async (proto, tag) => {
        const view = await mount(proto, {}, { defaultValue: 'Draft', disabled: false });
        try {
          const shell = view.root(),
            root = surface(shell, proto) as HTMLInputElement;
          expect(root.localName).toBe(tag);
          expect(root.value).toBe('Draft');
          expect(root.childElementCount).toBe(0);
          expect(root.getAttribute('data-pui-root-layout')).toBe('inline-block');
          await view.flush(() => view.exposes().focusSelf());
          expect(document.activeElement).toBe(root);
          await view.update({ disabled: true });
          expect(root.disabled).toBe(true);
          if (target === 'web-components') {
            expect(shell.hasAttribute('role')).toBe(false);
            expect(shell.hasAttribute('tabindex')).toBe(false);
            expect(shell.querySelectorAll('[part="surface"]')).toHaveLength(1);
          }
        } finally {
          await view.dispose();
        }
      }
    );
    it('declared Row/Cell retain structure and content with one capability owner', async () => {
      const view = await mount(
        tableRoot,
        target === 'web-components' ? {} : { rootTag: 'table' },
        {},
        {
          tag: 'tbody',
          children: {
            prototype: tableRow,
            children: [
              {
                prototype: tableHeaderCell,
                props: { headerKey: 'name', headerKind: 'column' },
                children: 'heading',
              },
              { prototype: tableCell, props: { headers: ['name'] }, children: 'cell content' },
            ],
          },
        }
      );
      try {
        const row = view.root().querySelector('tr')!,
          cell = view.root().querySelector('td')!;
        expect(row.getAttribute('data-pui-root-layout')).toBe('table-row');
        // Happy DOM 15 drops valid table-cell CSS; Chromium pilot covers computed layout.
        await view.flush();
        await expect.poll(() => row.getAttribute('role')).toBe('row');
        expect(cell.getAttribute('role')).toBe('cell');
        expect(cell.textContent).toBe('cell content');
        expect(view.root().querySelectorAll('[role="row"]')).toHaveLength(1);
        expect(view.root().querySelectorAll('[role="cell"]')).toHaveLength(1);
        if (target === 'web-components') {
          expect(row.parentElement?.hasAttribute('role')).toBe(false);
          expect(cell.parentElement?.hasAttribute('role')).toBe(false);
        }
      } finally {
        await view.dispose();
      }
    });
    it('standalone Context Provider is embodied while the same provider hook adds zero nodes', async () => {
      const consumer = definePrototype({
        name: 'pilot-context-consumer',
        rootSurface: neutral,
        setup(def) {
          const seen = def.state.bool('providerSeen', false);
          def.context.trySubscribe(DIALOG_CONTEXT, (_run, next) =>
            seen.set(next !== null, 'provider changed')
          );
          def.lifecycle.onCreated((run) =>
            seen.set(run.context.tryRead(DIALOG_CONTEXT) !== null, 'provider initial')
          );
          return (r) => r.el('span', {}, [seen.get() ? 'provider' : 'missing']);
        },
      });
      const hooked = definePrototype({
        name: 'pilot-hook-provider',
        rootSurface: neutral,
        setup() {
          asDialogRoot();
          return (r) => r.slot();
        },
      });
      const standalone = definePrototype({
        name: 'pilot-standalone-provider',
        rootSurface: neutral,
        setup: () => (r) => r.slot(),
      });
      for (const [proto, depth] of [
        [hooked, 1],
        [standalone, 2],
      ] as const) {
        const child = { prototype: consumer };
        const view = await mount(
          proto,
          {},
          {},
          proto === hooked ? child : { prototype: dialog, children: child }
        );
        try {
          await view.flush();
          await expect.poll(() => view.root().textContent).toBe('provider');
          let node = view.root();
          for (let i = 0; i < depth; i++) {
            expect(node.getAttribute('data-pui-root-layout')).toBe('contents');
            node = node.firstElementChild as HTMLElement;
          }
          expect(node.getAttribute('data-pui-root-layout')).toBe('contents');
          expect(node.firstElementChild?.localName).toBe('span');
        } finally {
          await view.dispose();
        }
      }
    });
    it('standalone Transition keeps a neutral embodied carrier while entered', async () => {
      const view = await mount(transition, {}, { open: true, appear: false });
      try {
        expect(view.root().getAttribute('data-pui-root-layout')).toBe('contents');
        expect(view.root().hasAttribute('role')).toBe(false);
        expect(view.root().hasAttribute('tabindex')).toBe(false);
        expect(view.root().querySelector('[part="surface"]')).toBeNull();
      } finally {
        await view.dispose();
      }
    });
  });
}
