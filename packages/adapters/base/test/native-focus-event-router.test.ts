import { describe, expect, it, vi } from 'vitest';
import { createWebProtoEventRouter } from '../src/events/web-event-router';

describe('native focus ingress', () => {
  it.each([false, true])(
    'binds focus once to the editor and revokes it without changing other host events (shadow=%s)',
    (shadow) => {
      const host = document.createElement('div');
      const root = shadow ? host.attachShadow({ mode: 'open' }) : host;
      const editor = document.createElement('textarea');
      root.append(editor);
      document.body.append(host);
      let enabled = true;
      const router = createWebProtoEventRouter({
        rootEl: host,
        focusEventTarget: editor,
        isEnabled: () => enabled,
      });
      const focus = vi.fn(),
        click = vi.fn();
      router.rootTarget.addEventListener('host:focus', focus);
      router.rootTarget.addEventListener('host:click', click);
      const event = new FocusEvent('focus', { composed: true });
      editor.dispatchEvent(event);
      expect(focus).toHaveBeenCalledTimes(1);
      expect(focus.mock.calls[0][0]).toBe(event);
      host.dispatchEvent(new FocusEvent('focus'));
      expect(focus).toHaveBeenCalledTimes(1);
      host.click();
      expect(click).toHaveBeenCalledTimes(1);
      enabled = false;
      editor.dispatchEvent(new FocusEvent('focus'));
      expect(focus).toHaveBeenCalledTimes(1);
      enabled = true;
      router.rootTarget.removeEventListener('host:focus', focus);
      editor.dispatchEvent(new FocusEvent('focus'));
      expect(focus).toHaveBeenCalledTimes(1);
      router.rootTarget.addEventListener('host:focus', focus);
      router.dispose();
      editor.dispatchEvent(new FocusEvent('focus'));
      host.click();
      expect(focus).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
      host.remove();
    }
  );
});

describe('focus of a touch press', () => {
  const touch = (type: string, target: Element) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        pointerType: 'touch',
        pointerId: 1,
        isPrimary: true,
        bubbles: true,
        composed: true,
        cancelable: true,
      })
    );
  const emulated = (type: string, target: Element) =>
    target.dispatchEvent(
      new MouseEvent(type, { bubbles: true, composed: true, cancelable: true, detail: 1 })
    );
  const setup = (onCommit: (opened: HTMLButtonElement) => void) => {
    const root = document.createElement('button');
    const opened = document.createElement('button');
    document.body.append(root, opened);
    const router = createWebProtoEventRouter({ rootEl: root, isEnabled: () => true });
    router.rootTarget.addEventListener('press.commit', () => onCommit(opened));
    const dispose = () => {
      router.dispose();
      root.remove();
      opened.remove();
    };
    return { root, opened, dispose };
  };

  it('focuses the pressed element first, and the late mouse events undo nothing', () => {
    let owner: Element | null = null;
    const { root, opened, dispose } = setup((next) => {
      owner = document.activeElement;
      next.focus();
    });
    const clicked = vi.fn();
    opened.addEventListener('click', clicked);
    touch('pointerdown', root);
    touch('pointerup', root);
    expect(owner).toBe(root);
    // The browser now sends its mouse events to what opened under the finger.
    expect(emulated('mousedown', opened)).toBe(false);
    emulated('click', opened);
    expect(clicked).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opened);
    // Only that one click was held back.
    emulated('click', opened);
    expect(clicked).toHaveBeenCalledTimes(1);
    dispose();
  });

  it('leaves the native click of the pressed element alone, and a prevented press unfocused', () => {
    const { root, dispose } = setup(() => {});
    const clicked = vi.fn();
    root.addEventListener('click', clicked);
    touch('pointerdown', root);
    touch('pointerup', root);
    expect(emulated('mousedown', root)).toBe(true);
    emulated('click', root);
    expect(clicked).toHaveBeenCalledTimes(1);

    root.blur();
    root.addEventListener('pointerdown', (event) => event.preventDefault());
    touch('pointerdown', root);
    touch('pointerup', root);
    expect(document.activeElement).not.toBe(root);
    dispose();
  });
});
