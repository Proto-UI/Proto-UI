import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { styleScope } from '../src/style-scope';
import { dialogRoot, dialogContent, dialogCloseIcon } from '../src/dialog';
import { alertDialogRoot, alertDialogContent, alertDialogDescription } from '../src/alert-dialog';
import { hoverCardRoot, hoverCardContent } from '../src/hover-card';
import { popoverRoot, popoverContent } from '../src/popover';
import { toastViewport, toastRoot } from '../src/toast';
import { datePickerRoot, datePickerContent } from '../src/date-picker';
import { dropdownRoot, dropdownContent } from '../src/dropdown';
import {
  navigationMenuRoot,
  navigationMenuTrigger,
  navigationMenuLink,
  navigationMenuContent,
} from '../src/navigation-menu';
import { comboboxRoot, comboboxInput, comboboxContent } from '../src/combobox';
import { autocompleteRoot, autocompleteInput } from '../src/autocomplete';
import { commandDialogContent } from '../src/command';
import { toolbarRoot, toolbarButton } from '../src/toolbar';
import { collapsibleRoot, collapsibleContent } from '../src/collapsible';
import {
  shadcnTooltipRoot as tooltipRoot,
  shadcnTooltipContent as tooltipContent,
} from '../src/tooltip';
import { surfaceRoot } from '../src/surface';
import { treeRoot, treeItem, treeToggle } from '../src/tree';
import { calendarRoot, calendarPrevious } from '../src/calendar';
import { numberFieldRoot, numberFieldIncrement } from '../src/number-field';

