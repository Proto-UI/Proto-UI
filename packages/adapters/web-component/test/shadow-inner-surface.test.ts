import { describe, expect, it } from 'vitest';

import { createShadowInnerSurface } from '../src/shadow-inner-surface';
import { createShadowOwnerShell } from '../src/shadow-owner-shell';
import { createShadowStylesheetOwner } from '../src/shadow-stylesheet-owner';
import { createOwnedVisualSurface } from '../src/visual-surface';

function createShell() {
  const host = document.createElement('x-shadow-inner-surface');
  return createShadowOwnerShell(host.attachShadow({ mode: 'open' }));
}

describe('adapter-web-component Shadow inner surface', () => {
  it('retains an equivalent slot-only view until detach, without retaining changed content', () => {
    const surface = createShadowInnerSurface(createShell(), 'div');
    const first = document.createElement('slot');
    surface.replaceRenderedChildren([first]);
    surface.replaceRenderedChildren([document.createElement('slot')]);
    expect(surface.element.firstChild).toBe(first);
    expect(surface.hasOnlyRenderedNode(first)).toBe(true);
    surface.clearRenderedChildren();
    const next = document.createElement('slot');
    surface.replaceRenderedChildren([next]);
    expect(surface.element.firstChild).toBe(next);
    const changed = document.createElement('span');
    surface.replaceRenderedChildren([changed]);
    expect(surface.element.firstChild).toBe(changed);
    expect(next.parentNode).toBeNull();
    surface.dispose();
  });
  it('retains one stable surface while replacing view-epoch children', () => {
    const shell = createShell();
    const surface = createShadowInnerSurface(shell, 'div');
    const element = surface.element;
    const first = document.createElement('span');
    const second = document.createElement('button');

    surface.replaceRenderedChildren([first]);
    expect(surface.hasOnlyRenderedNode(first)).toBe(true);

    surface.clearRenderedChildren();
    expect(element.parentNode).toBe(shell.root);
    expect(element.childNodes).toHaveLength(0);

    surface.replaceRenderedChildren([second]);
    expect(surface.element).toBe(element);
    expect(surface.hasOnlyRenderedNode(second)).toBe(true);
    expect(first.parentNode).toBeNull();
  });

  it('deduplicates by ShadowRoot and coexists with owner-lived stylesheet resources', () => {
    const shell = createShell();
    const stylesheet = createShadowStylesheetOwner(shell, 'div { box-sizing: border-box; }');
    const surface = createShadowInnerSurface(shell, 'div');
    const sameSurface = createShadowInnerSurface(shell, 'div');

    expect(sameSurface).toBe(surface);
    expect(Array.from(shell.root.childNodes)).toEqual([stylesheet.element, surface.element]);

    const child = document.createTextNode('epoch');
    surface.replaceRenderedChildren([child]);
    surface.clearRenderedChildren();

    expect(Array.from(shell.root.childNodes)).toEqual([stylesheet.element, surface.element]);
  });

  it('removes the surface and its view contents at terminal disposal', () => {
    const shell = createShell();
    const surface = createShadowInnerSurface(shell, 'div');
    const child = document.createElement('span');
    surface.replaceRenderedChildren([child]);

    surface.dispose();
    surface.dispose();

    expect(surface.element.parentNode).toBeNull();
    expect(surface.element.childNodes).toHaveLength(0);
    expect(child.parentNode).toBeNull();
    expect(() => surface.clearRenderedChildren()).toThrow(/shadow-inner:disposed/);

    const nextSurface = createShadowInnerSurface(shell, 'div');
    expect(nextSurface).not.toBe(surface);
    expect(nextSurface.element).not.toBe(surface.element);
    expect(nextSurface.element.parentNode).toBe(shell.root);
  });
});

