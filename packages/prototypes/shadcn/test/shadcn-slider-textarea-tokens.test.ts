import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { navigationMenuContent as baseNavigationMenuContent } from '@proto.ui/prototypes-base/navigation-menu';
import { fieldRoot } from '../src/field';
import {
  sliderRoot,
  sliderTrack,
  sliderThumb,
  sliderFieldThumb,
  sliderValuesRoot,
  sliderValuesTrack,
  sliderValuesThumb,
  sliderValuesIndicator,
} from '../src/slider';
import { autocompleteRoot, autocompleteTextarea, autocompleteTrigger } from '../src/autocomplete';
import { collapsibleRoot, collapsibleTrigger } from '../src/collapsible';
import {
  navigationMenuRoot,
  navigationMenuTrigger,
  navigationMenuItem,
  navigationMenuLink,
} from '../src/navigation-menu';
import { tableRoot, tableRow } from '../src/table';
import button from '../src/button';

for (const proto of [
  baseNavigationMenuContent,
  fieldRoot,
  sliderRoot,
  sliderTrack,
  sliderThumb,
  sliderFieldThumb,
  sliderValuesRoot,
  sliderValuesTrack,
  sliderValuesThumb,
  sliderValuesIndicator,
  autocompleteRoot,
  autocompleteTextarea,
  autocompleteTrigger,
  collapsibleRoot,
  collapsibleTrigger,
  navigationMenuRoot,
  navigationMenuTrigger,
  navigationMenuItem,
  navigationMenuLink,
  tableRoot,
  tableRow,
  button,
]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto);
}

