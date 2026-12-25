import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { dropdownContent, dropdownItem, dropdownRoot, dropdownTrigger } from '../src/dropdown';

const Root = AdaptToWebComponent(dropdownRoot);
const Trigger = AdaptToWebComponent(dropdownTrigger);
const Content = AdaptToWebComponent(dropdownContent);
const Item = AdaptToWebComponent(dropdownItem);

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  await new Promise((done) => requestAnimationFrame(done));
};
const point = (target: Element, type: string) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, composed: true, isPrimary: true, pointerId: 1 })
  );

afterEach(() => document.body.replaceChildren());

it('an open menu is lit while a finger is on one of its rows', async () => {
  const [root, trigger, content, item] = [new Root(), new Trigger(), new Content(), new Item()];
  setElementProps(root, { defaultOpen: true });
  setElementProps(item, { value: 'a' });
  content.append(item);
  root.append(trigger, content);
  document.body.append(root);
  await settle();
  expect(content.hasAttribute('data-touch-light')).toBe(false);
  point(item, 'pointerdown');
  await settle();
  expect(content.hasAttribute('data-touch-light')).toBe(true);
  // The place of an open menu belongs to the host of positions.
  expect(content.style.getPropertyValue('translate')).not.toContain('calc');
});
