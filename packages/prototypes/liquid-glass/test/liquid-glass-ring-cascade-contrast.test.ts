import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import inputRoot from '../src/input';
import separatorRoot from '../src/separator';
import { checkboxGroupAll, checkboxGroupItem, checkboxGroupRoot } from '../src/checkbox-group';
import { toolbarButton, toolbarRoot } from '../src/toolbar';
import { tooltipRoot, tooltipContent } from '../src/tooltip';
import { inputOtpRoot, inputOtpSlot } from '../src/input-otp';
import { fieldRoot, fieldTextarea } from '../src/field';
import { dialogRoot, dialogTrigger } from '../src/dialog';
import { toggleGroupRoot, toggleGroupItem } from '../src/toggle-group';
import { datePickerRoot, datePickerContent, datePickerDay } from '../src/date-picker';
import { alertDialogRoot, alertDialogMask, alertDialogAction } from '../src/alert-dialog';
import { collapsibleRoot, collapsibleContent } from '../src/collapsible';
import { meterRoot, meterIndicator } from '../src/meter';
import {
  dropdownRoot,
  dropdownTrigger,
  dropdownContent,
  dropdownItem,
  dropdownCheckboxItem,
  dropdownShortcut,
} from '../src/dropdown';
import {
  contextMenuRoot,
  contextMenuContent,
  contextMenuItem,
  contextMenuCheckboxItem,
  contextMenuShortcut,
} from '../src/context-menu';
import {
  menubarRoot,
  menubarContent,
  menubarItem,
  menubarCheckboxItem,
  menubarShortcut,
} from '../src/menubar';

for (const proto of [
  inputRoot,
  separatorRoot,
  checkboxGroupRoot,
  checkboxGroupItem,
  checkboxGroupAll,
  toolbarRoot,
  toolbarButton,
  tooltipRoot,
  tooltipContent,
  inputOtpRoot,
  inputOtpSlot,
  fieldRoot,
  fieldTextarea,
  dialogRoot,
  dialogTrigger,
  toggleGroupRoot,
  toggleGroupItem,
  datePickerRoot,
  datePickerContent,
  datePickerDay,
  alertDialogRoot,
  alertDialogMask,
  alertDialogAction,
  collapsibleRoot,
  collapsibleContent,
  meterRoot,
  meterIndicator,
  dropdownRoot,
  dropdownTrigger,
  dropdownContent,
  dropdownItem,
  dropdownCheckboxItem,
  dropdownShortcut,
  contextMenuRoot,
  contextMenuContent,
  contextMenuItem,
  contextMenuCheckboxItem,
  contextMenuShortcut,
  menubarRoot,
  menubarContent,
  menubarItem,
  menubarCheckboxItem,
  menubarShortcut,
]) {
  if (proto && !customElements.get(proto.name)) AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const tokens = (el: HTMLElement) =>
  (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);

function stubMatchMedia(queries: Record<string, boolean>) {
  const matchMedia = window.matchMedia.bind(window);
  const lists = new Map<string, MediaQueryList>();
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
    let list = lists.get(query);
    if (!list) {
      list = matchMedia(query);
      Object.defineProperty(list, 'matches', {
        configurable: true,
        get: () => queries[query] === true,
      });
      lists.set(query, list);
    }
    return list;
  });
  return async (changes: Record<string, boolean>) => {
    Object.assign(queries, changes);
    for (const query of Object.keys(changes)) lists.get(query)!.dispatchEvent(new Event('change'));
    await flush();
  };
}

function focusViaKeyboard(el: HTMLElement) {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  el.focus();
}

afterEach(async () => {
  delete document.documentElement.dataset.controlProfile;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  await flush();
});

