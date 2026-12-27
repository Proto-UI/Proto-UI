import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as shadcn from '../../shadcn/src/alert-dialog';
import * as brutalist from '../../brutalist/src/alert-dialog';
import * as bootstrap from '../../duostrap/src/alert-dialog';
import * as glass from '../../liquid-glass/src/alert-dialog';

const families = { shadcn, brutalist, 'duostrap': bootstrap, 'liquid-glass': glass };
const owned = new Set<HTMLElement>();
const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};
afterEach(async () => {
  for (const node of owned) node.remove();
  owned.clear();
  document.body.replaceChildren();
  await flush();
});
const tokensOf = (el: HTMLElement) => (el.getAttribute('data-pui-style') ?? '').split(/\s+/);
const hasIntent = (el: HTMLElement, token: string) =>
  tokensOf(el).some((value) => {
    if (value === token) return true;
    if (!value.endsWith(`:${token}`)) return false;
    // A lowered candidate is paint only while every positive data guard holds.
    // In particular, an inert pressed candidate must not hide a stale raw token
    // or count as paint after the command has released its press.
    return value
      .slice(0, -token.length - 1)
      .split(':')
      .every((variant) => {
        const guard = /^data-\[([a-zA-Z0-9-]+)\]$/.exec(variant);
        return guard !== null && el.hasAttribute(`data-${guard[1]}`);
      });
  });

it('distinguishes inactive selector candidates from live command paint without ignoring stale raw paint', () => {
  const element = document.createElement('div');
  element.setAttribute('data-pui-style', 'data-[pressed]:shadow-none');
  expect(hasIntent(element, 'shadow-none')).toBe(false);
  element.setAttribute('data-pressed', '');
  expect(hasIntent(element, 'shadow-none')).toBe(true);
  element.removeAttribute('data-pressed');
  expect(hasIntent(element, 'shadow-none')).toBe(false);
  element.setAttribute('data-pui-style', 'data-[pressed]:data-[hovered]:shadow-none');
  element.setAttribute('data-pressed', '');
  expect(hasIntent(element, 'shadow-none')).toBe(false);
  element.setAttribute('data-hovered', '');
  expect(hasIntent(element, 'shadow-none')).toBe(true);
  element.removeAttribute('data-pressed');
  element.setAttribute('data-pui-style', 'shadow-none data-[pressed]:shadow-none');
  expect(hasIntent(element, 'shadow-none')).toBe(true);
});
const point = async (element: HTMLElement, type: string) => {
  element.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      isPrimary: true,
      pointerId: 1,
      button: 0,
      clientX: 8,
      clientY: 10,
    })
  );
  await flush();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
};

