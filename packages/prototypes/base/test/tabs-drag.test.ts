import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { tabsIndicator, tabsList, tabsRoot, tabsTrigger } from '../src/tabs';

const [Root, List, Trigger, Mark] = [tabsRoot, tabsList, tabsTrigger, tabsIndicator].map(
  (prototype) => AdaptToWebComponent(prototype as never)
);
type Part = HTMLElement & { getExposes(): any };
const settle = () => new Promise((done) => setTimeout(done, 5));
const SIDE = 40;

/** Three tabs of 40 px in a row or a column. Host geometry is synthetic; the runtime is real. */
async function tabs(props: Record<string, unknown> = {}, off: string[] = [], inList = {}) {
  const [root, list, mark] = [new Root!(), new List!(), new Mark!()] as Part[];
  const { direction, ...own } = props;
  const vertical = props.orientation === 'vertical';
  const box = (el: HTMLElement, w: number, h: number, x = 0, y = 0) => {
    el.style.cssText = `box-sizing:border-box;width:${w}px;height:${h}px;border:0;padding:0`;
    el.getBoundingClientRect = () => new DOMRect(x, y, w, h);
    Object.defineProperty(el, 'offsetWidth', { value: w });
    Object.defineProperty(el, 'offsetHeight', { value: h });
  };
  box(list!, vertical ? 20 : 3 * SIDE, vertical ? 3 * SIDE : 20);
  box(mark!, vertical ? 20 : SIDE, vertical ? SIDE : 20);
  list!.append(mark!);
  const triggers = ['a', 'b', 'c'].map((value, i) => {
    const trigger = new Trigger!() as Part;
    setElementProps(trigger, { value, disabled: off.includes(value) });
    const at = SIDE * (direction === 'rtl' ? 2 - i : i);
    if (vertical) box(trigger, 20, SIDE, 0, at);
    else box(trigger, SIDE, 20, at);
    list!.append(trigger);
    return trigger;
  });
  setElementProps(list!, { draggable: true, direction, ...inList });
  setElementProps(root!, { defaultValue: 'b', ...own });
  const changes: string[] = [];
  root!.addEventListener('valueChange', (event) =>
    changes.push((event as CustomEvent).detail.value)
  );
  root!.append(list!);
  document.body.append(root!);
  await settle();
  const along = (at: number) => (direction === 'rtl' ? 3 * SIDE - at : at);
  const send = async (
    type: string,
    at: number,
    target: EventTarget = triggers[Math.floor(at / SIDE)]!
  ) => {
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
    if (type === 'pointerdown') triggers[Math.floor(at / SIDE)]!.focus();
    await settle();
  };
  return {
    root: root!,
    triggers,
    changes,
    send,
    value: () => root!.getExposes().value.get(),
    /** Which trigger the mark is at, in parts of one. */
    at: () => (mark!.getExposes().offset.get() * 3) / 100,
    dragging: () => mark!.getExposes().dragging.get(),
  };
}

describe('Tabs, held drag', () => {
  afterEach(() => document.body.replaceChildren());

  it.each([
    ['row', {}],
    ['row from the right', { direction: 'rtl' }],
    ['column', { orientation: 'vertical' }],
    ['manual activation', { activationMode: 'manual' }],
  ])('takes the mark along and selects once on release: %s', async (_name, props) => {
    const t = await tabs(props);
    await t.send('pointerdown', 20);
    expect([t.at(), t.changes]).toEqual([0, []]);
    await t.send('pointermove', 40, t.root);
    await t.send('pointermove', 80, t.root);
    expect(t.dragging()).toBe(true);
    expect(t.at()).toBeCloseTo(1.5);
    expect(t.changes).toEqual([]);
    await t.send('pointermove', 96, t.root);
    await t.send('pointerup', 96, t.root);
    expect([t.dragging(), t.at(), t.value(), t.changes]).toEqual([false, 2, 'c', ['c']]);
  });

  it('goes to a pressed trigger and selects it on release', async () => {
    const t = await tabs();
    await t.send('pointerdown', 100);
    expect([t.at(), t.value(), t.changes]).toEqual([2, 'b', []]);
    await t.send('pointerup', 100);
    await t.send('click', 100);
    expect([t.at(), t.value(), t.changes]).toEqual([2, 'c', ['c']]);
  });

  it('goes back after cancel, over a disabled trigger, and where the owner refuses', async () => {
    const cancelled = await tabs();
    await cancelled.send('pointerdown', 60);
    await cancelled.send('pointermove', 100, cancelled.root);
    await cancelled.send('pointercancel', 100, cancelled.root);
    expect([cancelled.at(), cancelled.changes]).toEqual([1, []]);

    const disabled = await tabs({}, ['c']);
    await disabled.send('pointerdown', 60);
    await disabled.send('pointermove', 100, disabled.root);
    await disabled.send('pointerup', 100, disabled.root);
    expect([disabled.at(), disabled.changes]).toEqual([1, []]);

    const owned = await tabs({ value: 'b' });
    await owned.send('pointerdown', 60);
    await owned.send('pointermove', 100, owned.root);
    await owned.send('pointerup', 100, owned.root);
    expect([owned.at(), owned.value(), owned.changes]).toEqual([1, 'b', ['c']]);
  });

  it('gives the mark back when a trigger goes away under the hand', async () => {
    const t = await tabs();
    await t.send('pointerdown', 60);
    await t.send('pointermove', 100, t.root);
    t.triggers[0]!.remove();
    await settle();
    expect(t.dragging()).toBe(false);
    await t.send('pointerup', 100, t.root);
    expect([t.value(), t.changes]).toEqual(['b', []]);
  });

  it('ends the hold when the owner chooses before the hand has moved', async () => {
    const t = await tabs({ value: 'b' });
    await t.send('pointerdown', 60);
    setElementProps(t.root, { value: 'a' });
    await settle();
    await t.send('pointermove', 100, t.root);
    expect([t.dragging(), t.at()]).toEqual([false, 0]);
    await t.send('pointerup', 100, t.root);
    expect([t.at(), t.changes]).toEqual([0, []]);
    // The next press begins anew.
    await t.send('pointerdown', 60);
    await t.send('pointermove', 100, t.root);
    await t.send('pointerup', 100, t.root);
    expect(t.changes).toEqual(['c']);
  });

  it('has no drag unless the list asks for it', async () => {
    const t = await tabs({}, [], { draggable: undefined });
    await t.send('pointerdown', 60);
    await t.send('pointermove', 100, t.root);
    expect([t.dragging(), t.at()]).toEqual([false, 1]);
    await t.send('pointerup', 100, t.root);
    expect(t.changes).toEqual([]);
  });

  it('selects on press as before where the list is not draggable', async () => {
    const t = await tabs({}, [], { draggable: undefined });
    await t.send('pointerdown', 100);
    expect([t.at(), t.value(), t.changes]).toEqual([2, 'c', ['c']]);
    await t.send('pointerup', 100);
    await t.send('click', 100);
    expect(t.changes).toEqual(['c']);
  });
});
