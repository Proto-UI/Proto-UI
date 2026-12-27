import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '../src';
import {
  popoverRoot,
  popoverTrigger,
  popoverContent,
  popoverClose,
} from '../../../prototypes/base/src/popover';
import { getWebComponentPortalOrigin, createWebComponentPortalMount } from '../src/portal-mount';
import { retainHappyDomMutationCallbacks } from '../../../../scripts/test/happy-dom-mutation-keepalive.mjs';

let id = 0;
const settle = async () => {
  await new Promise((r) => setTimeout(r, 25));
};
afterEach(async () => {
  document.body.replaceChildren();
  await settle();
});

it('keeps the host Root, live Context and anatomy through portal close/reopen and origin retirement', async () => {
  const keeper = retainHappyDomMutationCallbacks(window);
  const created: string[] = [],
    disposed: string[] = [];
  const parts = Object.entries({
    root: popoverRoot,
    trigger: popoverTrigger,
    content: popoverContent,
    close: popoverClose,
  }).map(([name, proto]) => {
    const Constructor = AdaptToWebComponent(proto as any, {
      registerAs: `host-root-${name}-${++id}`,
      diagnostics: {
        onLifecycleEvent(event) {
          if (event.type === 'instance.created') created.push(name);
          if (event.type === 'instance.dispose.done') disposed.push(name);
        },
      },
    });
    return [name, new Constructor()] as const;
  });
  const { root, trigger, content, close } = Object.fromEntries(parts) as Record<string, any>;
  try {
    setElementProps(root, { a11yLabel: 'Alpha' });
    setElementProps(content, { enterDuration: 0, leaveDuration: 0 });
    content.append('Body', close);
    root.append(trigger, content);
    document.body.append(root);
    await settle();
    const initial = created.slice();
    trigger.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(true);
    expect((content.getExposes() as { open: { get(): boolean } }).open.get()).toBe(true);
    expect(content.parentNode).toBe(document.body);
    expect(content.getAttribute('role')).toBe('dialog');
    expect(content.getAttribute('aria-label')).toBe('Alpha');
    expect(getWebComponentPortalOrigin(content)?.parentNode).toBe(root);
    expect(created).toEqual(initial);
    expect(disposed).toEqual([]);
    setElementProps(root, { a11yLabel: 'Beta' });
    await settle();
    expect(content.getAttribute('aria-label')).toBe('Beta');
    close.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(false);
    trigger.click();
    await settle();
    expect((content.getExposes() as { open: { get(): boolean } }).open.get()).toBe(true);
    const holder = document.body.appendChild(document.createElement('section'));
    holder.append(root);
    await settle();
    expect((content.getExposes() as { open: { get(): boolean } }).open.get()).toBe(true);
    expect(created).toEqual(initial);
    expect(disposed).toEqual([]);
    holder.remove();
    await settle();
    await settle();
    expect(content.isConnected).toBe(false);
    expect(disposed.slice().sort()).toEqual(['close', 'content', 'root', 'trigger']);
  } finally {
    root.remove();
    content.remove();
    await settle();
    keeper.restore();
  }
});

it('a retired host reconnects with the new Context rather than retaining its old portal origin', async () => {
  const keeper = retainHappyDomMutationCallbacks(window);
  const Root = AdaptToWebComponent(popoverRoot as any, { registerAs: `host-owner-root-${++id}` });
  const Content = AdaptToWebComponent(popoverContent as any, {
    registerAs: `host-owner-content-${++id}`,
  });
  const first = new Root(),
    second = new Root(),
    content = new Content();
  try {
    setElementProps(first, { defaultOpen: true, a11yLabel: 'First' });
    setElementProps(second, { defaultOpen: true, a11yLabel: 'Second' });
    setElementProps(content, { enterDuration: 0, leaveDuration: 0 });
    first.append(content);
    document.body.append(first, second);
    await settle();
    expect(content.getAttribute('aria-label')).toBe('First');
    // Confirmed retirement withdraws the origin lease; a later owner starts a new instance.
    first.remove();
    await settle();
    await settle();
    expect(content.isConnected).toBe(false);
    second.append(content);
    await settle();
    expect(content.getAttribute('aria-label')).toBe('Second');
    expect((content.getExposes() as { open: { get(): boolean } }).open.get()).toBe(true);
  } finally {
    first.remove();
    second.remove();
    content.remove();
    await settle();
    keeper.restore();
  }
});

it('does not forward a Context request to a stale origin after caller ownership replaces projection', () => {
  const origin = document.body.appendChild(document.createElement('section'));
  const other = document.body.appendChild(document.createElement('aside'));
  const root = document.createElement('div');
  origin.append(root);
  const mount = createWebComponentPortalMount();
  try {
    mount.mount(root);
    expect(getWebComponentPortalOrigin(root, true)?.parentNode).toBe(origin);
    other.append(root);
    expect(getWebComponentPortalOrigin(root, true)).toBeNull();
    // Retirement can still find its marker, but it must never steal the caller's node.
    expect(getWebComponentPortalOrigin(root)).not.toBeNull();
    mount.unmount(root);
    expect(root.parentNode).toBe(other);
    expect(origin.childNodes.length).toBe(0);
  } finally {
    mount.unmount(root);
    origin.remove();
    other.remove();
  }
});
