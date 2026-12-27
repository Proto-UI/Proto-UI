import { afterEach, expect, it } from 'vitest';
import type { Prototype } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as menu from '../src/menubar';
import * as navigation from '../src/navigation-menu';
import * as command from '../src/command';
import * as autocomplete from '../src/autocomplete';
import * as combobox from '../src/combobox';
import * as dropdown from '../src/dropdown';
import * as styled from '../../brutalist/src/dropdown';
import { rootSurface } from './root-surface';

let sequence = 0;
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
for (const [family, exports] of Object.entries({
  menu,
  navigation,
  command,
  autocomplete,
  combobox,
  dropdown,
  styled: {
    checkboxItem: styled.dropdownCheckboxItem,
    radioGroup: styled.dropdownRadioGroup,
    radioItem: styled.dropdownRadioItem,
    sub: styled.dropdownSub,
    subTrigger: styled.dropdownSubTrigger,
    subContent: styled.dropdownSubContent,
  },
})) {
  it(`${family} public standalone factory exports have contracts while hooks stay zero-node`, () => {
    for (const [name, value] of Object.entries(exports)) {
      if (typeof value === 'function' && 'kind' in value && value.kind === 'asHook') {
        expect(value).not.toHaveProperty('rootSurface');
        expect((value as any).definition).not.toHaveProperty('rootSurface');
      } else if (value && typeof value === 'object' && 'setup' in value) {
        expect(value, name).toHaveProperty('rootSurface.resolution.kind');
        expect(value, name).toHaveProperty('rootSurface.layout.kind');
      }
    }
  });
}
const make = (proto: Prototype<any, any>) => {
  const Element = AdaptToWebComponent(proto, { registerAs: `factory-carrier-${++sequence}` });
  return new Element();
};
it.each([
  [command.commandRoot, command.commandInput, 'input'],
  [autocomplete.autocompleteRoot, autocomplete.autocompleteInput, 'input'],
  [autocomplete.autocompleteRoot, autocomplete.autocompleteTextarea, 'textarea'],
  [combobox.comboboxRoot, combobox.comboboxInput, 'input'],
] as const)(
  'public native editor retains its declared carrier (case %#)',
  async (rootProto, inputProto, tag) => {
    const root = make(rootProto),
      host = make(inputProto);
    setElementProps(root, { defaultInputValue: 'Caller query' });
    root.append(host);
    document.body.append(root);
    await flush();
    const input = rootSurface(host) as HTMLInputElement | HTMLTextAreaElement;
    expect(input.localName).toBe(tag);
    expect(input.getAttribute('part')).toBe('surface');
    expect(root.getAttribute('data-pui-root-layout')).toBe('contents');
    expect(host.hasAttribute('role')).toBe(false);
    expect(host.hasAttribute('tabindex')).toBe(false);
    expect(input.value).toBe('Caller query');
    setElementProps(root, { inputValue: 'Changed', disabled: true });
    await flush();
    expect(rootSurface(host)).toBe(input);
    expect(input.value).toBe('Changed');
    expect(input.disabled).toBe(true);
  }
);
it('public navigation factory projects label, role and native href onto one anchor', async () => {
  const root = make(navigation.navigationMenuRoot),
    trigger = make(navigation.navigationMenuTrigger),
    content = make(navigation.navigationMenuContent),
    link = make(navigation.navigationMenuLink);
  setElementProps(root, { defaultValue: 'entry' });
  setElementProps(trigger, { value: 'entry' });
  setElementProps(content, { value: 'entry' });
  setElementProps(link, { href: '/first' });
  link.textContent = 'Caller label';
  content.append(link);
  root.append(trigger, content);
  document.body.append(root);
  await flush();
  const anchor = rootSurface(link) as HTMLAnchorElement;
  expect(anchor.localName).toBe('a');
  expect(anchor.getAttribute('href')).toBe('/first');
  expect(anchor.textContent).toBe('Caller label');
  expect(link.hasAttribute('role')).toBe(false);
  expect(anchor.getAttribute('role')).toBe('link');
  setElementProps(link, { href: '/next' });
  await flush();
  expect(rootSurface(link)).toBe(anchor);
  expect(anchor.getAttribute('href')).toBe('/next');
  expect(anchor.textContent).toBe('Caller label');
});
