import { describe, expect, it, vi } from 'vitest';
import { definePrototype, type FocusableHandle } from '@proto.ui/core';
import { asFocusable, asFocusEntry, asFocusScope } from '@proto.ui/hooks';
import {
  asFocusable as authoringFocus,
  definePrototype as authoringPrototype,
} from '@proto.ui/core/authoring';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { asButton } from '../../../prototypes/base/src/button';
describe('adapter-web-component focus wiring', () => {
  it('keeps explicit focus while sequential participation changes', async () => {
    const proto = authoringPrototype({
      name: 'authoring-focus-participation',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false },
          participates: { type: 'boolean', default: false },
        });
        const focus = authoringFocus();
        focus.configure({ disabled: props.disabled, participates: props.participates });
        def.expose.method('focusSelf', focus.focusSelf);
        return (r) => r.el('div', {}, [r.slot()]);
      },
    });
    AdaptToWebComponent(proto);
    const el = document.createElement(proto.name) as HTMLElement & {
      getExposes(): { focusSelf(): void };
    };
    document.body.append(el);
    try {
      await Promise.resolve();
      expect(el.tabIndex).toBe(-1);
      el.getExposes().focusSelf();
      for (const participates of [true, false]) {
        setElementProps(el, { participates, disabled: false });
        await Promise.resolve();
        expect(el.tabIndex).toBe(participates ? 0 : -1);
        expect(document.activeElement).toBe(el);
      }
      el.blur();
      setElementProps(el, { participates: true, disabled: true });
      await Promise.resolve();
      el.getExposes().focusSelf();
      expect(document.activeElement).not.toBe(el);
      expect(el.tabIndex).toBe(-1);
      setElementProps(el, { participates: true, disabled: false });
      await Promise.resolve();
      expect(el.tabIndex).toBe(0);
      expect(document.activeElement).not.toBe(el);
    } finally {
      el.remove();
    }
  });

  it('makes asButton host focusable and syncs focus/blur to exposes', () => {
    const P = definePrototype({
      name: 'x-focusable-button',
      setup() {
        asButton();
        return (r) => [r.el('button', 'ok')];
      },
    });

    AdaptToWebComponent(P as any);

    const el = document.createElement('x-focusable-button') as any;
    document.body.appendChild(el);

    expect(el.tabIndex).toBe(0);

    const exposes = el.getExposes();
    expect(exposes.focused.get()).toBe(false);

    el.focus();
    expect(exposes.focused.get()).toBe(true);

    el.blur();
    expect(exposes.focused.get()).toBe(false);
  });

  it('stops retrying focus when the target never accepts focus', async () => {
    let focusable!: FocusableHandle;
    const frames: Array<FrameRequestCallback> = [];
    const P = definePrototype({
      name: 'x-focus-retry-bound',
      setup() {
        focusable = asFocusable();
        focusable.configure({ disabled: false });
        return (r) => [r.el('div', 'ok')];
      },
    });

    AdaptToWebComponent(P as any);
    const el = document.createElement('x-focus-retry-bound') as any;
    document.body.appendChild(el);
    await Promise.resolve();
    const focus = vi.spyOn(el, 'focus').mockImplementation(() => {});
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });

    try {
      focusable.focus();
      expect(frames).toHaveLength(1);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        frames.shift()?.(0);
        frames.shift()?.(0);
        await Promise.resolve();
      }
      expect(focus).toHaveBeenCalledTimes(4);
      expect(frames).toHaveLength(0);
    } finally {
      raf.mockRestore();
      focus.mockRestore();
      el.remove();
    }
  });

  it('does not make focus-scope-only host focusable', () => {
    const P = definePrototype({
      name: 'x-focus-scope-only',
      setup() {
        const scope = asFocusScope();
        scope.configure({ emptyPolicy: 'container' });
        return (r) => [r.el('div', 'ok')];
      },
    });

    AdaptToWebComponent(P as any);

    const el = document.createElement('x-focus-scope-only') as any;
    document.body.appendChild(el);

    expect(el.tabIndex).toBe(-1);
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(document.activeElement).not.toBe(el);
  });

  it('makes focus entry host focusable only when descendant-first needs self fallback', async () => {
    const P = definePrototype({
      name: 'x-focus-entry-panel',
      setup() {
        const entry = asFocusEntry();
        entry.configure({ strategy: 'descendant-first', fallback: 'self' });
        return (r) => [r.slot()];
      },
    });

    AdaptToWebComponent(P as any);

    const empty = document.createElement('x-focus-entry-panel') as any;
    document.body.appendChild(empty);
    await Promise.resolve();

    expect(empty.tabIndex).toBe(0);

    const withButton = document.createElement('x-focus-entry-panel') as any;
    const button = document.createElement('button');
    // Happy DOM reports -1 for default native buttons; Chrome reports 0.
    // Model the browser fact consumed by the composed-tree sampler.
    Object.defineProperty(button, 'tabIndex', { get: () => 0 });
    withButton.appendChild(button);
    document.body.appendChild(withButton);
    await Promise.resolve();

    expect(withButton.tabIndex).toBe(-1);
    expect(withButton.hasAttribute('tabindex')).toBe(false);

    empty.remove();
    withButton.remove();
  });

  it('delegates programmatic focus entry to the first tabbable descendant', async () => {
    let capturedEntry!: ReturnType<typeof asFocusEntry>;
    const P = definePrototype({
      name: 'x-focus-entry-delegate',
      setup() {
        capturedEntry = asFocusEntry();
        capturedEntry.configure({ strategy: 'descendant-first', fallback: 'self' });
        return (r) => [r.slot()];
      },
    });

    AdaptToWebComponent(P as any);

    const el = document.createElement('x-focus-entry-delegate') as any;
    const disabled = document.createElement('button');
    const enabled = document.createElement('button');
    Object.defineProperty(disabled, 'tabIndex', { get: () => 0 });
    Object.defineProperty(enabled, 'tabIndex', { get: () => 0 });
    disabled.disabled = true;
    el.append(disabled, enabled);
    document.body.appendChild(el);
    await Promise.resolve();

    capturedEntry.focus();

    expect(document.activeElement).toBe(enabled);

    el.remove();
  });

  it('does not let live entry fallback override an explicitly enabled focus target', async () => {
    let focusable!: FocusableHandle;
    const P = definePrototype({
      name: 'x-focus-entry-explicit-target',
      setup() {
        asFocusEntry().configure({ strategy: 'descendant-first', fallback: 'self' });
        focusable = asFocusable();
        focusable.configure({ disabled: true });
        return (r) => [r.slot()];
      },
    });
    AdaptToWebComponent(P as any);
    const el = document.createElement(P.name);
    document.body.append(el);
    await new Promise((resolve) => setTimeout(resolve, 10));
    focusable.setDisabled(false);
    const child = document.createElement('button');
    el.append(child);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(el.tabIndex).toBe(0);
    focusable.setNavParticipation('none');
    child.remove();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(el.tabIndex).toBe(-1);
    el.remove();
  });

  it('refreshes entry fallback as descendant focusability changes and cleans up on removal', async () => {
    let entry!: ReturnType<typeof asFocusEntry>;
    const P = definePrototype({
      name: 'x-focus-entry-live-descendants',
      setup() {
        entry = asFocusEntry();
        entry.configure({ strategy: 'descendant-first', fallback: 'self' });
        return (r) => [r.slot()];
      },
    });
    AdaptToWebComponent(P as any);
    const el = document.createElement(P.name);
    const child = document.createElement('span');
    el.append(child);
    document.body.append(el);
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    };
    await settle();
    expect(el.tabIndex).toBe(0);
    child.tabIndex = 0;
    await settle();
    expect(el.hasAttribute('tabindex')).toBe(false);
    child.setAttribute('inert', '');
    await settle();
    expect(el.tabIndex).toBe(0);
    child.removeAttribute('inert');
    await settle();
    expect(el.hasAttribute('tabindex')).toBe(false);
    child.remove();
    await settle();
    expect(el.tabIndex).toBe(0);
    el.append(child);
    await settle();
    expect(el.hasAttribute('tabindex')).toBe(false);
    entry.setDisabled(true);
    child.remove();
    await settle();
    expect(el.hasAttribute('tabindex')).toBe(false);
    entry.setDisabled(false);
    await settle();
    expect(el.tabIndex).toBe(0);
    el.remove();
    await settle();
    const detachedTabindex = el.getAttribute('tabindex');
    el.append(child);
    await settle();
    expect(el.getAttribute('tabindex')).toBe(detachedTabindex);
    document.body.append(el);
    await settle();
    expect(el.hasAttribute('tabindex')).toBe(false);
    el.remove();
    await settle();
  });
});
