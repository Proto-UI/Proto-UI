import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { toggleGroupIndicator, toggleGroupItem, toggleGroupRoot } from '../src/toggle-group';

const [Group, Item, Mark] = [toggleGroupRoot, toggleGroupItem, toggleGroupIndicator].map(
  (prototype) => AdaptToWebComponent(prototype as never)
);
const settle = () => new Promise((done) => setTimeout(done, 5));
const SIDE = 40;

/** Three items of 40 px in a row or a column. Host geometry is synthetic; the runtime is real. */
async function group(props: Record<string, unknown> = {}, off: string[] = [], marks = 1) {
  const root = new Group!() as HTMLElement & { getExposes(): any };
  const vertical = props.orientation === 'vertical';
  const size = [3 * SIDE, 20] as const;
  const [width, height] = vertical ? [size[1], size[0]] : size;
  const box = (el: HTMLElement, w: number, h: number, x = 0, y = 0) => {
    el.style.cssText = `box-sizing:border-box;width:${w}px;height:${h}px;border:0;padding:0`;
    el.getBoundingClientRect = () => new DOMRect(x, y, w, h);
    Object.defineProperty(el, 'offsetWidth', { value: w });
    Object.defineProperty(el, 'offsetHeight', { value: h });
  };
  box(root, width, height);
  for (let i = 0; i < marks; i++) {
    const mark = new Mark!();
    box(mark, vertical ? 20 : SIDE, vertical ? SIDE : 20);
    root.append(mark);
  }
  const items = ['a', 'b', 'c'].map((value, i) => {
    const item = new Item!();
    setElementProps(item, { value, disabled: off.includes(value) });
    const at = SIDE * (props.direction === 'rtl' ? 2 - i : i);
    if (vertical) box(item, 20, SIDE, 0, at);
    else box(item, SIDE, 20, at);
    root.append(item);
    return item;
  });
  const set = (next: Record<string, unknown>) =>
    setElementProps(root, { defaultValue: ['b'], ...props, ...next });
  set({});
  const changes: string[][] = [];
  root.addEventListener('valueChange', (event) =>
    changes.push([...(event as CustomEvent).detail.value])
  );
  document.body.append(root);
  await settle();
  const along = (at: number) => (props.direction === 'rtl' ? 3 * SIDE - at : at);
  const send = (type: string, at: number, target: EventTarget = items[Math.floor(at / SIDE)]!) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 7,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        clientX: vertical ? 10 : along(at),
        clientY: vertical ? along(at) : 10,
        detail: 1,
      })
    );
  const drag = async (from: number, ...way: number[]) => {
    send('pointerdown', from);
    for (const at of way) send('pointermove', at, root);
    await settle();
  };
  const drop = async (at: number) => {
    send('pointerup', at, root);
    send('click', at, root);
    await settle();
  };
  const mark = root.children[0] as HTMLElement & { getExposes(): any };
  return {
    root,
    items,
    mark,
    changes,
    drag,
    drop,
    send,
    set,
    value: () => root.getExposes().value.get(),
  };
}
afterEach(() => document.body.replaceChildren());

describe('Base Toggle Group drag of the selected mark', () => {
  it.each([{}, { direction: 'rtl' }, { orientation: 'vertical' }])(
    'takes the mark along and chooses the nearest item once, on release: %o',
    async (props) => {
      const g = await group(props);
      const offset = () => g.mark.getExposes().offset.get();
      const start = offset();
      await g.drag(60, 70, 76);
      expect(g.mark.getExposes().dragging.get()).toBe(true);
      expect(offset() - start).toBeCloseTo((100 * 16) / 120, 5);
      expect(g.changes).toEqual([]);
      await g.drop(76); // 0.4 of an item goes back
      expect([offset(), g.changes, g.value()]).toEqual([start, [], ['b']]);
      await g.drag(60, 70, 84);
      await g.drop(84); // 0.6 goes on
      expect(offset()).toBeCloseTo(200 / 3, 5);
      expect([g.changes, g.value()]).toEqual([[['c']], ['c']]);
      await g.drag(100, 60, -30);
      expect(offset()).toBe(0);
      await g.drop(-30);
      expect(g.changes).toEqual([['c'], ['a']]);
    }
  );

  it('goes back over a disabled item, on cancel and after a refusal', async () => {
    const g = await group({}, ['c']);
    const offset = () => g.mark.getExposes().offset.get();
    const start = offset();
    await g.drag(60, 70, 100);
    await g.drop(100);
    expect([offset(), g.changes]).toEqual([start, []]);
    await g.drag(60, 40, 20);
    expect(offset()).toBe(0);
    g.send('pointercancel', 20, g.root);
    await settle();
    expect([offset(), g.changes, g.mark.getExposes().dragging.get()]).toEqual([start, [], false]);
    g.set({ value: ['b'] });
    await settle();
    await g.drag(60, 40, 20);
    await g.drop(20);
    expect([offset(), g.changes, g.value()]).toEqual([start, [['a']], ['b']]);
  });

  it('takes no mark along when the owner chooses before the hand has moved', async () => {
    const g = await group({ value: ['b'] });
    await g.drag(60);
    g.set({ value: ['a'] });
    await settle();
    g.send('pointermove', 100, g.root);
    await settle();
    expect(g.mark.getExposes().dragging.get()).toBe(false);
    await g.drop(100);
    expect([g.mark.getExposes().offset.get(), g.changes]).toEqual([0, []]);
  });

  it('keeps a drag through a new render and drops it when the owner chooses', async () => {
    const g = await group({ value: ['b'] });
    await g.drag(60, 80);
    g.set({ value: ['b'] });
    await settle();
    expect(g.mark.getExposes().dragging.get()).toBe(true);
    g.set({ value: ['a'] });
    await settle();
    expect([g.mark.getExposes().dragging.get(), g.mark.getExposes().offset.get()]).toEqual([
      false,
      0,
    ]);
    await g.drop(100);
    expect(g.changes).toEqual([]);
  });

  it.each([
    [{ multiple: true }, 1],
    [{ disabled: true }, 1],
    [{ readOnly: true }, 1],
    [{}, 0],
  ] as const)('has no drag with %o and %i marks', async (props, marks) => {
    const g = await group(props, [], marks);
    await g.drag(60, 70, 100);
    if (marks) expect(g.mark.getExposes().dragging.get()).toBe(false);
    g.send('pointerup', 100, g.root);
    await settle();
    expect(g.changes).toEqual([]);
  });

  it('chooses another item only where it was pressed', async () => {
    const g = await group();
    await g.drag(100, 94);
    await g.drop(94);
    expect(g.changes).toEqual([['c']]);
    await g.drag(20, 60);
    await g.drop(60);
    expect(g.changes).toEqual([['c']]);
  });
});

it('empties a single group by a second tap unless it is told to keep one', async () => {
  const g = await group();
  g.items[1]!.click();
  expect(g.changes).toEqual([[]]);
  const kept = await group({ disallowEmptySelection: true });
  kept.items[1]!.click();
  expect([kept.changes, kept.value()]).toEqual([[], ['b']]);
  const several = await group({ disallowEmptySelection: true, multiple: true });
  several.items[1]!.click();
  expect(several.changes).toEqual([[]]);
});
