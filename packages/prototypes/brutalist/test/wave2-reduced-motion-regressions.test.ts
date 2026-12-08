import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  BrutalistTooltipRoot as tooltipRoot,
  BrutalistTooltipContent as tooltipContent,
} from '../src/tooltip';
import { accordionRoot, accordionItem, accordionHeading, accordionTrigger } from '../src/accordion';
import { calendarRoot, calendarPrevious, calendarNext } from '../src/calendar';

for (const proto of [
  tooltipRoot,
  tooltipContent,
  accordionRoot,
  accordionItem,
  accordionHeading,
  accordionTrigger,
  calendarRoot,
  calendarPrevious,
  calendarNext,
]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto);
}

const flush = async () => {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
};
const tokens = (el: HTMLElement) =>
  (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);

const originalMatchMedia = window.matchMedia;

function setReducedMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reduce && query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    }),
  });
}

afterEach(async () => {
  document.body.replaceChildren();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
  await flush();
});

describe('brutalist wave-2 reduced-motion regressions', () => {
  it('suppresses tooltip animations and accordion/calendar press translate-y-px under preference.reducedMotion=reduce', async () => {
    setReducedMotion(true);

    const ttRoot = document.createElement(tooltipRoot.name);
    setElementProps(ttRoot, { open: true });
    const ttContent = document.createElement(tooltipContent.name);
    ttRoot.append(ttContent);

    const accRoot = document.createElement(accordionRoot.name);
    const accItem = document.createElement(accordionItem.name);
    setElementProps(accItem, { value: 'a' });
    const accHeading = document.createElement(accordionHeading.name);
    const accTrigger = document.createElement(accordionTrigger.name);
    accHeading.append(accTrigger);
    accItem.append(accHeading);
    accRoot.append(accItem);

    const calRoot = document.createElement(calendarRoot.name);
    const calPrev = document.createElement(calendarPrevious.name);
    const calNext = document.createElement(calendarNext.name);
    calRoot.append(calPrev, calNext);

    document.body.append(ttRoot, accRoot, calRoot);
    await flush();

    expect(tokens(ttContent)).toContain('animate-none');
    expect(tokens(ttContent)).toContain('transition-none');
    expect(tokens(ttContent)).not.toContain('animate-in');
    expect(tokens(ttContent)).not.toContain('data-[open]:animate-in');
    expect(tokens(ttContent)).not.toContain('animate-out');
    expect(tokens(ttContent)).not.toContain('duration-150');

    for (const control of [accTrigger, calPrev, calNext]) {
      control.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
    }
    await flush();

    // Preserves non-motion press paint while omitting translate-y-px.
    expect(accTrigger.hasAttribute('data-pressed')).toBe(true);
    expect(tokens(accTrigger).some((t) => t.endsWith('shadow-[inset_0_0_0_2px_#000]'))).toBe(true);
    expect(tokens(accTrigger).some((t) => t.endsWith('translate-y-px'))).toBe(false);
    expect(calPrev.hasAttribute('data-pressed')).toBe(true);
    expect(tokens(calPrev).some((t) => t.endsWith('bg-main'))).toBe(true);
    expect(tokens(calPrev).some((t) => t.endsWith('translate-y-px'))).toBe(false);
    expect(calNext.hasAttribute('data-pressed')).toBe(true);
    expect(tokens(calNext).some((t) => t.endsWith('bg-main'))).toBe(true);
    expect(tokens(calNext).some((t) => t.endsWith('translate-y-px'))).toBe(false);
  });
});