const flush = async () => {
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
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

describe('Shadcn layout, cascade, reduced-motion, and interaction tokens', () => {
  it('gates horizontal left/top/flex-wrap tokens on orientation/direction for scalar sliders', async () => {
    const field = document.createElement(fieldRoot.name);
    const root = document.createElement(sliderRoot.name);
    const track = document.createElement(sliderTrack.name);
    const thumb = document.createElement(sliderThumb.name);
    const fieldThumb = document.createElement(sliderFieldThumb.name);
    track.append(thumb, fieldThumb);
    root.append(track);
    field.append(root);
    setElementProps(root, { orientation: 'horizontal', direction: 'ltr', defaultValue: 40 });
    document.body.append(field);
    await flush();

    // Active orientation emits only its own layout tokens, with no conflicting
    // horizontal/vertical plain tokens present at the same time.
    expect(tokens(root)).toContain('flex-wrap');
    expect(tokens(root)).toContain('w-full');
    expect(tokens(root)).not.toContain('flex-nowrap');
    expect(tokens(root)).not.toContain('w-auto');
    expect(root.getAttribute('data-orientation')).toBe('horizontal');

    // The 0.4 Thumb emits only its active plain layout tokens.
    expect(tokens(thumb)).toContain('top-1/2');
    expect(tokens(thumb)).toContain('left-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(thumb)).toContain('-translate-x-1/2');
    expect(tokens(thumb)).not.toContain('-translate-x/2');
    expect(tokens(thumb)).not.toContain('translate-x/2');
    expect(tokens(thumb)).not.toContain('left-1/2');
    expect(tokens(thumb)).not.toContain('top-auto');
    expect(tokens(thumb)).not.toContain('left-auto');
    expect(tokens(thumb)).not.toContain('data-[orientation=horizontal]:top-1/2');
    expect(tokens(thumb)).not.toContain(
      'data-[direction=ltr]:data-[orientation=horizontal]:left-[calc(var(--pui-display-percentage)*1%)]'
    );
    expect(tokens(thumb)).not.toContain('data-[orientation=vertical]:left-1/2');
    expect(tokens(thumb)).not.toContain('data-[orientation=vertical]:top-auto');
    expect(tokens(thumb)).not.toContain(
      'data-[direction=rtl]:data-[orientation=horizontal]:left-auto'
    );
    // The 0.3 Field Thumb keeps borrowed-state conditional tokens.
    expect(tokens(fieldThumb)).not.toContain('top-1/2');
    expect(tokens(fieldThumb)).not.toContain('left-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(fieldThumb)).toContain('data-[orientation=horizontal]:top-1/2');
    expect(tokens(fieldThumb)).toContain(
      'data-[direction=ltr]:data-[orientation=horizontal]:left-[calc(var(--pui-display-percentage)*1%)]'
    );
    expect(tokens(fieldThumb)).toContain('data-[orientation=vertical]:left-1/2');
    expect(tokens(fieldThumb)).toContain('data-[orientation=vertical]:top-auto');
    expect(tokens(fieldThumb)).toContain(
      'data-[direction=rtl]:data-[orientation=horizontal]:left-auto'
    );

    setElementProps(root, { orientation: 'vertical', direction: 'ltr', defaultValue: 40 });
    await flush();
    expect(tokens(root)).toContain('flex-nowrap');
    expect(tokens(root)).toContain('h-full');
    expect(tokens(root)).toContain('w-auto');
    expect(tokens(root)).not.toContain('flex-wrap');
    expect(tokens(root)).not.toContain('w-full');
    expect(root.getAttribute('data-orientation')).toBe('vertical');
    expect(thumb.getAttribute('data-orientation')).toBe('vertical');
    expect(fieldThumb.getAttribute('data-orientation')).toBe('vertical');
    expect(tokens(thumb)).toContain('bottom-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(thumb)).toContain('left-1/2');
    expect(tokens(thumb)).toContain('top-auto');
    expect(tokens(thumb)).toContain('translate-y-1/2');
    expect(tokens(thumb)).not.toContain('top-1/2');
    expect(tokens(thumb)).not.toContain('left-[calc(var(--pui-display-percentage)*1%)]');

    setElementProps(root, { orientation: 'horizontal', direction: 'rtl', defaultValue: 40 });
    await flush();
    expect(thumb.getAttribute('data-direction')).toBe('rtl');
    expect(fieldThumb.getAttribute('data-direction')).toBe('rtl');
    expect(tokens(thumb)).toContain('top-1/2');
    expect(tokens(thumb)).toContain('right-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(thumb)).toContain('left-auto');
    expect(tokens(thumb)).toContain('translate-x-1/2');
    expect(tokens(thumb)).not.toContain('-translate-x/2');
    expect(tokens(thumb)).not.toContain('translate-x/2');
    expect(tokens(thumb)).not.toContain('left-[calc(var(--pui-display-percentage)*1%)]');
    expect(tokens(thumb)).not.toContain('bottom-[calc(var(--pui-display-percentage)*1%)]');
  });

  it('gates horizontal left/top/flex-wrap tokens on orientation/direction for values sliders', async () => {
    const root = document.createElement(sliderValuesRoot.name);
    const track = document.createElement(sliderValuesTrack.name);
    const indicator = document.createElement(sliderValuesIndicator.name);
    const thumb = document.createElement(sliderValuesThumb.name);
    setElementProps(thumb, { index: 0 });
    track.append(indicator, thumb);
    root.append(track);
    setElementProps(root, { orientation: 'vertical', direction: 'ltr', defaultValue: [20, 80] });
    document.body.append(root);
    await flush();

    // values-root uses prop('orientation'), so flex-wrap / flex-nowrap toggle dynamically.
    expect(tokens(root)).toContain('flex-nowrap');
    expect(tokens(root)).not.toContain('flex-wrap');

    expect(tokens(thumb)).not.toContain('top-1/2');
    expect(tokens(thumb)).not.toContain('left-[calc(var(--pui-percentage)*1%)]');
    expect(tokens(thumb)).toContain('data-[orientation=horizontal]:top-1/2');
    expect(tokens(thumb)).toContain(
      'data-[direction=ltr]:data-[orientation=horizontal]:left-[calc(var(--pui-percentage)*1%)]'
    );
    expect(tokens(thumb)).toContain('data-[orientation=vertical]:left-1/2');
    expect(thumb.getAttribute('data-orientation')).toBe('vertical');

    expect(tokens(indicator)).not.toContain('top-1/2');
    expect(tokens(indicator)).not.toContain('left-[calc(var(--pui-start-percentage)*1%)]');
    expect(tokens(indicator)).toContain('data-[orientation=horizontal]:top-1/2');
    expect(tokens(indicator)).toContain(
      'data-[direction=ltr]:data-[orientation=horizontal]:left-[calc(var(--pui-start-percentage)*1%)]'
    );
    expect(tokens(indicator)).toContain('data-[orientation=vertical]:left-1/2');
    expect(indicator.getAttribute('data-orientation')).toBe('vertical');

    setElementProps(root, { orientation: 'horizontal', direction: 'rtl', defaultValue: [20, 80] });
    await flush();
    expect(tokens(root)).toContain('flex-wrap');
    expect(tokens(root)).not.toContain('flex-nowrap');
    expect(thumb.getAttribute('data-direction')).toBe('rtl');
    expect(indicator.getAttribute('data-direction')).toBe('rtl');
  });

  it('keeps h-auto and py-2 on shadcn-autocomplete-textarea after profile input rules', async () => {
    const root = document.createElement(autocompleteRoot.name);
    const textarea = document.createElement(autocompleteTextarea.name);
    root.append(textarea);
    setElementProps(textarea, { styleProfile: 'rhea' });
    document.body.append(root);
    await flush();

    const nativeTextarea = textarea.querySelector('textarea')!;
    expect(nativeTextarea).not.toBeNull();
    expect(tokens(nativeTextarea)).toContain('h-auto');
    expect(tokens(nativeTextarea)).toContain('min-h-16');
    expect(tokens(nativeTextarea)).toContain('py-2');
    expect(tokens(nativeTextarea)).not.toContain('h-8');
    expect(tokens(nativeTextarea)).not.toContain('h-9');
    expect(tokens(nativeTextarea)).not.toContain('py-1');

    setElementProps(textarea, { styleProfile: 'new-york-v4' });
    await flush();
    expect(tokens(nativeTextarea)).toContain('h-auto');
    expect(tokens(nativeTextarea)).toContain('py-2');
    expect(tokens(nativeTextarea)).not.toContain('h-9');
    expect(tokens(nativeTextarea)).not.toContain('py-1');
  });

  it('does not leak px-3/py-2 or sm padding onto plain or icon collapsible triggers', async () => {
    const root = document.createElement(collapsibleRoot.name);
    const trigger = document.createElement(collapsibleTrigger.name);
    root.append(trigger);
    document.body.append(root);
    await flush();

    expect(tokens(trigger)).toContain('px-3');
    expect(tokens(trigger)).toContain('py-2');

    setElementProps(trigger, { variant: 'plain', size: 'default' });
    await flush();
    expect(tokens(trigger)).toContain('p-0');
    expect(tokens(trigger)).not.toContain('px-3');
    expect(tokens(trigger)).not.toContain('py-2');

    setElementProps(trigger, { variant: 'plain', size: 'sm' });
    await flush();
    expect(tokens(trigger)).toContain('p-0');
    expect(tokens(trigger)).not.toContain('px-2.5');
    expect(tokens(trigger)).not.toContain('py-1.5');

    setElementProps(trigger, { variant: 'default', size: 'icon' });
    await flush();
    expect(tokens(trigger)).toContain('p-0');
    expect(tokens(trigger)).toContain('size-8');
    expect(tokens(trigger)).not.toContain('px-3');
    expect(tokens(trigger)).not.toContain('py-2');
  });

  it('clears local hover/pressed states when navigation-menu actions or autocomplete trigger become disabled', async () => {
    const navRoot = document.createElement(navigationMenuRoot.name);
    const navTrigger = document.createElement(navigationMenuTrigger.name);
    const navContent = document.createElement(baseNavigationMenuContent.name);
    const navLink = document.createElement(navigationMenuLink.name);
    const navItem = document.createElement(navigationMenuItem.name);
    setElementProps(navRoot, { value: 'docs' });
    setElementProps(navTrigger, { styleProfile: 'rhea', value: 'docs' });
    setElementProps(navContent, { value: 'docs' });
    setElementProps(navLink, { styleProfile: 'rhea', href: '#docs' });
    setElementProps(navItem, { styleProfile: 'rhea', value: 'intro' });
    navContent.append(navLink, navItem);
    navRoot.append(navTrigger, navContent);
    document.body.append(navRoot);
    await flush();

    const anchor = navLink.querySelector('a')!;
    expect(anchor).not.toBeNull();

    for (const [part, paintTarget] of [
      [navTrigger, navTrigger],
      [navLink, anchor],
      [navItem, navItem],
    ] as const) {
      part.dispatchEvent(new PointerEvent('pointerenter'));
      await flush();
      expect(tokens(paintTarget)).toContain('bg-muted');

      setElementProps(part, {
        styleProfile: 'rhea',
        ...(part === navTrigger
          ? { value: 'docs' }
          : part === navLink
            ? { href: '#docs' }
            : { value: 'intro' }),
        disabled: true,
      });
      await flush();
      setElementProps(part, {
        styleProfile: 'rhea',
        ...(part === navTrigger
          ? { value: 'docs' }
          : part === navLink
            ? { href: '#docs' }
            : { value: 'intro' }),
        disabled: false,
      });
      await flush();
      expect(tokens(paintTarget)).not.toContain('bg-muted');
    }

    const acRoot = document.createElement(autocompleteRoot.name);
    const acTrigger = document.createElement(autocompleteTrigger.name);
    acRoot.append(acTrigger);
    document.body.append(acRoot);
    await flush();

    acTrigger.dispatchEvent(new PointerEvent('pointerenter'));
    acTrigger.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
    await flush();
    expect(tokens(acTrigger)).toContain('bg-accent/80');

    setElementProps(acTrigger, { disabled: true });
    await flush();
    setElementProps(acTrigger, { disabled: false });
    await flush();
    expect(tokens(acTrigger)).not.toContain('bg-accent');
    expect(tokens(acTrigger)).not.toContain('bg-accent/80');
  });

  it('applies transition-none under preference.reducedMotion on table-row and new-york-v4 button', async () => {
    setReducedMotion(true);

    const table = document.createElement(tableRoot.name);
    const row = document.createElement(tableRow.name);
    table.append(row);
    const btn = document.createElement(button.name);
    setElementProps(btn, { styleProfile: 'new-york' });
    document.body.append(table, btn);
    await flush();

    expect(tokens(row)).toContain('transition-none');
    expect(tokens(row)).not.toContain('transition-colors');

    expect(tokens(btn)).toContain('transition-none');
    expect(tokens(btn)).not.toContain('transition-all');
  });
});
