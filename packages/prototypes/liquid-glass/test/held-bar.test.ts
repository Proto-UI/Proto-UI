import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { tabsList, tabsRoot, tabsTrigger } from '../src/tabs';
import { toolbarButton, toolbarRoot } from '../src/toolbar';

const Bar = AdaptToWebComponent(toolbarRoot);
const Command = AdaptToWebComponent(toolbarButton);
const Tabs = AdaptToWebComponent(tabsRoot);
const TabList = AdaptToWebComponent(tabsList);
const Tab = AdaptToWebComponent(tabsTrigger);

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  await new Promise((done) => requestAnimationFrame(done));
};
const point = (target: Element, type: string) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, composed: true, isPrimary: true, pointerId: 1 })
  );

afterEach(() => document.body.replaceChildren());

async function litWhileHeld(bar: Element, part: Element) {
  await settle();
  point(part, 'pointerdown');
  await settle();
  // The finger leaves the part and stays on the bar.
  part.dispatchEvent(new PointerEvent('pointerleave', { pointerId: 1 }));
  await settle();
  const lit = bar.hasAttribute('data-touch-light');
  point(part, 'pointerup');
  await settle();
  return lit;
}

it('a toolbar answers a press on its command, not on a disabled one', async () => {
  const bar = new Bar();
  const [undo, redo] = [new Command(), new Command()];
  setElementProps(redo, { disabled: true });
  bar.append(undo);
  document.body.append(bar);
  expect(await litWhileHeld(bar, undo)).toBe(true);

  const other = new Bar();
  other.append(redo);
  document.body.append(other);
  expect(await litWhileHeld(other, redo)).toBe(false);
});

it('a tab bar answers a press on its tab, a line of tabs does not', async () => {
  for (const variant of ['default', 'line'] as const) {
    const [root, list, tab] = [new Tabs(), new TabList(), new Tab()];
    setElementProps(root, { defaultValue: 'a' });
    setElementProps(list, { variant });
    setElementProps(tab, { value: 'a' });
    list.append(tab);
    root.append(list);
    document.body.append(root);
    expect(await litWhileHeld(list, tab)).toBe(variant === 'default');
  }
});
