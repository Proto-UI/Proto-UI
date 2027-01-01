import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import button from '../src/button';
import { tabsRoot, tabsList, tabsTrigger, tabsContent } from '../src/tabs';
import { checkboxRoot, checkboxIndicator } from '../src/checkbox';
import { fieldRoot, fieldCheckbox } from '../src/field';
import {
  alertDialogRoot,
  alertDialogContent,
  alertDialogAction,
  alertDialogCancel,
} from '../src/alert-dialog';
import { formRoot, formSubmit } from '../src/form';
import { popoverRoot, popoverTrigger, popoverContent, popoverClose } from '../src/popover';
import { carouselRoot, carouselViewport, carouselSlide, carouselNext } from '../src/carousel';

for (const proto of [
  button,
  tabsRoot,
  tabsList,
  tabsTrigger,
  tabsContent,
  checkboxRoot,
  checkboxIndicator,
  fieldRoot,
  fieldCheckbox,
  alertDialogRoot,
  alertDialogContent,
  alertDialogAction,
  alertDialogCancel,
  formRoot,
  formSubmit,
  popoverRoot,
  popoverTrigger,
  popoverContent,
  popoverClose,
  carouselRoot,
  carouselViewport,
  carouselSlide,
  carouselNext,
]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 25; i++) await Promise.resolve();
};

const tokens = (el: HTMLElement) =>
  (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);

function focusViaKeyboard(el: HTMLElement) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  el.focus();
}

afterEach(async () => {
  document.body.replaceChildren();
  document.documentElement.classList.remove('dark', 'light');
  delete document.documentElement.dataset.theme;
  await flush();
});