describe('liquid-glass ring cascade, contrast, today ordering, and reduced-motion rules', () => {
  it('draws no field outline until more contrast is asked for', async () => {
    const change = stubMatchMedia({});
    const host = document.createElement(inputRoot.name);
    document.body.append(host);
    await flush();
    const field = host.querySelector('input')!;
    expect(tokens(field)).toContain('border-transparent');
    await change({ '(prefers-contrast: more)': true });
    expect(tokens(field)).toEqual(expect.arrayContaining(['border', 'border-muted-foreground']));
    expect(tokens(field)).not.toContain('border-transparent');
  });

  it('draws checkbox rows stronger for more contrast and fades a disabled row whole', async () => {
    const change = stubMatchMedia({});
    const [root, all, on, off] = [
      checkboxGroupRoot,
      checkboxGroupAll,
      checkboxGroupItem,
      checkboxGroupItem,
    ].map((proto) => document.createElement(proto.name));
    setElementProps(root!, { value: ['a'] });
    setElementProps(on!, { value: 'a' });
    setElementProps(off!, { value: 'b', disabled: true });
    root!.append(all!, on!, off!);
    document.body.append(root!);
    await flush();
    const box = (row: HTMLElement) => tokens(row.querySelector('span')!);
    expect(box(on!)).toContain('bg-primary');
    expect(box(off!)).toContain('border-transparent');
    expect(tokens(off!)).toContain('opacity-40');
    expect(box(off!)).not.toContain('opacity-40');
    await change({ '(prefers-contrast: more)': true });
    await flush();
    expect(box(on!)).toContain('bg-primary-strong');
    expect(box(all!)).toContain('bg-primary-strong');
    expect(box(off!)).toContain('border-foreground');
    await change({ '(prefers-contrast: more)': false });
    await flush();
    expect(box(on!)).toContain('bg-primary');
    expect(box(all!)).not.toContain('bg-primary-strong');
    expect(box(off!)).toContain('border-transparent');
  });

  it('withdraws translucent details on missing or conflicting facts and restores them live', async () => {
    const change = stubMatchMedia({});
    const line = document.createElement(separatorRoot.name);
    const toolbar = document.createElement(toolbarRoot.name);
    const root = document.createElement(tooltipRoot.name);
    setElementProps(root, { defaultOpen: true });
    const hint = document.createElement(tooltipContent.name);
    hint.textContent = 'Hint';
    root.append(hint);
    document.body.append(line, toolbar, root);
    await flush();

    const expectOpaque = () => {
      expect(tokens(line)).toContain('bg-border');
      expect(tokens(line)).not.toContain('bg-foreground/20');
      expect(tokens(toolbar)).toContain('shadow-sm');
      expect(tokens(toolbar)).not.toContain('border-border');
      expect(tokens(toolbar)).not.toContain('ring-inset');
      expect(tokens(hint)).toContain('rounded-none');
      expect(tokens(hint)).not.toContain('ring-inset');
    };
    const expectTranslucent = () => {
      expect(tokens(line)).toContain('bg-foreground/20');
      expect(tokens(hint)).toContain('rounded-none');
      expect(tokens(hint)).not.toContain('ring-inset');
      expect(tokens(toolbar)).not.toContain('ring-inset');
      expect(tokens(toolbar)).not.toContain('border-border');
      expect(tokens(toolbar)).not.toContain('shadow-sm');
      expect(tokens(hint)).not.toContain('shadow-none');
    };
    expectOpaque();
    await change({
      '(prefers-reduced-transparency: no-preference)': true,
      '(forced-colors: none)': true,
      '(prefers-contrast: no-preference)': true,
    });
    expectTranslucent();
    await change({ '(forced-colors: active)': true });
    expectOpaque();
    await change({ '(forced-colors: active)': false });
    expectTranslucent();
    await change({ '(prefers-reduced-transparency: no-preference)': false });
    expectOpaque();
    await change({ '(prefers-reduced-transparency: no-preference)': true });
    expectTranslucent();
    await change({ '(prefers-contrast: no-preference)': false });
    expect(tokens(line)).toContain('bg-border');
    for (const value of ['less', 'custom', 'more']) {
      const query = `(prefers-contrast: ${value})`;
      await change({ [query]: true });
      expect(tokens(line)).not.toContain('bg-foreground/20');
      expect(tokens(line)).toContain(value === 'more' ? 'bg-muted-foreground' : 'bg-border');
      await change({ [query]: false });
    }
    await change({ '(prefers-contrast: no-preference)': true });
    expectTranslucent();
    setElementProps(line, { material: 'opaque' });
    await flush();
    expect(tokens(line)).toContain('bg-border');
    expect(tokens(line)).not.toContain('bg-foreground/20');
  });

  it('fills a menu row only for the pointer or the keyboard, and keeps the strong red where contrast needs it', async () => {
    const change = stubMatchMedia({ '(prefers-contrast: no-preference)': true });
    // The test DOM calls every focused element focus-visible; a browser decides by input.
    let keyboard = false;
    const matches = Element.prototype.matches;
    vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (
      this: HTMLElement,
      selector: string
    ) {
      return selector === ':focus-visible'
        ? keyboard && document.activeElement === this
        : matches.call(this, selector);
    });
    const root = document.createElement(dropdownRoot.name);
    const trigger = document.createElement(dropdownTrigger.name);
    const content = document.createElement(dropdownContent.name);
    const rows = ['a', 'b'].map((value) => {
      const row = document.createElement(dropdownItem.name);
      setElementProps(row, { value, textValue: value, variant: 'destructive' });
      return row;
    });
    content.append(...rows);
    root.append(trigger, content);
    document.body.append(root);
    await flush();
    const filled = () => rows.map((row) => tokens(row).includes('bg-fill'));

    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    trigger.click();
    await flush();
    expect(document.activeElement).toBe(rows[0]);
    expect(filled()).toEqual([false, false]);
    expect(tokens(rows[0]!)).toContain('text-destructive-glass');

    keyboard = true;
    rows[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await flush();
    expect(document.activeElement).toBe(rows[1]);
    expect(filled()).toEqual([false, true]);
    expect(tokens(rows[1]!)).toContain('text-destructive-ink');

    keyboard = false;
    const mouse = { bubbles: true, pointerType: 'mouse', buttons: 0 };
    rows[0]!.dispatchEvent(new PointerEvent('pointerenter', mouse));
    rows[0]!.dispatchEvent(new PointerEvent('pointermove', mouse));
    await flush();
    expect(filled()).toEqual([true, false]);

    await change({ '(prefers-contrast: no-preference)': false, '(prefers-contrast: more)': true });
    expect(tokens(rows[1]!)).toContain('text-destructive-ink');
    expect(tokens(rows[1]!)).not.toContain('text-destructive-glass');

    // One left padding at a time: a second one would win over the inset.
    for (const parts of [
      [dropdownRoot, dropdownContent, dropdownItem, dropdownCheckboxItem, dropdownShortcut],
      [
        contextMenuRoot,
        contextMenuContent,
        contextMenuItem,
        contextMenuCheckboxItem,
        contextMenuShortcut,
      ],
      [menubarRoot, menubarContent, menubarItem, menubarCheckboxItem, menubarShortcut],
    ]) {
      const [menu, panel, row, tick, keys] = parts.map((part) => document.createElement(part.name));
      panel!.append(row!);
      menu!.append(panel!);
      const left = async (inset: boolean) => {
        setElementProps(row!, { value: 'x', inset });
        await flush();
        return tokens(row!).filter((token) => /^p[xl]?-/.test(token));
      };
      setElementProps(row!, { value: 'x', inset: true });
      document.body.append(menu!);
      expect(await left(true)).toEqual(['pl-[50px]']);
      expect(await left(false)).toEqual(['pl-[18px]']);
      // One row with a place for a tick moves the labels of the whole panel, until it leaves.
      setElementProps(tick!, { value: 'tick' });
      panel!.append(tick!);
      expect(await left(false)).toEqual(['pl-[30px]']);
      // The row with the tick starts there too, as in Apple's menu.
      expect(tokens(tick!).filter((token) => /^p[xl]?-/.test(token))).toEqual(['pl-[30px]']);
      expect(await left(true)).toEqual(['pl-[62px]']);
      tick!.remove();
      expect(await left(false)).toEqual(['pl-[18px]']);
      // On the current row the keys have the ink of the label.
      row!.append(keys!);
      await flush();
      expect(tokens(keys!)).toContain('text-muted-foreground');
      keyboard = true;
      row!.focus();
      await flush();
      expect(tokens(row!)).toContain('bg-fill');
      expect(tokens(keys!)).toContain('text-inherit');
      expect(tokens(keys!)).not.toContain('text-muted-foreground');
      keyboard = false;
    }
  });

  it('keeps tooltip-content opaque with square corners and strengthens its border under high contrast or forced colors', async () => {
    const change = stubMatchMedia({
      '(prefers-contrast: no-preference)': true,
      '(forced-colors: none)': true,
    });
    const root = document.createElement(tooltipRoot.name);
    setElementProps(root, { defaultOpen: true });
    const content = document.createElement(tooltipContent.name);
    content.textContent = 'Hint';
    root.append(content);
    document.body.append(root);
    await flush();

    const base = tokens(content);
    expect(base).toContain('min-h-[18px]');
    expect(base).toContain('rounded-none');
    expect(base).not.toContain('ring-1');
    expect(base).not.toContain('ring-inset');
    expect(base).not.toContain('ring-0');
    expect(base).not.toContain('shadow-none');

    await change({ '(prefers-contrast: no-preference)': false, '(prefers-contrast: more)': true });
    const highContrast = tokens(content);
    expect(highContrast).toContain('border-foreground');
    expect(highContrast).toContain('shadow-none');

    await change({
      '(prefers-contrast: more)': false,
      '(forced-colors: none)': false,
      '(forced-colors: active)': true,
    });
    const forced = tokens(content);
    expect(forced).toContain('border-foreground');
    expect(forced).toContain('shadow-none');
  });

  it('marks every slot of an invalid input-otp', async () => {
    const root = document.createElement(inputOtpRoot.name);
    setElementProps(root, { invalid: true });
    const slot = document.createElement(inputOtpSlot.name);
    setElementProps(slot, { index: 0 });
    root.append(slot);
    document.body.append(root);
    await flush();

    expect(tokens(slot)).toContain('border-destructive');
    expect(tokens(slot)).not.toContain('ring-ring');
  });

  it('keeps the invalid focus ring free of ring-ring on field-textarea', async () => {
    const field = document.createElement(fieldRoot.name);
    const textarea = document.createElement(fieldTextarea.name);
    field.append(textarea);
    document.body.append(field);
    await flush();

    const nativeTextarea = textarea.querySelector('textarea') ?? textarea;
    setElementProps(field, { invalid: true, errors: ['Required'] });
    await flush();
    focusViaKeyboard(nativeTextarea);
    await flush();

    const actual = tokens(nativeTextarea);
    expect(
      actual.includes('border-destructive') ||
        actual.includes('data-[focus-visible]:data-[invalid]:border-destructive')
    ).toBe(true);
    expect(
      actual.includes('ring-destructive') ||
        actual.includes('data-[focus-visible]:data-[invalid]:ring-destructive')
    ).toBe(true);
    expect(actual).not.toContain('ring-ring');
    expect(actual).not.toContain('data-[focus-visible]:ring-ring');
  });

  it('prevents dialog-trigger hover ring-inset from contaminating focusVisible', async () => {
    const root = document.createElement(dialogRoot.name);
    const trigger = document.createElement(dialogTrigger.name);
    trigger.textContent = 'Open';
    root.append(trigger);
    document.body.append(root);
    await flush();

    trigger.dispatchEvent(new PointerEvent('pointerenter'));
    focusViaKeyboard(trigger);
    await flush();

    const actual = tokens(trigger);
    expect(actual).toContain('ring-ring');
    expect(actual).not.toContain('ring-inset');
  });

  it('prevents active+disabled contrast collapse on toggle-group-item', async () => {
    const root = document.createElement(toggleGroupRoot.name);
    setElementProps(root, { defaultValue: ['bold'] });
    const item = document.createElement(toggleGroupItem.name);
    setElementProps(item, { value: 'bold', disabled: true });
    item.textContent = 'B';
    root.append(item);
    document.body.append(root);
    await flush();

    const actual = tokens(item);
    expect(actual).toContain('bg-muted');
    expect(actual).toContain('text-muted-foreground');
    expect(actual).not.toContain('bg-primary');
  });

  it('gates today bg-background off hovered and disabled states on date-picker-day', async () => {
    const root = document.createElement(datePickerRoot.name);
    setElementProps(root, {
      mode: 'single',
      defaultOpen: true,
      defaultMonth: '2026-06',
      today: '2026-06-15',
      value: '2026-06-10',
    });
    const content = document.createElement(datePickerContent.name);
    const day = document.createElement(datePickerDay.name);
    setElementProps(day, { date: '2026-06-15' });
    day.textContent = '15';
    content.append(day);
    root.append(content);
    document.body.append(root);
    await flush();

    expect(tokens(day)).toContain('bg-background');
    expect(tokens(day)).not.toContain('bg-muted');

    day.dispatchEvent(new PointerEvent('pointerenter'));
    await flush();
    expect(tokens(day)).not.toContain('bg-background');
    expect(tokens(day)).toContain('bg-muted');

    day.dispatchEvent(new PointerEvent('pointerleave'));
    await flush();
    expect(tokens(day)).toContain('bg-background');

    setElementProps(day, { date: '2026-06-15', disabled: true });
    await flush();
    expect(tokens(day)).not.toContain('bg-background');
    expect(tokens(day)).toContain('bg-muted');
  });

  it('gates alert-dialog-mask, collapsible-content, and meter-indicator animations on reducedMotion', async () => {
    stubMatchMedia({ '(prefers-reduced-motion: reduce)': true });

    const alertRoot = document.createElement(alertDialogRoot.name);
    setElementProps(alertRoot, { defaultOpen: true });
    const mask = document.createElement(alertDialogMask.name);
    alertRoot.append(mask);

    const collRoot = document.createElement(collapsibleRoot.name);
    setElementProps(collRoot, { defaultOpen: true });
    const collContent = document.createElement(collapsibleContent.name);
    collRoot.append(collContent);

    const mRoot = document.createElement(meterRoot.name);
    setElementProps(mRoot, { value: 50 });
    const mInd = document.createElement(meterIndicator.name);
    mRoot.append(mInd);

    document.body.append(alertRoot, collRoot, mRoot);
    await flush();

    expect(tokens(mask)).not.toContain('animate-in');
    expect(tokens(collContent)).not.toContain('animate-in');
    expect(tokens(mInd)).toContain('transition-none');
  });

  it('keeps Alert Dialog action grey on iOS and turns prominent blue on macOS', async () => {
    const change = stubMatchMedia({});
    document.documentElement.dataset.controlProfile = 'coarse';

    const root = document.createElement(alertDialogRoot.name);
    setElementProps(root, { defaultOpen: true });
    const action = document.createElement(alertDialogAction.name);
    root.append(action);
    document.body.append(root);
    await flush();

    // iOS (coarse): default prominent action shares the quiet grey fill, even under more contrast.
    expect(tokens(action)).toEqual(expect.arrayContaining(['bg-fill', 'text-foreground']));
    expect(tokens(action)).not.toContain('bg-primary');
    await change({ '(prefers-contrast: more)': true });
    expect(tokens(action)).toEqual(expect.arrayContaining(['bg-fill', 'border-muted-foreground']));
    expect(tokens(action)).not.toContain('bg-primary-strong');
    await change({ '(prefers-contrast: more)': false });

    // macOS (fine): prominent action takes the blue fill and upgrades on more contrast.
    root.remove();
    await flush();
    document.documentElement.dataset.controlProfile = 'fine';
    const macRoot = document.createElement(alertDialogRoot.name);
    setElementProps(macRoot, { defaultOpen: true });
    const macAction = document.createElement(alertDialogAction.name);
    macRoot.append(macAction);
    document.body.append(macRoot);
    await flush();

    expect(tokens(macAction)).toEqual(
      expect.arrayContaining(['bg-primary', 'text-primary-foreground'])
    );
    await change({ '(prefers-contrast: more)': true });
    expect(tokens(macAction)).toEqual(
      expect.arrayContaining(['bg-primary-strong', 'text-strong-foreground'])
    );

    setElementProps(macAction, { variant: 'destructive' });
    await flush();
    expect(tokens(macAction)).toEqual(
      expect.arrayContaining(['bg-fill/50', 'text-destructive-ink'])
    );
    expect(tokens(macAction)).not.toContain('bg-destructive/25');
    // A red command of a toolbar gets the same fill under the pointer and while it is held.
    const bar = document.createElement(toolbarRoot.name);
    const remove = document.createElement(toolbarButton.name);
    setElementProps(remove, { variant: 'destructive' });
    bar.append(remove);
    document.body.append(bar);
    await flush();
    for (const type of ['pointerenter', 'pointerdown']) {
      remove.dispatchEvent(
        new PointerEvent(type, { isPrimary: true, pointerId: 1, bubbles: true })
      );
      await flush();
      expect(tokens(remove), type).toEqual(
        expect.arrayContaining(['bg-fill/50', 'text-destructive-ink'])
      );
      expect(tokens(remove), type).not.toContain('bg-fill');
      expect(tokens(remove), type).not.toContain('bg-fill-pressed');
    }
    remove.dispatchEvent(new PointerEvent('pointerup', { isPrimary: true, pointerId: 1 }));
    await change({ '(prefers-contrast: more)': false });
    expect(tokens(macAction)).toEqual(
      expect.arrayContaining(['bg-destructive/25', 'text-destructive-glass'])
    );
    expect(tokens(macAction)).not.toContain('bg-primary');
    expect(tokens(macAction)).not.toContain('bg-primary-strong');
  });
});
