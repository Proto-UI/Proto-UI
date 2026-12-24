import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  BrutalistTooltipRoot as tooltipRoot,
  BrutalistTooltipContent as tooltipContent,
} from '../src/tooltip';
import {
  accordionRoot,
  accordionItem,
  accordionHeading,
  accordionTrigger,
  accordionContent,
} from '../src/accordion';
import { commandRoot, commandContent, commandItem } from '../src/command';
import { calendarRoot, calendarPrevious, calendarNext } from '../src/calendar';
import { dropdownRoot, dropdownContent, dropdownSub, dropdownSubContent } from '../src/dropdown';
import { selectRoot, selectContent } from '../src/select';
import {
  alertDialogRoot,
  alertDialogMask,
  alertDialogContent,
  alertDialogDescription,
} from '../src/alert-dialog';
import { dialogRoot, dialogMask, dialogContent } from '../src/dialog';
import { hoverCardRoot, hoverCardContent } from '../src/hover-card';

for (const proto of [
  tooltipRoot,
  tooltipContent,
  accordionRoot,
  accordionItem,
  accordionHeading,
  accordionTrigger,
  accordionContent,
  commandRoot,
  commandContent,
  commandItem,
  calendarRoot,
  calendarPrevious,
  calendarNext,
  dropdownRoot,
  dropdownContent,
  dropdownSub,
  dropdownSubContent,
  selectRoot,
  selectContent,
  alertDialogRoot,
  alertDialogMask,
  alertDialogContent,
  alertDialogDescription,
  dialogRoot,
  dialogMask,
  dialogContent,
  hoverCardRoot,
  hoverCardContent,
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
      matches: reduce
        ? query === '(prefers-reduced-motion: reduce)'
        : query === '(prefers-reduced-motion: no-preference)',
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

  it('suppresses dropdown, submenu, select, and alert-dialog overlay animations under preference.reducedMotion=reduce', async () => {
    setReducedMotion(true);

    const ddRoot = document.createElement(dropdownRoot.name);
    setElementProps(ddRoot, { defaultOpen: true });
    const ddContent = document.createElement(dropdownContent.name);
    setElementProps(ddContent, { side: 'bottom' });
    const ddSub = document.createElement(dropdownSub.name);
    setElementProps(ddSub, { defaultOpen: true });
    const ddSubContent = document.createElement(dropdownSubContent.name);
    ddSub.append(ddSubContent);
    ddContent.append(ddSub);
    ddRoot.append(ddContent);

    const selRoot = document.createElement(selectRoot.name);
    setElementProps(selRoot, { defaultOpen: true });
    const selContent = document.createElement(selectContent.name);
    setElementProps(selContent, { side: 'top' });
    selRoot.append(selContent);

    const adRoot = document.createElement(alertDialogRoot.name);
    setElementProps(adRoot, { defaultOpen: true });
    const adMask = document.createElement(alertDialogMask.name);
    const adContent = document.createElement(alertDialogContent.name);
    const adDesc = document.createElement(alertDialogDescription.name);
    adDesc.textContent = 'Confirm action';
    adContent.append(adDesc);
    adRoot.append(adMask, adContent);

    document.body.append(ddRoot, selRoot, adRoot);
    await flush();

    for (const el of [ddContent, ddSubContent, selContent, adContent, adMask]) {
      const t = tokens(el);
      expect(t).toContain('animate-none');
      expect(t).toContain('transition-none');
      expect(t.some((tok) => tok.includes('animate-in'))).toBe(false);
      expect(t.some((tok) => tok.includes('animate-out'))).toBe(false);
      expect(t.some((tok) => tok.includes('zoom-in-95'))).toBe(false);
      expect(t.some((tok) => tok.includes('slide-in-from-'))).toBe(false);
    }

    // Control check: under no-preference, animations remain active.
    document.body.replaceChildren();
    await flush();
    setReducedMotion(false);

    const ddRootAnim = document.createElement(dropdownRoot.name);
    setElementProps(ddRootAnim, { defaultOpen: true });
    const ddContentAnim = document.createElement(dropdownContent.name);
    setElementProps(ddContentAnim, { side: 'bottom' });
    ddRootAnim.append(ddContentAnim);
    document.body.append(ddRootAnim);
    await flush();

    const animTokens = tokens(ddContentAnim);
    expect(animTokens).toContain('animate-in');
    expect(animTokens).toContain('slide-in-from-top-2');
    expect(animTokens).not.toContain('animate-none');
  });

  it('suppresses dialog and hover-card animations and durations under preference.reducedMotion=reduce', async () => {
    setReducedMotion(true);

    const dRoot = document.createElement(dialogRoot.name);
    setElementProps(dRoot, { defaultOpen: true });
    const dMask = document.createElement(dialogMask.name);
    const dContent = document.createElement(dialogContent.name);
    dRoot.append(dMask, dContent);

    const hcRoot = document.createElement(hoverCardRoot.name);
    setElementProps(hcRoot, { defaultOpen: true });
    const hcContent = document.createElement(hoverCardContent.name);
    setElementProps(hcContent, { side: 'bottom' });
    hcRoot.append(hcContent);

    document.body.append(dRoot, hcRoot);
    await flush();

    for (const el of [dMask, dContent, hcContent]) {
      const t = tokens(el);
      expect(t).toContain('animate-none');
      expect(t).toContain('transition-none');
      expect(t.some((tok) => tok.includes('animate-in'))).toBe(false);
      expect(t.some((tok) => tok.includes('animate-out'))).toBe(false);
      expect(t.some((tok) => tok.includes('zoom-in-95'))).toBe(false);
      expect(t.some((tok) => tok.includes('slide-in-from-'))).toBe(false);
      expect(t.some((tok) => tok.includes('duration-200'))).toBe(false);
      expect(t.some((tok) => tok.includes('transition-opacity'))).toBe(false);
    }

    // Control check: under no-preference, dialog and hover-card motion tokens remain active.
    document.body.replaceChildren();
    await flush();
    setReducedMotion(false);

    const dRootAnim = document.createElement(dialogRoot.name);
    setElementProps(dRootAnim, { defaultOpen: true });
    const dMaskAnim = document.createElement(dialogMask.name);
    const dContentAnim = document.createElement(dialogContent.name);
    dRootAnim.append(dMaskAnim, dContentAnim);

    const hcRootAnim = document.createElement(hoverCardRoot.name);
    setElementProps(hcRootAnim, { defaultOpen: true });
    const hcContentAnim = document.createElement(hoverCardContent.name);
    setElementProps(hcContentAnim, { side: 'bottom' });
    hcRootAnim.append(hcContentAnim);

    document.body.append(dRootAnim, hcRootAnim);
    await flush();

    expect(tokens(dMaskAnim)).toContain('animate-in');
    expect(tokens(dMaskAnim)).not.toContain('animate-none');
    expect(tokens(dContentAnim)).toContain('animate-in');
    expect(tokens(dContentAnim)).toContain('transition-opacity');
    expect(tokens(dContentAnim)).toContain('duration-200');
    expect(tokens(dContentAnim)).not.toContain('animate-none');
    expect(tokens(hcContentAnim)).toContain('animate-in');
    expect(tokens(hcContentAnim)).toContain('duration-200');
    expect(tokens(hcContentAnim)).toContain('slide-in-from-top-2');
    expect(tokens(hcContentAnim)).not.toContain('animate-none');
  });

  it('animates brutalist accordion chevron rotation and content presence cleanly while respecting reduced motion', async () => {
    setReducedMotion(false);
    const accRoot = document.createElement(accordionRoot.name);
    const accItem = document.createElement(accordionItem.name);
    setElementProps(accItem, { value: 'a' });
    const accHeading = document.createElement(accordionHeading.name);
    const accTrigger = document.createElement(accordionTrigger.name);
    accTrigger.textContent = 'Section A';
    const accContent = document.createElement(accordionContent.name);
    accContent.textContent = 'Details';
    accHeading.append(accTrigger);
    accItem.append(accHeading, accContent);
    accRoot.append(accItem);
    document.body.append(accRoot);
    await flush();

    const chevronSpan = accTrigger.querySelector('span')!;
    expect(chevronSpan).not.toBeNull();
    expect(tokens(chevronSpan)).toContain('transition-transform');
    expect(tokens(chevronSpan)).toContain('motion-reduce:transition-none');
    expect(tokens(chevronSpan)).toContain('rotate-0');

    // Opening rotates the chevron smoothly and mounts the inner padded wrapper.
    accTrigger.click();
    await flush();
    expect(tokens(accTrigger.querySelector('span')!)).toContain('rotate-180');

    // Inner wrapper carries border-t-2 and padding so blockSize: 0 collapses cleanly without snap.
    const innerWrapper = accContent.firstElementChild as HTMLElement | null;
    expect(innerWrapper).not.toBeNull();
    expect(tokens(innerWrapper!)).toContain('border-t-2');
    expect(tokens(innerWrapper!)).toContain('p-4');
    expect(tokens(accContent)).not.toContain('p-4');
  });

  it('uses concentric radii, inset list padding, and reduced-motion-safe highlight motion on brutalist command', async () => {
    setReducedMotion(false);
    const root = document.createElement(commandRoot.name);
    const content = document.createElement(commandContent.name);
    const itemA = document.createElement(commandItem.name);
    const itemB = document.createElement(commandItem.name);
    setElementProps(root, { defaultActiveValue: 'a' });
    setElementProps(itemA, { value: 'a', textValue: 'Alpha' });
    setElementProps(itemB, { value: 'b', textValue: 'Beta' });
    content.append(itemA, itemB);
    root.append(content);
    document.body.append(root);
    await flush();

    expect(tokens(root)).toContain('rounded-base');
    expect(tokens(root)).toContain('bg-secondary-background');
    expect(tokens(content)).toContain('p-1.5');
    expect(tokens(itemA)).toContain('rounded-sm');
    expect(itemA.hasAttribute('data-active')).toBe(true);
    expect(tokens(itemA)).toContain('data-[active]:not-[data-disabled]:bg-main');
    expect(tokens(itemA)).toContain('data-[active]:not-[data-disabled]:border-black');
    expect(tokens(itemA)).toContain('data-[active]:not-[data-disabled]:shadow-[2px_2px_0_0_#000]');
    expect(tokens(itemA)).toContain('duration-150');
    expect(tokens(itemA)).not.toContain('transition-none');
    expect(tokens(itemB)).toContain('rounded-sm');
    expect(tokens(itemB)).toContain('transition-none');
  });
});
