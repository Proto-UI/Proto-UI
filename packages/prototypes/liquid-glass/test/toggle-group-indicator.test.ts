import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Prototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import type { VisualFeedbackFrame } from '@proto.ui/module-feedback';
import { toggleGroupIndicator, toggleGroupItem, toggleGroupRoot } from '../src/toggle-group';

const frames = new WeakMap<Element, VisualFeedbackFrame>();
const watched = (prototype: Prototype<any, any>) =>
  AdaptToWebComponent(prototype, {
    createVisualSink: (host) => ({
      commit: (frame) => void frames.set(host, frame),
      release: () => {},
    }),
  });
const [Group, Item, Mark] = [toggleGroupRoot, toggleGroupItem, toggleGroupIndicator].map(watched);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const press = (target: EventTarget, type: string) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1 }));
const isGlass = (part: Element) => frames.get(part)!.material.candidates.length > 0;
const paints = (part: Element) =>
  frames.get(part)!.style.tokens.some((token) => /^bg-(segmented-selected|primary)$/.test(token));

async function group(props: Record<string, unknown> = {}, withMark = true) {
  const root = new Group!();
  const mark = new Mark!();
  const items = ['a', 'b', 'c'].map((value) => {
    const item = new Item!();
    setElementProps(item, { value });
    return item;
  });
  setElementProps(root, { defaultValue: ['a'], ...props });
  root.append(...(withMark ? [mark] : []), ...items);
  document.body.append(root);
  await wait(20);
  return { mark, items };
}

beforeEach(() => void (document.documentElement.dataset.controlProfile = 'coarse'));
afterEach(() => {
  document.body.replaceChildren();
  delete document.documentElement.dataset.controlProfile;
});

it('is glass on its way to a choice, and lands', async () => {
  const { mark, items } = await group();
  expect([isGlass(mark), paints(mark), ...items.map(paints)]).toEqual([
    false,
    true,
    false,
    false,
    false,
  ]);
  items[1]!.click();
  await wait(60);
  expect(isGlass(mark)).toBe(true);
  await wait(250);
  expect(isGlass(mark)).toBe(false);
});

it('is glass under a hand on the selected item only, until the hand leaves', async () => {
  const { mark, items } = await group();
  press(items[1]!, 'pointerdown');
  await wait(20);
  expect(isGlass(mark)).toBe(false);
  press(items[0]!, 'pointerdown');
  await wait(300);
  expect(isGlass(mark)).toBe(true);
  press(window, 'pointerup');
  await wait(250);
  expect(isGlass(mark)).toBe(false);
});

it('stays flat in the accent colour when it is prominent or in a window', async () => {
  for (const [variant, profile] of [
    ['prominent', 'coarse'],
    ['regular', 'fine'],
  ]) {
    document.documentElement.dataset.controlProfile = profile;
    const { mark, items } = await group({ variant });
    items[1]!.click();
    await wait(60);
    expect(isGlass(mark)).toBe(false);
    expect(frames.get(mark)!.style.tokens).toContain('bg-primary');
  }
});

it('leaves the paint to the items without a mark or with several selected', async () => {
  const alone = await group({}, false);
  expect(alone.items.map(paints)).toEqual([true, false, false]);
  const several = await group({ multiple: true, defaultValue: ['a', 'c'] });
  expect(several.items.map(paints)).toEqual([true, false, true]);
});

it('keeps one segment selected, as Apple does, unless it is told not to', async () => {
  const pressed = (items: HTMLElement[]) => items.map((item) => item.getAttribute('aria-pressed'));
  const apple = await group();
  apple.items[0]!.click();
  await wait(20);
  expect(pressed(apple.items)).toEqual(['true', 'false', 'false']);
  const free = await group({ disallowEmptySelection: false });
  free.items[0]!.click();
  await wait(20);
  expect(pressed(free.items)).toEqual(['false', 'false', 'false']);
});
