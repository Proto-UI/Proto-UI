import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '../src';
import { drawerContent, drawerRoot } from '../../../prototypes/base/src/drawer';

// With reduced motion a Drawer leaves at once, so its Content is gone before the owner has heard
// of it. The request must still arrive, once, at the Root it was made for.
const owned: HTMLElement[] = [];
let sequence = 0;
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const escape = async () => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await flush();
};
const exposes = (element: any) => element.getExposes();
const request = { open: false, reason: 'escape', focusReason: 'keyboard' };
afterEach(async () => {
  for (const element of owned.splice(0).reverse()) element.remove();
  await flush();
});

function fixture(controlled = false) {
  const id = ++sequence;
  const options = {
    schedule: (task: () => void) => task(),
    getMeta: (key: string) => (key === 'reducedMotion' ? 'reduce' : undefined),
  };
  const Root = AdaptToWebComponent(drawerRoot, { ...options, registerAs: `lifetime-root-${id}` });
  const Content = AdaptToWebComponent(drawerContent, {
    ...options,
    registerAs: `lifetime-content-${id}`,
  });
  const root = new Root() as any;
  const content = new Content() as any;
  setElementProps(root, controlled ? { open: true } : { defaultOpen: true });
  const requests: unknown[] = [];
  root.addEventListener('openChange', (event: CustomEvent) => {
    if (event.target === root) requests.push(event.detail);
  });
  root.append(content);
  owned.push(root, content);
  return { root, content, requests };
}

describe('Drawer close request through a presentation that ends at once', () => {
  it('delivers one Escape and closes its Root', async () => {
    const f = fixture();
    document.body.append(f.root);
    await flush();
    expect(exposes(f.content).isPresent.get()).toBe(true);
    await escape();
    expect(f.requests).toEqual([request]);
    expect(exposes(f.root).open.get()).toBe(false);
    await expect.poll(() => exposes(f.content).isPresent.get()).toBe(false);
    await escape();
    expect(f.requests).toHaveLength(1);
  });

  it('leaves a controlled Root open whose owner removes the Content on the request', async () => {
    const f = fixture(true);
    document.body.append(f.root);
    await flush();
    f.root.addEventListener('openChange', () => f.content.remove());
    await escape();
    expect(f.requests).toEqual([request]);
    expect(exposes(f.root).open.get()).toBe(true);
    await escape();
    expect(f.requests).toHaveLength(1);
  });

  it('asks the Root that the Content belongs to after a move', async () => {
    const old = fixture(true);
    const next = fixture(true);
    next.content.remove();
    for (const { root } of [old, next]) setElementProps(root, { open: false });
    document.body.append(old.root, next.root);
    await flush();
    next.root.append(old.content);
    await flush();
    for (const { root } of [old, next]) setElementProps(root, { open: true });
    await flush();
    await escape();
    expect(old.requests).toEqual([]);
    expect(next.requests).toEqual([request]);
  });

  it('accepts an inner uncontrolled Escape without closing the outer Root', async () => {
    const outer = fixture();
    document.body.append(outer.root);
    await flush();
    const inner = fixture();
    outer.content.append(inner.root);
    await flush();
    await escape();
    expect(inner.requests).toEqual([{ open: false, reason: 'escape', focusReason: 'keyboard' }]);
    expect(outer.requests).toEqual([]);
    expect(exposes(inner.root).open.get()).toBe(false);
    expect(exposes(outer.root).open.get()).toBe(true);
    await expect.poll(() => exposes(inner.content).isPresent.get()).toBe(false);
    expect(exposes(outer.content).isPresent.get()).toBe(true);
  });

  it('restores controlled refusal and emits one request per Escape for the inner Root only', async () => {
    const outer = fixture(true);
    document.body.append(outer.root);
    await flush();
    const inner = fixture(true);
    outer.content.append(inner.root);
    await flush();
    for (let i = 1; i <= 2; i++) {
      await escape();
      expect(inner.requests).toEqual(
        Array.from({ length: i }, () => ({
          open: false,
          reason: 'escape',
          focusReason: 'keyboard',
        }))
      );
      expect(outer.requests).toEqual([]);
      expect(exposes(inner.root).open.get()).toBe(true);
      expect(exposes(outer.root).open.get()).toBe(true);
      expect(exposes(inner.content).isPresent.get()).toBe(true);
    }
  });
});
