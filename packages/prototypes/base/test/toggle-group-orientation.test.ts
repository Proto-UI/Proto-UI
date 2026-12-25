import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { toggleGroupRoot, toggleGroupItem, toggleGroupIndicator } from '../src/toggle-group';
import shadcnRoot from '../../shadcn/src/toggle-group/root.proto';
import brutalistRoot from '../../brutalist/src/toggle-group/root.proto';
import bootstrapRoot from '../../duostrap/src/toggle-group/root.proto';
import glassRoot from '../../liquid-glass/src/toggle-group/root.proto';

const roots = [shadcnRoot, brutalistRoot, bootstrapRoot, glassRoot];
for (const proto of [toggleGroupRoot, toggleGroupItem, toggleGroupIndicator, ...roots])
  AdaptToWebComponent(proto);
const owned: HTMLElement[] = [];
function element(name: string, props: Record<string, unknown> = {}) {
  const node = document.createElement(name) as HTMLElement & {
    getExposes(): { getValue(): string[]; count: { get(): number } };
  };
  setElementProps(node, props);
  owned.push(node);
  return node;
}
async function flush() {
  for (let i = 0; i < 16; i++) await Promise.resolve();
}
afterEach(async () => {
  for (const node of owned.splice(0)) node.remove();
  await flush();
});
const tokens = (node: HTMLElement) => (node.getAttribute('data-pui-style') ?? '').split(' ');
function expectAxis(node: HTMLElement, orientation: string) {
  expect(node.getAttribute('aria-orientation')).toBe(orientation);
  // Segments of equal size stand in a grid.
  const [row, column] = tokens(node).includes('grid')
    ? ['grid-flow-col', 'grid-flow-row']
    : ['flex', 'flex-col'];
  expect(tokens(node)).toContain(orientation === 'vertical' ? column : row);
  expect(tokens(node).includes(column!)).toBe(orientation === 'vertical');
}
async function mount(name: string, props: Record<string, unknown> = {}) {
  const root = element(name, props);
  const a = element(toggleGroupItem.name, { value: 'a' });
  const b = element(toggleGroupItem.name, { value: 'b' });
  root.append(a, b);
  document.body.append(root);
  await flush();
  return { root, a, b };
}
for (const proto of roots)
  describe(proto.name, () => {
    it.each([{}, { orientation: 'horizontal' }, { orientation: 'vertical' }])(
      'projects the initial effective axis %j',
      async (props) => {
        const { root } = await mount(proto.name, props);
        expectAxis(root, props.orientation ?? 'horizontal');
      }
    );
    it('withdraws vertical contribution and preserves the exact horizontal paint and selection', async () => {
      const { root, b } = await mount(proto.name);
      b.click();
      await flush();
      const horizontal = root.getAttribute('data-pui-style');
      for (const orientation of ['vertical', 'horizontal', 'vertical', 'horizontal']) {
        setElementProps(root, { orientation });
        await flush();
        expectAxis(root, orientation);
        expect(root.getExposes().getValue()).toEqual(['b']);
        expect(root.getExposes().count.get()).toBe(2);
        if (orientation === 'horizontal')
          expect(root.getAttribute('data-pui-style')).toBe(horizontal);
      }
    });
    it.each(['diagonal', 123, null, undefined])(
      'preserves Base normalization for provided %s',
      async (orientation) => {
        const { root } = await mount(proto.name, { orientation });
        const { root: base } = await mount(toggleGroupRoot.name, { orientation });
        expectAxis(root, 'horizontal');
        expect(root.getAttribute('aria-orientation')).toBe(base.getAttribute('aria-orientation'));
        for (const next of ['vertical', orientation]) {
          setElementProps(root, { orientation: next });
          setElementProps(base, { orientation: next });
          await flush();
          expectAxis(root, 'vertical');
          expect(root.getAttribute('aria-orientation')).toBe(base.getAttribute('aria-orientation'));
        }
        setElementProps(root, {});
        setElementProps(base, {});
        await flush();
        expectAxis(root, 'horizontal');
        expect(root.getAttribute('aria-orientation')).toBe(base.getAttribute('aria-orientation'));
      }
    );
    it('keeps the keyboard axis with one tab stop and no navigation selection', async () => {
      const { root, a, b } = await mount(proto.name);
      for (const [orientation, wrong, correct] of [
        ['horizontal', 'ArrowDown', 'ArrowRight'],
        ['vertical', 'ArrowRight', 'ArrowDown'],
        ['horizontal', 'ArrowDown', 'ArrowRight'],
      ]) {
        setElementProps(root, { orientation });
        await flush();
        a.focus();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: wrong, bubbles: true }));
        await flush();
        expect(document.activeElement).toBe(a);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: correct, bubbles: true }));
        await flush();
        expect(document.activeElement).toBe(b);
        expect([a.tabIndex, b.tabIndex].filter((value) => value === 0)).toHaveLength(1);
        expect(root.getExposes().getValue()).toEqual([]);
        expectAxis(root, orientation);
      }
    });
  });

it('says where the one selected item is, and nothing while there are none or several', async () => {
  const root = element(toggleGroupRoot.name, { defaultValue: ['b'], multiple: true });
  const mark = element(toggleGroupIndicator.name);
  const items = ['a', 'b', 'c', 'd'].map((value) => element(toggleGroupItem.name, { value }));
  root.append(mark, ...items);
  document.body.append(root);
  await flush();
  const place = () => {
    const { placed, offset, extent } = mark.getExposes() as unknown as Record<
      'placed' | 'offset' | 'extent',
      { get(): unknown }
    >;
    return placed.get() ? [offset.get(), extent.get()] : null;
  };
  expect(place()).toEqual([25, 25]);
  expect(mark.getAttribute('aria-hidden')).toBe('true');
  items[3]!.click();
  await flush();
  expect(place()).toBe(null);
  items[1]!.click();
  await flush();
  expect(place()).toEqual([75, 25]);
  items[0]!.remove();
  items[2]!.remove();
  await flush();
  expect(place()).toEqual([50, 50]);
  expect(root.getExposes().getValue()).toEqual(['d']);
});
