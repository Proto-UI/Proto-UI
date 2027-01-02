import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as part from '../src/carousel';

for (const prototype of [
  part.carouselRoot,
  part.carouselViewport,
  part.carouselSlide,
  part.carouselPrevious,
  part.carouselNext,
]) {
  if (!customElements.get(prototype.name)) AdaptToWebComponent(prototype);
}

async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

const tokens = (node: HTMLElement) => (node.getAttribute('data-pui-style') ?? '').split(/\s+/);

it.each(['horizontal', 'vertical', 'rtl'] as const)(
  'preserves the single composed scrolling surface and live slide presentation in %s',
  async (mode) => {
    const vertical = mode === 'vertical';
    const root = document.createElement(part.carouselRoot.name) as any;
    const viewport = document.createElement(part.carouselViewport.name) as any;
    const previous = document.createElement(part.carouselPrevious.name) as any;
    const next = document.createElement(part.carouselNext.name) as any;
    const slides = Array.from({ length: 5 }, (_, i) => {
      const el = document.createElement(part.carouselSlide.name) as any;
      setElementProps(el, { index: i });
      el.textContent = 'Slide ' + (i + 1);
      return el;
    });
    setElementProps(root, {
      orientation: vertical ? 'vertical' : 'horizontal',
      direction: mode === 'rtl' ? 'rtl' : 'ltr',
    });
    Object.defineProperties(viewport, {
      clientWidth: { configurable: true, value: 300 },
      clientHeight: { configurable: true, value: 300 },
      scrollWidth: { configurable: true, value: vertical ? 300 : 1500 },
      scrollHeight: { configurable: true, value: vertical ? 1500 : 300 },
      scrollLeft: { configurable: true, value: 0, writable: true },
      scrollTop: { configurable: true, value: 0, writable: true },
    });
    viewport.getBoundingClientRect = () => new DOMRect(0, 0, 300, 300);
    viewport.style.cssText = 'box-sizing:border-box;width:300px;height:300px';
    if (mode === 'rtl') viewport.style.direction = 'rtl';
    viewport.append(...slides);
    root.append(viewport, previous, next);
    document.body.append(root);
    await flush();
    window.dispatchEvent(new Event('resize'));
    await flush();

    // Native scroll remains on exactly the active axis, but its system
    // indicator is absent. Slide padding follows the authored context.
    expect(viewport.style.scrollbarWidth).toBe('none');
    expect(vertical ? viewport.style.overflowY : viewport.style.overflowX).toBe('auto');
    expect(vertical ? viewport.style.overflowX : viewport.style.overflowY).toBe('hidden');
    expect(tokens(slides[0])).toContain(vertical ? 'py-2' : 'px-2');
    expect(tokens(slides[0])).not.toContain(vertical ? 'px-2' : 'py-2');

    const changes: number[] = [];
    root.addEventListener('indexChange', (event: CustomEvent) => changes.push(event.detail.index));
    const start = mode === 'rtl' ? 50 : 250;
    const end = mode === 'rtl' ? 250 : 50;
    const pointer = (type: string, at: number) =>
      new PointerEvent(type, {
        pointerId: 21,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        bubbles: true,
        cancelable: true,
        clientX: vertical ? 150 : at,
        clientY: vertical ? at : 150,
      });
    viewport.dispatchEvent(pointer('pointerdown', start));
    viewport.dispatchEvent(pointer('pointermove', start + (mode === 'rtl' ? 20 : -20)));
    viewport.dispatchEvent(pointer('pointermove', end));
    await flush();
    expect(viewport.getExposes().dragging.get()).toBe(true);
    expect(root.getExposes().index.get()).toBe(0);
    expect(changes).toEqual([]);
    viewport.dispatchEvent(pointer('pointerup', end));
    await flush();
    expect(root.getExposes().index.get()).toBe(1);
    expect(vertical ? viewport.scrollTop : viewport.scrollLeft).toBe(mode === 'rtl' ? -300 : 300);
    expect(changes).toEqual([1]);
    expect(slides[1].getExposes().current.get()).toBe(true);
    expect(slides[1].getExposes().hidden.get()).toBe(false);
    expect(slides[1].textContent).toContain('Slide 2');
  }
);