describe('shadcn dark-mode, focus-visible, and hover rule ordering', () => {
  it('keeps focusVisible border-ring over dark outline border-input on Button', async () => {
    document.documentElement.classList.add('dark');
    for (const styleProfile of ['vega', 'nova', 'lyra', 'new-york'] as const) {
      const el = document.createElement(button.name);
      el.textContent = 'Outline';
      setElementProps(el, { styleProfile, variant: 'outline' });
      document.body.append(el);
      await vi.waitFor(() => expect(tokens(el)).toContain('border-input'));

      focusViaKeyboard(el);
      await flush();
      expect(tokens(el)).toContain('border-ring');
      expect(tokens(el)).not.toContain('border-input');
      el.remove();
    }
  });

  it('keeps focusVisible border-ring over dark selected borders on TabsTrigger', async () => {
    document.documentElement.classList.add('dark');
    for (const variant of ['default', 'line'] as const) {
      const root = document.createElement(tabsRoot.name);
      setElementProps(root, { styleProfile: 'vega', defaultValue: 'a' });
      const list = document.createElement(tabsList.name);
      setElementProps(list, { variant });
      const trigger = document.createElement(tabsTrigger.name);
      setElementProps(trigger, { value: 'a' });
      trigger.textContent = 'Tab A';
      const content = document.createElement(tabsContent.name);
      setElementProps(content, { value: 'a' });
      list.append(trigger);
      root.append(list, content);
      document.body.append(root);
      await flush();

      focusViaKeyboard(trigger);
      await flush();
      expect(tokens(trigger)).toContain('border-ring');
      expect(tokens(trigger)).not.toContain('border-input');
      expect(tokens(trigger)).not.toContain('border-transparent');
      root.remove();
    }
  });

  it('keeps focusVisible border-ring on dark luma/rhea Checkbox and dark invalid ring-destructive/40', async () => {
    document.documentElement.classList.add('dark');
    for (const styleProfile of ['luma', 'rhea'] as const) {
      const root = document.createElement(checkboxRoot.name);
      setElementProps(root, { styleProfile });
      const indicator = document.createElement(checkboxIndicator.name);
      root.append(indicator);
      document.body.append(root);
      await vi.waitFor(() => expect(tokens(root)).toContain('border-input/50'));

      focusViaKeyboard(root);
      await flush();
      expect(tokens(root)).toContain('border-ring');
      expect(tokens(root)).not.toContain('border-input/50');
      root.remove();
    }

    const field = document.createElement(fieldRoot.name);
    const invalidCheckbox = document.createElement(fieldCheckbox.name);
    setElementProps(invalidCheckbox, { styleProfile: 'vega' });
    field.append(invalidCheckbox);
    document.body.append(field);
    await flush();
    setElementProps(field, { invalid: true, errors: ['Required'] });
    await flush();
    expect(invalidCheckbox.getAttribute('aria-invalid')).toBe('true');
    expect(tokens(invalidCheckbox)).toContain('ring-destructive/40');
    expect(tokens(invalidCheckbox)).not.toContain('ring-destructive/20');
    focusViaKeyboard(invalidCheckbox);
    await flush();
    // The validity wins over the focus colour, and the focus keeps its width.
    expect(tokens(invalidCheckbox)).toEqual(
      expect.arrayContaining(['border-destructive', 'ring-3', 'ring-destructive/40'])
    );
    expect(tokens(invalidCheckbox)).not.toContain('border-ring');
    expect(tokens(invalidCheckbox)).not.toContain('ring-ring/50');
  });

  it('keeps focusVisible border-ring and dark destructive hover on AlertDialog actions', async () => {
    // Light mode: modern secondary/ghost/link focusVisible must keep border-ring over border-transparent.
    document.documentElement.classList.add('light');
    const lightRoot = document.createElement(alertDialogRoot.name);
    setElementProps(lightRoot, { styleProfile: 'vega', defaultOpen: true });
    const lightContent = document.createElement(alertDialogContent.name);
    const cancel = document.createElement(alertDialogCancel.name);
    setElementProps(cancel, { variant: 'secondary' });
    cancel.textContent = 'Cancel';
    lightContent.append(cancel);
    lightRoot.append(lightContent);
    document.body.append(lightRoot);
    await flush();

    focusViaKeyboard(cancel);
    await flush();
    expect(tokens(cancel)).toContain('border-ring');
    expect(tokens(cancel)).not.toContain('border-transparent');
    lightRoot.remove();

    // Dark mode: outline focusVisible keeps border-ring and new-york destructive hover gets bg-destructive/90.
    document.documentElement.classList.replace('light', 'dark');
    const darkRoot = document.createElement(alertDialogRoot.name);
    setElementProps(darkRoot, { styleProfile: 'new-york', defaultOpen: true });
    const darkContent = document.createElement(alertDialogContent.name);
    const outlineCancel = document.createElement(alertDialogCancel.name);
    setElementProps(outlineCancel, { variant: 'outline' });
    outlineCancel.textContent = 'Cancel';
    const destructiveAction = document.createElement(alertDialogAction.name);
    setElementProps(destructiveAction, { variant: 'destructive' });
    destructiveAction.textContent = 'Delete';
    darkContent.append(outlineCancel, destructiveAction);
    darkRoot.append(darkContent);
    document.body.append(darkRoot);
    await vi.waitFor(() => expect(tokens(outlineCancel)).toContain('border-input'));

    focusViaKeyboard(outlineCancel);
    await flush();
    expect(tokens(outlineCancel)).toContain('border-ring');
    expect(tokens(outlineCancel)).not.toContain('border-input');

    expect(tokens(destructiveAction)).toContain('bg-destructive/60');
    destructiveAction.dispatchEvent(new PointerEvent('pointerenter'));
    await flush();
    expect(tokens(destructiveAction)).toContain('bg-destructive/90');
    expect(tokens(destructiveAction)).not.toContain('bg-destructive/60');
  });

  it('keeps dark outline focusVisible border-ring and dark new-york destructive hover on FormSubmit', async () => {
    document.documentElement.classList.add('dark');
    const root = document.createElement(formRoot.name);
    setElementProps(root, { styleProfile: 'new-york' });
    const submit = document.createElement(formSubmit.name);
    setElementProps(submit, { variant: 'outline' });
    submit.textContent = 'Submit';
    root.append(submit);
    document.body.append(root);
    await vi.waitFor(() => expect(tokens(submit)).toContain('border-input'));

    focusViaKeyboard(submit);
    await flush();
    expect(tokens(submit)).toContain('border-ring');
    expect(tokens(submit)).not.toContain('border-input');

    setElementProps(submit, { variant: 'destructive' });
    await flush();
    expect(tokens(submit)).toContain('bg-destructive/60');
    submit.dispatchEvent(new PointerEvent('pointerenter'));
    await flush();
    expect(tokens(submit)).toContain('bg-destructive/90');
    expect(tokens(submit)).not.toContain('bg-destructive/60');
  });

  it('keeps dark outline focusVisible border-ring on PopoverTrigger and PopoverClose', async () => {
    document.documentElement.classList.add('dark');
    const root = document.createElement(popoverRoot.name);
    setElementProps(root, { styleProfile: 'nova', defaultOpen: true });
    const trigger = document.createElement(popoverTrigger.name);
    trigger.textContent = 'Open';
    const content = document.createElement(popoverContent.name);
    const close = document.createElement(popoverClose.name);
    close.textContent = 'Close';
    content.append(close);
    root.append(trigger, content);
    document.body.append(root);
    await vi.waitFor(() => expect(tokens(trigger)).toContain('border-input'));

    focusViaKeyboard(trigger);
    await flush();
    expect(tokens(trigger)).toContain('border-ring');
    expect(tokens(trigger)).not.toContain('border-input');

    focusViaKeyboard(close);
    await flush();
    expect(tokens(close)).toContain('border-ring');
    expect(tokens(close)).not.toContain('border-input');
  });

  it('applies dark outline hover bg-input/50 on mira CarouselNext', async () => {
    document.documentElement.classList.add('dark');
    const root = document.createElement(carouselRoot.name);
    setElementProps(root, { styleProfile: 'mira' });
    const viewport = document.createElement(carouselViewport.name);
    const slide1 = document.createElement(carouselSlide.name);
    const slide2 = document.createElement(carouselSlide.name);
    viewport.append(slide1, slide2);
    const next = document.createElement(carouselNext.name);
    setElementProps(next, { variant: 'outline' });
    root.append(viewport, next);
    document.body.append(root);
    await vi.waitFor(() => expect(tokens(next)).toContain('bg-input/30'));

    next.dispatchEvent(new PointerEvent('pointerenter'));
    await flush();
    expect(tokens(next)).toContain('bg-input/50');
    expect(tokens(next)).not.toContain('bg-input/30');
  });
});
