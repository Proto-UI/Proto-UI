import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { fieldRoot, fieldSwitch } from '../src/field';
import { switchRoot, switchThumb } from '../src/switch';
import { meterRoot, meterIndicator } from '../src/meter';
import { treeRoot, treeItem } from '../src/tree';

for (const proto of [
  fieldRoot,
  fieldSwitch,
  switchRoot,
  switchThumb,
  meterRoot,
  meterIndicator,
  treeRoot,
  treeItem,
]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const tokens = (el: HTMLElement) =>
  (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);

afterEach(async () => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  await flush();
});

describe('duostrap switch invalid focus, tree contrast, and meter reduced-motion regressions', () => {
  it('preserves focus-visible ring offset and forced-colors outline on invalid field-switch', async () => {
    const field = document.createElement(fieldRoot.name);
    const sw = document.createElement(fieldSwitch.name);
    field.append(sw);
    document.body.append(field);
    await flush();

    setElementProps(field, { invalid: true, errors: ['Required'] });
    await flush();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    sw.focus();
    await flush();

    const actual = tokens(sw);
    expect(actual).toContain('data-[focus-visible]:data-[invalid]:ring-destructive');
    expect(actual).toContain('data-[focus-visible]:data-[invalid]:ring-offset-2');
    expect(actual).toContain('data-[focus-visible]:data-[invalid]:forced-colors-focus-outline');
  });

  it('prevents selected+disabled contrast collapse on duostrap-tree-item', async () => {
    const root = document.createElement(treeRoot.name);
    setElementProps(root, { defaultSelectedValues: ['node-1'] });
    const item = document.createElement(treeItem.name);
    setElementProps(item, { value: 'node-1', disabled: true });
    item.textContent = 'Node 1';
    root.append(item);
    document.body.append(root);
    await flush();

    const actual = tokens(item);
    expect(actual).toContain('data-[disabled]:bg-[#eee]');
    expect(actual).toContain('data-[disabled]:text-[#999]');
    expect(actual).not.toContain('data-[selected]:bg-[#08c]');
  });

  it('applies transition-none to duostrap-meter-indicator under prefers-reduced-motion: reduce', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));

    const root = document.createElement(meterRoot.name);
    setElementProps(root, { value: 60 });
    const indicator = document.createElement(meterIndicator.name);
    root.append(indicator);
    document.body.append(root);
    await flush();

    expect(tokens(indicator)).toContain('transition-none');
  });

  it('uses authentic Bootstrap gray/blue borders instead of border-foreground on Duostrap Switch', async () => {
    const root = document.createElement(switchRoot.name);
    const thumb = document.createElement(switchThumb.name);
    root.append(thumb);
    document.body.append(root);
    await flush();

    const uncheckedTokens = tokens(root);
    expect(uncheckedTokens).toContain('border-[#b3b3b3]');
    expect(uncheckedTokens).not.toContain('border-foreground');
    expect(tokens(thumb)).toContain('border-[#ccc]');

    setElementProps(root, { checked: true });
    await flush();
    const checkedTokens = tokens(root);
    expect(checkedTokens).toContain('border-primary');
    expect(checkedTokens).not.toContain('border-foreground');

    const field = document.createElement(fieldRoot.name);
    const fsw = document.createElement(fieldSwitch.name);
    field.append(fsw);
    document.body.append(field);
    await flush();
    expect(tokens(fsw)).toContain('border-[#b3b3b3]');
    expect(tokens(fsw)).not.toContain('border-foreground');
  });
});