for (const proto of [
  styleScope,
  dialogRoot,
  dialogContent,
  dialogCloseIcon,
  alertDialogRoot,
  alertDialogContent,
  alertDialogDescription,
  hoverCardRoot,
  hoverCardContent,
  popoverRoot,
  popoverContent,
  toastViewport,
  toastRoot,
  datePickerRoot,
  datePickerContent,
  dropdownRoot,
  dropdownContent,
  navigationMenuRoot,
  navigationMenuTrigger,
  navigationMenuLink,
  navigationMenuContent,
  comboboxRoot,
  comboboxInput,
  comboboxContent,
  autocompleteRoot,
  autocompleteInput,
  commandDialogContent,
  toolbarRoot,
  toolbarButton,
  collapsibleRoot,
  collapsibleContent,
  tooltipRoot,
  tooltipContent,
  surfaceRoot,
  treeRoot,
  treeItem,
  treeToggle,
  calendarRoot,
  calendarPrevious,
  numberFieldRoot,
  numberFieldIncrement,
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

function setColorScheme(mode: 'light' | 'dark') {
  document.documentElement.classList.remove('light', 'dark');
  document.documentElement.classList.add(mode);
}

afterEach(async () => {
  document.body.replaceChildren();
  document.documentElement.classList.remove('light', 'dark');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
  await flush();
});

describe('shadcn wave-2 dark overlay rings, destructive/invalid focus rings, and reduced-motion regressions', () => {
  it('swaps ring-foreground/5 for ring-foreground/10 in dark mode across all 10 Shadcn overlays', async () => {
    setColorScheme('light');
    const scope = document.createElement(styleScope.name);
    setElementProps(scope, { styleProfile: 'rhea' });

    const dRoot = document.createElement(dialogRoot.name);
    setElementProps(dRoot, { open: true });
    const dContent = document.createElement(dialogContent.name);
    dRoot.append(dContent);

    const adRoot = document.createElement(alertDialogRoot.name);
    setElementProps(adRoot, { open: true });
    const adContent = document.createElement(alertDialogContent.name);
    const adDesc = document.createElement(alertDialogDescription.name);
    adDesc.textContent = 'Confirm action';
    adContent.append(adDesc);
    adRoot.append(adContent);

    const hcRoot = document.createElement(hoverCardRoot.name);
    setElementProps(hcRoot, { open: true });
    const hcContent = document.createElement(hoverCardContent.name);
    hcRoot.append(hcContent);

    const pRoot = document.createElement(popoverRoot.name);
    setElementProps(pRoot, { open: true });
    const pContent = document.createElement(popoverContent.name);
    pRoot.append(pContent);

    const tViewport = document.createElement(toastViewport.name);
    const tRoot = document.createElement(toastRoot.name);
    setElementProps(tRoot, { open: true });
    tViewport.append(tRoot);

    const dpRoot = document.createElement(datePickerRoot.name);
    setElementProps(dpRoot, { open: true });
    const dpContent = document.createElement(datePickerContent.name);
    dpRoot.append(dpContent);

    const ddRoot = document.createElement(dropdownRoot.name);
    setElementProps(ddRoot, { open: true });
    const ddContent = document.createElement(dropdownContent.name);
    ddRoot.append(ddContent);

    const navRoot = document.createElement(navigationMenuRoot.name);
    setElementProps(navRoot, { value: 'docs' });
    const navContent = document.createElement(navigationMenuContent.name);
    setElementProps(navContent, { value: 'docs' });
    navRoot.append(navContent);

    const cbRoot = document.createElement(comboboxRoot.name);
    setElementProps(cbRoot, { open: true });
    const cbContent = document.createElement(comboboxContent.name);
    cbRoot.append(cbContent);

    const cmdDialogRoot = document.createElement(dialogRoot.name);
    setElementProps(cmdDialogRoot, { open: true });
    const cmdDialog = document.createElement(commandDialogContent.name);
    setElementProps(cmdDialog, { enterDuration: 100, leaveDuration: 100 });
    cmdDialogRoot.append(cmdDialog);

    scope.append(
      dRoot,
      adRoot,
      hcRoot,
      pRoot,
      tViewport,
      dpRoot,
      ddRoot,
      navRoot,
      cbRoot,
      cmdDialogRoot
    );
    document.body.append(scope);
    await flush();

    const surfaces = [
      ['dialog', dContent],
      ['alert-dialog', adContent],
      ['hover-card', hcContent],
      ['popover', pContent],
      ['toast', tRoot],
      ['date-picker', dpContent],
      ['dropdown', ddContent],
      ['navigation-menu', navContent],
      ['combobox', cbContent],
      ['command-dialog', cmdDialog],
    ] as const;

    for (const [label, el] of surfaces) {
      expect(tokens(el), `${label} light`).toContain('ring-foreground/5');
      expect(tokens(el), `${label} light`).not.toContain('ring-foreground/10');
    }

    setColorScheme('dark');
    await vi.waitFor(() => {
      for (const [label, el] of surfaces) {
        expect(tokens(el), `${label} dark`).toContain('ring-foreground/10');
        expect(tokens(el), `${label} dark`).not.toContain('ring-foreground/5');
      }
    });

    // Also verify maia dark upgrade on dropdown & navigation-menu.
    setElementProps(scope, { styleProfile: 'maia' });
    await flush();
    for (const [label, el] of [
      ['dropdown maia', ddContent],
      ['navigation-menu maia', navContent],
    ] as const) {
      expect(tokens(el), label).toContain('ring-foreground/10');
      expect(tokens(el), label).not.toContain('ring-foreground/5');
    }
  });

  it('excludes neutral ring-ring/* from destructive toolbar buttons and invalid search inputs', async () => {
    setColorScheme('light');
    const tbRoot = document.createElement(toolbarRoot.name);
    const tbBtn = document.createElement(toolbarButton.name);
    setElementProps(tbBtn, { styleProfile: 'rhea', variant: 'destructive' });
    tbRoot.append(tbBtn);

    const cbRoot = document.createElement(comboboxRoot.name);
    const cbInput = document.createElement(comboboxInput.name);
    setElementProps(cbInput, { styleProfile: 'rhea', invalid: true });
    cbRoot.append(cbInput);

    const acRoot = document.createElement(autocompleteRoot.name);
    const acInput = document.createElement(autocompleteInput.name);
    setElementProps(acInput, { styleProfile: 'vega', invalid: true });
    acRoot.append(acInput);

    document.body.append(tbRoot, cbRoot, acRoot);
    await flush();

    // Trigger focus-visible on toolbar button.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    tbBtn.focus();
    await flush();
    expect(tokens(tbBtn)).toContain('ring-3');
    expect(tokens(tbBtn)).toContain('ring-destructive/20');
    expect(tokens(tbBtn)).not.toContain('ring-ring/30');
    expect(tokens(tbBtn)).not.toContain('ring-ring/50');
    expect(tokens(tbBtn)).not.toContain('ring-destructive/40');

    setColorScheme('dark');
    await vi.waitFor(() => {
      expect(tokens(tbBtn)).toContain('ring-destructive/40');
      expect(tokens(tbBtn)).not.toContain('ring-destructive/20');
      expect(tokens(tbBtn)).not.toContain('ring-ring/30');
      expect(tokens(tbBtn)).not.toContain('ring-ring/50');
    });

    // Focus invalid combobox & autocomplete native inputs.
    const cbNative = cbInput.querySelector('input')!;
    const acNative = acInput.querySelector('input')!;
    expect(cbNative).not.toBeNull();
    expect(acNative).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    cbNative.focus();
    await flush();
    expect(tokens(cbNative)).toContain('ring-2');
    expect(tokens(cbNative)).toContain('ring-destructive/30');
    expect(tokens(cbNative)).not.toContain('ring-3');
    expect(tokens(cbNative)).not.toContain('ring-ring/30');
    expect(tokens(cbNative)).not.toContain('ring-ring/50');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    acNative.focus();
    await flush();
    expect(tokens(acNative)).toContain('ring-3');
    expect(tokens(acNative)).toContain('ring-destructive/30');
    expect(tokens(acNative)).not.toContain('ring-destructive/20');
    expect(tokens(acNative)).not.toContain('ring-ring/50');
    expect(tokens(acNative)).not.toContain('ring-ring/30');
  });

  it('suppresses durations, entry/exit animations, and press translate-y-px under preference.reducedMotion=reduce', async () => {
    setReducedMotion(true);

    const cbRoot = document.createElement(comboboxRoot.name);
    setElementProps(cbRoot, { open: true });
    const cbInput = document.createElement(comboboxInput.name);
    setElementProps(cbInput, { styleProfile: 'rhea' });
    const cbContent = document.createElement(comboboxContent.name);
    setElementProps(cbContent, { styleProfile: 'rhea' });
    cbRoot.append(cbInput, cbContent);

    const colRoot = document.createElement(collapsibleRoot.name);
    setElementProps(colRoot, { open: true });
    const colContent = document.createElement(collapsibleContent.name);
    colRoot.append(colContent);

    const ttRoot = document.createElement(tooltipRoot.name);
    setElementProps(ttRoot, { open: true });
    const ttContent = document.createElement(tooltipContent.name);
    ttRoot.append(ttContent);

    const dpRoot = document.createElement(datePickerRoot.name);
    setElementProps(dpRoot, { open: true });
    const dpContent = document.createElement(datePickerContent.name);
    setElementProps(dpContent, { styleProfile: 'rhea' });
    dpRoot.append(dpContent);

    const surface = document.createElement(surfaceRoot.name);
    setElementProps(surface, { actionProfile: 'rhea', pressed: true });

    const dRoot = document.createElement(dialogRoot.name);
    setElementProps(dRoot, { open: true });
    const dContent = document.createElement(dialogContent.name);
    const dClose = document.createElement(dialogCloseIcon.name);
    setElementProps(dClose, { styleProfile: 'rhea' });
    dContent.append(dClose);
    dRoot.append(dContent);

    const tRoot = document.createElement(treeRoot.name);
    const tItem = document.createElement(treeItem.name);
    setElementProps(tItem, { nodeKey: 'a' });
    const tToggle = document.createElement(treeToggle.name);
    setElementProps(tToggle, { styleProfile: 'rhea' });
    tItem.append(tToggle);
    tRoot.append(tItem);

    const calRoot = document.createElement(calendarRoot.name);
    const calPrev = document.createElement(calendarPrevious.name);
    setElementProps(calPrev, { styleProfile: 'rhea' });
    calRoot.append(calPrev);

    const nfRoot = document.createElement(numberFieldRoot.name);
    const nfInc = document.createElement(numberFieldIncrement.name);
    setElementProps(nfInc, { styleProfile: 'rhea' });
    nfRoot.append(nfInc);

    document.body.append(cbRoot, colRoot, ttRoot, dpRoot, surface, dRoot, tRoot, calRoot, nfRoot);
    await flush();

    // Combobox rhea input: transition-none, no duration-200 or duration-0.
    const cbNative = cbInput.querySelector('input')!;
    expect(tokens(cbNative)).toContain('transition-none');
    expect(tokens(cbNative)).not.toContain('duration-200');
    expect(tokens(cbNative)).not.toContain('duration-0');

    // Combobox content: animate-none + transition-none, no animate-in / duration-100 / duration-0.
    expect(tokens(cbContent)).toContain('animate-none');
    expect(tokens(cbContent)).toContain('transition-none');
    expect(tokens(cbContent)).not.toContain('animate-in');
    expect(tokens(cbContent)).not.toContain('animate-out');
    expect(tokens(cbContent)).not.toContain('duration-100');
    expect(tokens(cbContent)).not.toContain('duration-0');

    // Collapsible content: animate-none, no animate-in / duration-150.
    expect(tokens(colContent)).toContain('animate-none');
    expect(tokens(colContent)).not.toContain('animate-in');
    expect(tokens(colContent)).not.toContain('fade-in-0');
    expect(tokens(colContent)).not.toContain('duration-150');

    // Tooltip & date-picker content: animate-none, no animate-in / animate-out / duration-100.
    for (const popup of [ttContent, dpContent]) {
      expect(tokens(popup)).toContain('animate-none');
      expect(tokens(popup)).toContain('transition-none');
      expect(tokens(popup)).not.toContain('animate-in');
      expect(tokens(popup)).not.toContain('data-[open]:animate-in');
      expect(tokens(popup)).not.toContain('animate-out');
    }
    expect(tokens(dpContent)).not.toContain('duration-100');

    // Press translate-y-px suppressed on surface, dialog-close-icon, tree-toggle, calendar-prev, number-field-inc.
    expect(tokens(surface)).not.toContain('translate-y-px');
    for (const control of [dClose, tToggle, calPrev, nfInc]) {
      control.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true }));
    }
    await flush();
    for (const control of [dClose, tToggle, calPrev, nfInc]) {
      expect(tokens(control)).not.toContain('translate-y-px');
    }
  });

  it('clears navigation-menu trigger hover highlight when Root disables and re-enables the menu', async () => {
    const navRoot = document.createElement(navigationMenuRoot.name);
    setElementProps(navRoot, { styleProfile: 'vega' });
    const navTrigger = document.createElement(navigationMenuTrigger.name);
    setElementProps(navTrigger, { value: 'docs' });
    navRoot.append(navTrigger);
    document.body.append(navRoot);
    await flush();

    navTrigger.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    await flush();
    expect(tokens(navTrigger)).toContain('bg-muted');

    // Inherited disable from Root suppresses interaction without firing pointerleave.
    setElementProps(navRoot, { styleProfile: 'vega', disabled: true });
    await flush();
    expect((navTrigger as any).getExposes().disabled.get()).toBe(true);
    expect(navTrigger.hasAttribute('data-disabled')).toBe(true);
    expect(tokens(navTrigger)).not.toContain('bg-muted');

    // Re-enabling Root must not resurrect stale hover highlight.
    setElementProps(navRoot, { styleProfile: 'vega', disabled: false });
    await flush();
    expect((navTrigger as any).getExposes().disabled.get()).toBe(false);
    expect(tokens(navTrigger)).not.toContain('bg-muted');
  });

  it('suppresses navigation-menu action transitions and content motion under preference.reducedMotion=reduce', async () => {
    setReducedMotion(true);

    const navRoot = document.createElement(navigationMenuRoot.name);
    setElementProps(navRoot, { value: 'docs', styleProfile: 'rhea' });
    const navTrigger = document.createElement(navigationMenuTrigger.name);
    setElementProps(navTrigger, { value: 'docs' });
    const navContent = document.createElement(navigationMenuContent.name);
    setElementProps(navContent, { value: 'docs' });
    const navLink = document.createElement(navigationMenuLink.name);
    setElementProps(navLink, { href: '#guide' });
    navContent.append(navLink);
    navRoot.append(navTrigger, navContent);
    document.body.append(navRoot);
    await flush();

    expect(tokens(navTrigger)).toContain('transition-none');
    const navAnchor = navLink.querySelector('a')!;
    expect(navAnchor).not.toBeNull();
    expect(tokens(navAnchor)).toContain('transition-none');

    expect(tokens(navContent)).toContain('animate-none');
    expect(tokens(navContent)).toContain('transition-none');
    expect(tokens(navContent)).not.toContain('animate-in');
    expect(tokens(navContent)).not.toContain('fade-in-0');
    expect(tokens(navContent)).not.toContain('zoom-in-95');
    expect(tokens(navContent)).not.toContain('duration-100');
  });
});