describe('slot continuity beside adapter-owned optical nodes', () => {
  it('retains the exact rendered slot and optical siblings only within their view epoch', () => {
    const shell = createShell();
    const surface = createShadowInnerSurface(shell, 'div');
    const visual = createOwnedVisualSurface(shell.root.host as HTMLElement, surface.element);
    const slot = document.createElement('slot');
    const canvas = document.createElement('canvas');
    surface.replaceRenderedChildren([slot]);
    visual.mount(canvas);
    const next = document.createElement('slot');
    surface.replaceRenderedChildren([next]);
    expect(Array.from(surface.element.childNodes)).toEqual([canvas, slot]);
    expect(surface.element.lastChild).toBe(slot);
    expect(surface.hasOnlyRenderedNode(slot)).toBe(true);
    expect(next.parentNode).toBeNull();
    surface.clearRenderedChildren();
    expect(surface.element.childNodes).toHaveLength(0);
    expect(slot.parentNode).toBeNull();
    expect(canvas.parentNode).toBeNull();
    const remounted = document.createElement('slot');
    surface.replaceRenderedChildren([remounted]);
    expect(surface.element.firstChild).toBe(remounted);
    expect(surface.element.firstChild).not.toBe(slot);
    visual.release(canvas);
    surface.dispose();
    expect(shell.root.childNodes).toHaveLength(0);
  });

  it.each(['caller-slot', 'caller-canvas', 'foreign-owner-canvas'] as const)(
    'does not admit a %s sibling into the retained slot-only view',
    (kind) => {
      const shell = createShell();
      const surface = createShadowInnerSurface(shell, 'div');
      const visual = createOwnedVisualSurface(shell.root.host as HTMLElement, surface.element);
      const slot = document.createElement('slot');
      const canvas = document.createElement('canvas');
      surface.replaceRenderedChildren([slot]);
      visual.mount(canvas);
      const foreign = document.createElement(kind === 'caller-slot' ? 'slot' : 'canvas');
      const other = createOwnedVisualSurface(document.createElement('div'), surface.element);
      if (kind === 'foreign-owner-canvas') other.mount(foreign);
      else surface.element.prepend(foreign);
      const next = document.createElement('slot');
      surface.replaceRenderedChildren([next]);
      expect(Array.from(surface.element.childNodes)).toEqual([next]);
      expect(surface.element.firstChild).toBe(next);
      expect(slot.parentNode).toBeNull();
      expect(foreign.parentNode).toBeNull();
      expect(canvas.parentNode).toBeNull();
      visual.release(canvas);
      other.release(foreign);
      surface.dispose();
    }
  );

  it('does not adopt an equivalent client replacement as the rendered slot identity', () => {
    const shell = createShell();
    const surface = createShadowInnerSurface(shell, 'div');
    const visual = createOwnedVisualSurface(shell.root.host as HTMLElement, surface.element);
    const slot = document.createElement('slot');
    surface.replaceRenderedChildren([slot]);
    const canvas = document.createElement('canvas');
    visual.mount(canvas);
    const clientSlot = document.createElement('slot');
    slot.replaceWith(clientSlot);
    const next = document.createElement('slot');
    surface.replaceRenderedChildren([next]);
    expect(Array.from(surface.element.childNodes)).toEqual([next]);
    expect(surface.element.firstChild).toBe(next);
    expect(clientSlot.parentNode).toBeNull();
    expect(surface.hasOnlyRenderedNode(clientSlot)).toBe(false);
    visual.release(canvas);
    surface.dispose();
  });

  it('does not retain a named slot when the authored slot changes', () => {
    const shell = createShell();
    const surface = createShadowInnerSurface(shell, 'div');
    const visual = createOwnedVisualSurface(shell.root.host as HTMLElement, surface.element);
    const slot = document.createElement('slot');
    slot.name = 'before';
    surface.replaceRenderedChildren([slot]);
    const canvas = document.createElement('canvas');
    visual.mount(canvas);
    const next = document.createElement('slot');
    next.name = 'after';
    surface.replaceRenderedChildren([next]);
    expect(Array.from(surface.element.childNodes)).toEqual([next]);
    expect(surface.element.firstChild).toBe(next);
    expect(slot.parentNode).toBeNull();
    visual.release(canvas);
    surface.dispose();
  });
});