for (const [family, entries] of Object.entries(families)) {
  for (const proto of Object.values(entries))
    if (typeof proto === 'object' && 'name' in proto && !customElements.get(proto.name))
      AdaptToWebComponent(proto);
  const fixture = (disabled = false) => {
    const parts: Record<string, any> = {};
    for (const name of ['Root', 'Trigger', 'Content', 'Title', 'Description', 'Action', 'Cancel']) {
      const element = document.createElement(`${family}-alert-dialog-${name.toLowerCase()}`) as any;
      parts[name.toLowerCase()] = element;
      owned.add(element);
    }
    setElementProps(parts.root, { open: true, disabled });
    parts.title.textContent = 'Review changes';
    parts.description.textContent = 'Confirm or keep editing.';
    parts.action.textContent = 'ConfirmAVeryLongAuthorOwnedOperation'.repeat(4);
    parts.cancel.textContent = 'ContinueEditingAVeryLongAuthorOwnedOperation'.repeat(4);
    parts.content.append(parts.title, parts.description, parts.cancel, parts.action);
    parts.root.append(parts.trigger, parts.content);
    document.body.append(parts.root);
    return parts;
  };
  describe(`${family} AlertDialog passive command paint`, () => {
    it('has a primary action and distinct neutral cancel, wrap-safe geometry and no second button owner', async () => {
      const p = fixture();
      if (family === 'shadcn') {
        // The pinned shadcn recipe is nowrap by default; wrap-safe geometry is
        // the Proto `wrap` prop's lawful adaptation, so exercise it here.
        setElementProps(p.action, { wrap: true });
        setElementProps(p.cancel, { wrap: true });
      }
      await flush();
      const primary =
        family === 'brutalist'
          ? 'bg-main'
          : family === 'duostrap'
            ? // Complete Duostrap button fill: color + gradient + repeat.
              'bg-[#006dcc_linear-gradient(#08c,#04c)_0_0_repeat-x]'
            : 'bg-primary';
      const neutral =
        family === 'brutalist'
          ? 'bg-secondary-background'
          : family === 'duostrap'
            ? // Base AlertDialog opens with focus on the least-destructive
              // cancel, so the interactive (hover-or-focused) fill is lawful
              // at rest; either neutral default fill satisfies distinction.
              'bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x]'
            : family === 'liquid-glass'
              ? 'bg-border'
              : 'bg-background';
      expect(hasIntent(p.action, primary)).toBe(true);
      expect(hasIntent(p.cancel, neutral)).toBe(true);
      expect(tokensOf(p.cancel)).not.toContain(primary);
      for (const role of ['action', 'cancel']) {
        expect(tokensOf(p[role])).toEqual(
          expect.arrayContaining(['min-w-0', 'max-w-full', 'whitespace-normal', 'wrap-anywhere'])
        );
        expect(tokensOf(p[role]).some((value) => /^h-(?:8|9|10)$/.test(value))).toBe(false);
        const source = await readFile(
          path.resolve(`packages/prototypes/${family}/src/alert-dialog/${role}.proto.ts`),
          'utf8'
        );
        expect(source).not.toContain('asButton');
        expect(source).not.toContain('def.event.on');
      }
    });
    it('borrows hover/press states, cancels press, and emits only the original controlled commands', async () => {
      const p = fixture();
      if (family === 'shadcn') {
        // Exercise the modern profile so its authored pressed recipe
        // (translate-y-px) is covered; the new-york-v4 default lawfully pins
        // no distinct pressed utility.
        setElementProps(p.action, { styleProfile: 'nova' });
        setElementProps(p.cancel, { styleProfile: 'nova' });
      }
      await flush();
      const actions: unknown[] = [],
        requests: unknown[] = [];
      p.action.addEventListener('action', (event: CustomEvent) => actions.push(event.detail));
      p.root.addEventListener('openChange', (event: CustomEvent) => requests.push(event.detail));
      for (const role of ['action', 'cancel']) {
        await point(p[role], 'pointerenter');
        expect(p[role].getExposes().hovered.get()).toBe(true);
        const hovered =
          family === 'brutalist'
            ? 'shadow-[2px_2px_0_0_#000]'
            : family === 'duostrap'
              ? role === 'action'
                ? 'bg-[#04c_linear-gradient(#08c,#04c)_0_-15px_repeat-x]'
                : 'bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x]'
              : family === 'liquid-glass'
                ? // Glass keeps its fill and lights only the hovered command.
                  role === 'action'
                  ? 'bg-primary'
                  : 'bg-border'
                : role === 'action'
                  ? // Modern profiles pin /80; new-york-v4 default is /90.
                    'bg-primary/80'
                  : 'bg-muted';
        expect(hasIntent(p[role], hovered)).toBe(true);
        if (family === 'brutalist') {
          expect(tokensOf(p[role])).toEqual(
            expect.arrayContaining(['translate-x-0.5', 'translate-y-0.5'])
          );
        }
        if (family === 'liquid-glass') {
          expect(p[role].hasAttribute('data-touch-light')).toBe(true);
          expect(p.content.hasAttribute('data-touch-light')).toBe(false);
        }
        await point(p[role], 'pointerdown');
        expect(p[role].getExposes().pressed.get()).toBe(true);
        const pressed =
          family === 'brutalist'
            ? 'shadow-[0_0_0_0_#000]'
            : family === 'duostrap'
              ? 'shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
              : family === 'liquid-glass'
                ? hovered
                : 'translate-y-px';
        expect(hasIntent(p[role], pressed)).toBe(true);
        if (family === 'brutalist') {
          expect(tokensOf(p[role])).toEqual(
            expect.arrayContaining(['translate-x-1', 'translate-y-1'])
          );
        }
        if (family === 'liquid-glass')
          expect(p.content.hasAttribute('data-touch-light')).toBe(true);
        await point(p[role], 'pointercancel');
        expect(p[role].getExposes().pressed.get()).toBe(false);
        expect(actions).toHaveLength(0);
        expect(requests).toHaveLength(0);
        if (family === 'brutalist') expect(hasIntent(p[role], pressed)).toBe(false);
        await point(p[role], 'pointerleave');
        if (family === 'liquid-glass') {
          expect(p[role].hasAttribute('data-touch-light')).toBe(false);
          // Panel illumination fades after the command has released its press.
          await expect.poll(() => p.content.hasAttribute('data-touch-light')).toBe(false);
        }
      }
      expect(actions).toHaveLength(0);
      expect(requests).toHaveLength(0);
      p.action.click();
      await flush();
      expect(actions).toHaveLength(1);
      expect(requests).toHaveLength(1);
      expect(p.root.getExposes().open.get()).toBe(true);
      p.cancel.click();
      await flush();
      expect(actions).toHaveLength(1);
      expect(requests).toHaveLength(2);
      p.action.click();
      await flush();
      expect(actions).toHaveLength(2);
      expect(requests).toHaveLength(3);
      setElementProps(p.root, { open: true, disabled: true });
      await flush();
      p.action.click();
      p.cancel.click();
      await flush();
      expect(actions).toHaveLength(2);
      expect(requests).toHaveLength(3);
      for (const role of ['action', 'cancel']) {
        expect(p[role].getExposes().disabled.get()).toBe(true);
        expect(p[role].getExposes().pressed.get()).toBe(false);
      }
    });
  });
}
