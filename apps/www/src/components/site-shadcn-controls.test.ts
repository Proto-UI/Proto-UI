import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  initSiteShadcnControls,
  registerSiteShadcnControls,
  setSelectValue,
  selectValue,
  setSiteSelectDisabled,
  supportsSiteSelectValue,
  type SiteSelectRoot,
} from './site-shadcn-controls';
import { ShadcnButton } from '../generated/compiled/wc/shadcn-button';
import { BrutalistButton } from '../generated/compiled/wc/brutalist-button';
import { DuostrapButton } from '../generated/compiled/wc/duostrap-button';
import { styleTokens } from '../../test/helpers/style-tokens';

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('site Shadcn control bridge', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    registerSiteShadcnControls();
  });

  it('registers the Shadcn Select composition and applies SSR seed props', async () => {
    const root = document.createElement('wc-shadcn-select-root') as SiteSelectRoot;
    root.dataset.siteSelectRoot = '1';
    root.dataset.siteInitialValue = 'react';

    const trigger = document.createElement('wc-shadcn-select-trigger');
    const label = document.createElement('span');
    label.id = 'runtime-label';
    label.textContent = 'Runtime';
    trigger.setAttribute('aria-labelledby', label.id);
    const value = document.createElement('wc-shadcn-select-value');
    value.dataset.placeholder = 'Runtime';
    trigger.append(value);

    const content = document.createElement('wc-shadcn-select-content');
    const item = document.createElement('wc-shadcn-select-item');
    item.dataset.value = 'react';
    item.dataset.textValue = 'React';
    item.textContent = 'React';
    content.append(item);

    root.append(trigger, content);
    document.body.append(label, root);
    initSiteShadcnControls(document);
    await settle();

    expect(customElements.get('wc-shadcn-select-root')).toBeDefined();
    expect(selectValue(root)).toBe('react');
    expect(item.getAttribute('role')).toBe('option');
    expect(item.getAttribute('aria-selected')).toBe('true');
    expect(value.textContent).toBe('React');
    expect(trigger.getAttribute('aria-labelledby')).toBe('runtime-label');
  });

  it.each(['shadcn', 'duostrap'])(
    'registers and seeds complete %s parts without overriding family placement',
    async (family) => {
      const root = document.createElement(`wc-${family}-select-root`) as SiteSelectRoot;
      root.dataset.siteSelectRoot = '1';
      root.dataset.siteInitialValue = 'vue';
      root.innerHTML = `
        <wc-${family}-select-trigger aria-label="Runtime"><wc-${family}-select-value></wc-${family}-select-value></wc-${family}-select-trigger>
        <wc-${family}-select-content><wc-${family}-select-surface><wc-${family}-select-viewport>
          <wc-${family}-select-item data-value="react" data-text-value="React"><wc-${family}-select-item-text>React</wc-${family}-select-item-text></wc-${family}-select-item>
          <wc-${family}-select-item data-value="vue" data-text-value="Vue"><wc-${family}-select-item-text>Vue</wc-${family}-select-item-text></wc-${family}-select-item>
        </wc-${family}-select-viewport></wc-${family}-select-surface></wc-${family}-select-content>`;
      document.body.append(root);
      const content = root.querySelector(`wc-${family}-select-content`) as SiteSelectRoot;
      expect(typeof content.setProps).toBe('function');
      const replay = vi.spyOn(content, 'setProps');
      initSiteShadcnControls(document);
      await settle();
      for (const part of ['surface', 'viewport', 'item-text'])
        expect(customElements.get(`wc-${family}-select-${part}`)).toBeDefined();
      expect(root.dataset.siteControlFamily).toBe(family);
      expect(content.dataset.siteControlFamily).toBe(family);
      expect(replay).toHaveBeenCalledWith({});
      expect(
        root.querySelector<HTMLElement>(`wc-${family}-select-item-text`)!.style.whiteSpace
      ).toBe('');
      expect(selectValue(root)).toBe('vue');
      expect(root.querySelector(`wc-${family}-select-value`)?.textContent).toBe('Vue');
      expect(root.querySelector('[data-value="vue"]')?.getAttribute('aria-selected')).toBe('true');
      setSelectValue(root, 'react');
      await settle();
      expect(selectValue(root)).toBe('react');
      expect(root.querySelector(`wc-${family}-select-value`)?.textContent).toBe('React');
    }
  );

  it('closes a portaled Select after item commit and restores trigger focus', async () => {
    const root = document.createElement('wc-shadcn-select-root') as SiteSelectRoot;
    root.dataset.siteSelectRoot = '1';
    root.dataset.siteShadcnInitialized = '1';

    const trigger = document.createElement('wc-shadcn-select-trigger');
    const value = document.createElement('wc-shadcn-select-value');
    trigger.append(value);

    const content = document.createElement('wc-shadcn-select-content');
    const react = document.createElement('wc-shadcn-select-item');
    react.dataset.value = 'react';
    react.dataset.textValue = 'React';
    react.textContent = 'React';
    const vue = document.createElement('wc-shadcn-select-item');
    vue.dataset.value = 'vue';
    vue.dataset.textValue = 'Vue';
    vue.textContent = 'Vue';
    content.append(react, vue);
    root.append(trigger, content);
    document.body.append(root);

    initSiteShadcnControls(document);
    await settle();
    trigger.click();
    await settle();
    expect(root.getExposes?.().open?.get?.()).toBe(true);

    const requestValue = root.getExposes?.().requestValue as
      | ((request: { value: string; textValue: string; reason: 'pointer' }) => boolean)
      | undefined;
    expect(requestValue?.({ value: 'vue', textValue: 'Vue', reason: 'pointer' })).toBe(true);
    await settle();
    expect(selectValue(root)).toBe('vue');
    expect(root.getExposes?.().open?.get?.()).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('closes before a valueChange owner update can disable the Select', async () => {
    const root = document.createElement('wc-shadcn-select-root') as SiteSelectRoot;
    root.dataset.siteSelectRoot = '1';
    root.dataset.siteShadcnInitialized = '1';

    const trigger = document.createElement('wc-shadcn-select-trigger');
    trigger.append(document.createElement('wc-shadcn-select-value'));
    const content = document.createElement('wc-shadcn-select-content');
    const item = document.createElement('wc-shadcn-select-item');
    item.dataset.value = 'react';
    item.dataset.textValue = 'React';
    item.textContent = 'React';
    content.append(item);
    root.append(trigger, content);
    document.body.append(root);

    initSiteShadcnControls(document);
    await settle();
    trigger.click();
    await settle();
    root.addEventListener('valueChange', () => root.setProps?.({ disabled: true }));

    const requestValue = root.getExposes?.().requestValue as
      | ((request: { value: string; textValue: string; reason: 'pointer' }) => boolean)
      | undefined;
    expect(requestValue?.({ value: 'react', textValue: 'React', reason: 'pointer' })).toBe(true);
    await settle();

    expect(root.getExposes?.().open?.get?.()).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('preserves the selected value while async remounts toggle disabled', async () => {
    const root = document.createElement('wc-shadcn-select-root') as SiteSelectRoot;
    root.dataset.siteSelectRoot = '1';
    root.dataset.siteInitialValue = 'react';

    const trigger = document.createElement('wc-shadcn-select-trigger');
    trigger.append(document.createElement('wc-shadcn-select-value'));
    const content = document.createElement('wc-shadcn-select-content');
    const react = document.createElement('wc-shadcn-select-item');
    react.dataset.value = 'react';
    react.dataset.textValue = 'React';
    react.textContent = 'React';
    const vue = document.createElement('wc-shadcn-select-item');
    vue.dataset.value = 'vue';
    vue.dataset.textValue = 'Vue';
    vue.textContent = 'Vue';
    content.append(react, vue);
    root.append(trigger, content);
    document.body.append(root);

    initSiteShadcnControls(document);
    await settle();
    setSelectValue(root, 'vue');
    setSiteSelectDisabled(root, true);
    await settle();

    expect(selectValue(root)).toBe('vue');
    expect(trigger.getAttribute('aria-disabled')).toBe('true');

    setSiteSelectDisabled(root, false);
    await settle();
    expect(selectValue(root)).toBe('vue');
    expect(trigger.getAttribute('aria-disabled')).toBe('false');
  });

  it('registers the compiled Shadcn Button host for site actions', async () => {
    const button = document.createElement('wc-site-shadcn-button');
    button.dataset.siteButton = '1';
    button.dataset.variant = 'ghost';
    button.dataset.size = 'icon';
    button.textContent = 'Theme';
    document.body.append(button);

    initSiteShadcnControls(document);
    await settle();

    expect(customElements.get('wc-site-shadcn-button')).toBeDefined();
    expect(button).toBeInstanceOf(ShadcnButton);
    expect(button.getAttribute('role')).toBe('button');
    expect((button as unknown as { variant?: string }).variant).toBe('ghost');
    expect(styleTokens(button).join(' ')).toContain('bg-transparent');
  });

  it.each([
    {
      label: 'disabled then value',
      update: (root: SiteSelectRoot) => {
        setSiteSelectDisabled(root, true);
        setSelectValue(root, 'vue');
      },
    },
    {
      label: 'value then disabled',
      update: (root: SiteSelectRoot) => {
        setSelectValue(root, 'vue');
        setSiteSelectDisabled(root, true);
      },
    },
    {
      label: 'repeated value while disabled',
      update: (root: SiteSelectRoot) => {
        setSiteSelectDisabled(root, true);
        setSelectValue(root, 'vue');
        setSelectValue(root, 'vue');
      },
    },
  ])('replays one merged Select prop bag for $label', async ({ update }) => {
    const root = document.createElement('div') as SiteSelectRoot;
    root.setProps = vi.fn();

    update(root);
    await settle();

    expect(root.setProps).toHaveBeenCalledTimes(1);
    expect(root.setProps).toHaveBeenLastCalledWith({ value: 'vue', disabled: true });
  });

  it.each([false, true])(
    'retains icon-button naming with an explicit host name: %s',
    async (explicitName) => {
      const button = document.createElement('wc-site-shadcn-button');
      button.dataset.siteButton = '1';
      if (explicitName) button.setAttribute('aria-label', 'Copy snippet');
      button.innerHTML = '<svg aria-hidden="true"></svg><span class="sr-only">Copy code</span>';
      document.body.append(button);

      initSiteShadcnControls(document);
      await settle();

      // C-A11Y-0001-I preserves host names; content naming contributes no scalar.
      expect(button.getAttribute('aria-label')).toBe(explicitName ? 'Copy snippet' : null);
      expect(button.querySelector('.sr-only')?.textContent).toBe('Copy code');
    }
  );
});

describe('site family projections', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    registerSiteShadcnControls();
  });

  it('uses real Brutalist Button grammar rather than recoloring Shadcn', async () => {
    const button = document.createElement('wc-site-brutalist-button');
    button.dataset.siteButton = '1';
    button.dataset.variant = 'ghost';
    button.dataset.size = 'icon';
    button.textContent = 'Theme';
    document.body.append(button);
    initSiteShadcnControls(document);
    await settle();
    expect(button).toBeInstanceOf(BrutalistButton);
    expect(button.getAttribute('role')).toBe('button');
    expect(button.dataset.siteControlFamily).toBe('brutalist');
    expect(styleTokens(button).join(' ')).toContain('border-2');
    expect(styleTokens(button).join(' ')).toContain('rounded-base');
    expect(styleTokens(button).join(' ')).toContain('bg-secondary-background');
    expect(styleTokens(button).join(' ')).toContain('border-black');
    expect(styleTokens(button).join(' ')).not.toContain('rounded-md');
  });

  it('keeps Brutalist Select semantics, selected label and portal theme together', async () => {
    document.body.innerHTML = `
      <wc-brutalist-select-root data-site-select-root data-site-initial-value="vue">
        <wc-brutalist-select-trigger><wc-brutalist-select-value></wc-brutalist-select-value></wc-brutalist-select-trigger>
        <wc-brutalist-select-content>
          <wc-brutalist-select-item data-value="vue" data-text-value="Vue">Vue</wc-brutalist-select-item>
          <wc-brutalist-select-item data-value="react" data-text-value="React">React</wc-brutalist-select-item>
        </wc-brutalist-select-content>
      </wc-brutalist-select-root>`;
    const root = document.querySelector<SiteSelectRoot>('[data-site-select-root]')!;
    const trigger = root.querySelector<HTMLElement>('wc-brutalist-select-trigger')!;
    const content = root.querySelector<HTMLElement>('wc-brutalist-select-content')!;
    initSiteShadcnControls(document);
    await settle();
    expect(selectValue(root)).toBe('vue');
    expect(root.querySelector('wc-brutalist-select-value')?.textContent).toBe('Vue');
    expect(trigger.getAttribute('data-pui-style')).toContain('rounded-base');
    expect(content.dataset.siteControlFamily).toBe('brutalist');
    trigger.click();
    await settle();
    expect(root.getExposes?.().open?.get?.()).toBe(true);
    const requestValue = root.getExposes?.().requestValue as (request: {
      value: string;
      textValue: string;
      reason: string;
    }) => boolean;
    root.addEventListener('valueChange', (event) => {
      setSelectValue(root, (event as CustomEvent<{ value: string }>).detail.value);
    });
    requestValue({ value: 'react', textValue: 'React', reason: 'pointer' });
    await settle();
    expect(selectValue(root)).toBe('react');
    expect(root.getExposes?.().open?.get?.()).toBe(false);
    expect(content.dataset.siteControlFamily).toBe('brutalist');
    expect(document.activeElement).toBe(trigger);
  });
  it.each(['shadcn', 'brutalist'] as const)(
    'projects header-only %s density through normalized surfaceStyle without changing other controls',
    async (family) => {
      const header = document.createElement('header');
      header.dataset.siteHeader = '';
      const button = document.createElement(`wc-site-${family}-button`);
      button.dataset.siteButton = '';
      button.dataset.size = 'icon';
      button.dataset.variant = family === 'shadcn' ? 'ghost' : 'surface';
      const root = document.createElement(`wc-${family}-select-root`) as SiteSelectRoot;
      root.dataset.siteSelectRoot = '';
      root.dataset.siteInitialValue = 'wc';
      const trigger = document.createElement(`wc-${family}-select-trigger`);
      const value = document.createElement(`wc-${family}-select-value`);
      trigger.setAttribute('aria-labelledby', 'header-runtime-label');
      trigger.append(value);
      const content = document.createElement(`wc-${family}-select-content`);
      const item = document.createElement(`wc-${family}-select-item`);
      item.dataset.value = 'wc';
      item.dataset.textValue = 'Web Components';
      item.textContent = 'Web Components';
      content.append(item);
      root.append(trigger, content);
      const outside = document.createElement(`wc-site-${family}-button`);
      outside.dataset.siteButton = '';
      header.append(button, root);
      const projectStyle = vi.spyOn(button.style, 'setProperty');
      const outsideStyle = vi.spyOn(outside.style, 'setProperty');
      document.body.append(header, outside);
      initSiteShadcnControls(document);
      await settle();
      // HappyDOM does not retain var() on width/height. Observe the actual CSS
      // projection call; the native Navbar lane checks resolved 44/40px paint.
      expect(projectStyle).toHaveBeenCalledWith(
        'width',
        'var(--site-header-icon-size, 2.75rem)',
        ''
      );
      expect(projectStyle).toHaveBeenCalledWith(
        'height',
        'var(--site-header-icon-size, 2.75rem)',
        ''
      );
      expect(['0', '0px']).toContain(button.style.padding);
      expect(root.style.width).toBe('100%');
      expect(root.style.minWidth).toBe('0');
      expect(root.style.maxWidth).toBe('100%');
      expect(trigger.style.width).toBe('100%');
      expect(trigger.style.minWidth).toBe('0');
      expect(trigger.style.maxWidth).toBe('100%');
      expect(trigger.style.minHeight).toBe('var(--site-control-height, 2.75rem)');
      expect(trigger.style.getPropertyValue('padding-block')).toBe('0.25rem');
      expect(value.style.minWidth).toBe('0');
      expect(value.style.flex).toBe('1 1 auto');
      expect(value.style.overflow).toBe('hidden');
      expect(value.style.textOverflow).toBe('ellipsis');
      expect(value.style.whiteSpace).toBe('nowrap');
      expect(value.textContent).toBe('Web Components');
      expect(selectValue(root)).toBe('wc');
      expect(item.textContent).toBe('Web Components');
      expect(trigger.getAttribute('aria-labelledby')).toBe('header-runtime-label');
      expect(outside.style.width).not.toBe('2.75rem');
      expect(outsideStyle.mock.calls.some(([property]) => property === 'width')).toBe(false);
      setSelectValue(root, 'react');
      setSiteSelectDisabled(root, true);
      await settle();
      expect(root.style.width).toBe('100%');
      expect(root.style.minWidth).toBe('0');
      expect(value.style.textOverflow).toBe('ellipsis');
    }
  );
});

it.each(['shadcn', 'brutalist'] as const)(
  'allows Docs %s runtime values to wrap through supported surface inputs and keeps full props',
  async (family) => {
    registerSiteShadcnControls();
    const item = `<wc-${family}-select-item data-value="wc" data-text-value="Web Components">${
      family === 'shadcn'
        ? '<wc-shadcn-select-item-text>Web Components</wc-shadcn-select-item-text>'
        : 'Web Components'
    }</wc-${family}-select-item>`;
    const items =
      family === 'shadcn'
        ? `<wc-shadcn-select-surface><wc-shadcn-select-viewport>${item}</wc-shadcn-select-viewport></wc-shadcn-select-surface>`
        : item;
    document.body.innerHTML = `<header data-site-header data-docs-site-header><div data-adapter-select>
      <wc-${family}-select-root data-site-select-root data-site-initial-value="wc">
        <wc-${family}-select-trigger data-size="sm" data-appearance="elevated"><wc-${family}-select-value></wc-${family}-select-value></wc-${family}-select-trigger>
        <wc-${family}-select-content data-position="popper">${items}</wc-${family}-select-content>
      </wc-${family}-select-root></div></header>`;
    const content = document.querySelector<SiteSelectRoot>(`wc-${family}-select-content`)!;
    const replay = vi.spyOn(content, 'setProps');
    initSiteShadcnControls(document);
    await settle();
    const trigger = document.querySelector<HTMLElement>(`wc-${family}-select-trigger`)!;
    const value = document.querySelector<HTMLElement>(`wc-${family}-select-value`)!;
    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(trigger.style.height).toBe('auto');
    expect(trigger.style.minHeight).toBe('var(--site-control-height, 2.75rem)');
    expect(trigger.style.fontSize).toBe('0.875rem');
    expect(trigger.getAttribute('data-pui-style')).toContain('h-8');
    expect(trigger.getAttribute('data-pui-style')).toContain(
      family === 'brutalist' ? 'border-black' : 'border-transparent'
    );
    expect(trigger.getAttribute('data-pui-style')!.includes('shadow-[4px_4px_0_0_#000]')).toBe(
      family === 'brutalist'
    );
    expect(value.style.whiteSpace).toBe('normal');
    expect(value.style.overflow).toBe('visible');
    expect(value.style.overflowWrap).toBe('anywhere');
    expect(value.textContent).toBe('Web Components');
    // The Docs Runtime popup keeps its own height, so the placement can move
    // it to the side that has room instead of cropping its rows.
    expect(replay).toHaveBeenCalledWith({
      position: 'popper',
      surfaceStyle: { maxHeight: 'none' },
    });
    if (family === 'shadcn') {
      const text = document.querySelector<HTMLElement>('wc-shadcn-select-item-text')!;
      expect(text.textContent).toBe('Web Components');
      expect(text.style.minWidth).toBe('0');
      expect(text.style.flex).toBe('1 1 auto');
      expect(text.style.whiteSpace).toBe('normal');
      expect(text.style.overflowWrap).toBe('anywhere');
      expect(text.closest('wc-shadcn-select-viewport')).not.toBeNull();
      expect(text.closest('wc-shadcn-select-surface')).not.toBeNull();
    }
    initSiteShadcnControls(document);
    await settle();
    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(value.textContent).toBe('Web Components');
    expect(value.style.whiteSpace).toBe('normal');
    expect(trigger.getAttribute('data-pui-style')).toContain(
      family === 'brutalist' ? 'border-black' : 'border-transparent'
    );
    expect(trigger.getAttribute('data-pui-style')!.includes('shadow-[4px_4px_0_0_#000]')).toBe(
      family === 'brutalist'
    );
  }
);

it('bounds the existing local adapter field without clipping enlarged value text', async () => {
  document.body.innerHTML = `<div data-adapter-select><wc-shadcn-select-root data-site-select-root data-site-initial-value="wc">
    <wc-shadcn-select-trigger><wc-shadcn-select-value></wc-shadcn-select-value></wc-shadcn-select-trigger>
    <wc-shadcn-select-content><wc-shadcn-select-item data-value="wc">Web Components</wc-shadcn-select-item></wc-shadcn-select-content>
    </wc-shadcn-select-root></div>`;
  initSiteShadcnControls(document);
  await settle();
  const root = document.querySelector<HTMLElement>('wc-shadcn-select-root')!;
  const trigger = document.querySelector<HTMLElement>('wc-shadcn-select-trigger')!;
  const value = document.querySelector<HTMLElement>('wc-shadcn-select-value')!;
  expect(root.style.width).toBe('100%');
  expect(trigger.style.minWidth).toBe('0');
  expect(trigger.style.maxWidth).toBe('100%');
  expect(trigger.style.height).toBe('auto');
  expect(value.style.whiteSpace).toBe('normal');
  expect(value.style.overflowWrap).toBe('anywhere');
  expect(trigger.getAttribute('data-pui-style')).toContain('border');
});

it('maps a legacy ghost alias to the existing public Brutalist surface variant', async () => {
  registerSiteShadcnControls();
  const header = document.createElement('header');
  header.dataset.siteHeader = '';
  header.innerHTML =
    '<wc-site-brutalist-button data-site-button data-variant="ghost" data-size="icon">Menu</wc-site-brutalist-button>';
  const button = header.querySelector<HTMLElement>('wc-site-brutalist-button')!;
  const projectStyle = vi.spyOn(button.style, 'setProperty');
  document.body.replaceChildren(header);
  initSiteShadcnControls(document);
  await settle();
  const tokens = styleTokens(button);
  expect(button.getAttribute('role')).toBe('button');
  expect(tokens).toContain('border-black');
  expect(tokens).toContain('bg-secondary-background');
  expect(tokens).toContain('shadow-[4px_4px_0_0_#000]');
  expect(projectStyle).toHaveBeenCalledWith('width', 'var(--site-header-icon-size, 2.75rem)', '');
});

it('retains the Bootstrap theme command intent when its public size has normalized to default', async () => {
  document.body.innerHTML =
    '<header data-site-header><wc-site-duostrap-button data-site-button data-theme-toggle data-header-button-size="icon" data-variant="default" data-size="default">Theme</wc-site-duostrap-button></header>';
  initSiteShadcnControls(document);
  await settle();
  const button = document.querySelector<HTMLElement>('wc-site-duostrap-button')!;
  expect(button).toBeInstanceOf(DuostrapButton);
  const tokens = styleTokens(button);
  expect(button.getAttribute('role')).toBe('button');
  expect(tokens).toContain('bg-transparent');
  expect(tokens).toContain('text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)]');
  expect(tokens.some((token) => token.includes('linear-gradient'))).toBe(false);
  expect(tokens).toContain('shadow-none');
  const identity = button;
  initSiteShadcnControls(document);
  await settle();
  expect(document.querySelector('wc-site-duostrap-button')).toBe(identity);
  expect(styleTokens(button)).toEqual(tokens);
});

it.each(['react', 'vue', 'vue2'])(
  'reads saved %s before the first Adapter Select props are projected',
  async (saved) => {
    registerSiteShadcnControls();
    localStorage.setItem('preferred-prototypes-adapter', saved);
    document.body.innerHTML = `<div><wc-shadcn-select-root data-site-select-root data-adapter-select-root data-site-initial-value="wc"><wc-shadcn-select-trigger><wc-shadcn-select-value>Runtime</wc-shadcn-select-value></wc-shadcn-select-trigger><wc-shadcn-select-content>${['wc', 'react', 'vue', 'vue2'].map((value) => `<wc-shadcn-select-item data-value="${value}" data-text-value="${value}">${value}</wc-shadcn-select-item>`).join('')}</wc-shadcn-select-content></wc-shadcn-select-root></div>`;
    try {
      initSiteShadcnControls(document);
      await settle();
      expect(
        selectValue(document.querySelector<SiteSelectRoot>('[data-adapter-select-root]')!)
      ).toBe(saved);
    } finally {
      localStorage.clear();
      document.body.replaceChildren();
    }
  }
);

it.each(['shadcn', 'brutalist'] as const)(
  '%s preserves a focused native locale destination until the reader leaves it',
  async (family) => {
    registerSiteShadcnControls();
    const css = document.createElement('style');
    const source = (await import('node:fs')).readFileSync(
      'apps/www/src/components/override/LanguageSelect.astro',
      'utf8'
    );
    css.textContent = source.match(/<style>([\s\S]*?)<\/style>/)![1]!;
    document.head.append(css);
    document.body.innerHTML = `<div class="language-select-wrapper"><wc-${family}-select-root data-site-select-root data-site-initial-value="zh-cn"><wc-${family}-select-trigger data-site-select-trigger><wc-${family}-select-value></wc-${family}-select-value></wc-${family}-select-trigger><wc-${family}-select-content><wc-${family}-select-item data-value="zh-cn" data-text-value="简体中文">简体中文</wc-${family}-select-item><wc-${family}-select-item data-value="en" data-text-value="English">English</wc-${family}-select-item></wc-${family}-select-content></wc-${family}-select-root><span class="language-select-fallback" data-site-select-fallback><a href="/en/">English</a></span></div><div data-slot></div><button data-outside>Outside</button>`;
    const wrapper = document.querySelector<HTMLElement>('.language-select-wrapper')!;
    const root = wrapper.querySelector<SiteSelectRoot>('[data-site-select-root]')!;
    const fallback = wrapper.querySelector<HTMLElement>('[data-site-select-fallback]')!;
    const link = fallback.querySelector<HTMLAnchorElement>('a')!;
    try {
      link.focus();
      initSiteShadcnControls(document);
      await settle();
      expect(getComputedStyle(fallback).display).not.toBe('none');
      expect(getComputedStyle(root).display).toBe('none');
      expect(document.activeElement).toBe(link);
      expect(root.nextElementSibling).toBe(fallback);
      expect(link.getAttribute('href')).toBe('/en/');
      const second = document.createElement('a');
      second.href = '/zh-cn/';
      second.textContent = 'Another native destination';
      fallback.append(second);
      second.focus();
      await settle();
      expect(root.dataset.siteSelectFallbackRetained).toBe('true');
      expect(document.activeElement).toBe(second);
      link.focus();
      // Surface publication may produce transient focusout while moving the
      // same native subtree; restoration in that publication retains the lease.
      link.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      document.querySelector('[data-slot]')!.append(wrapper);
      link.focus();
      await settle();
      expect(getComputedStyle(fallback).display).not.toBe('none');
      expect(document.activeElement).toBe(link);
      expect(wrapper.querySelector('[data-site-select-root]')).toBe(root);
      expect(root.nextElementSibling).toBe(fallback);
      const outside = document.querySelector<HTMLButtonElement>('[data-outside]')!;
      outside.focus();
      await settle();
      expect(getComputedStyle(fallback).display).toBe('none');
      expect(getComputedStyle(root).display).not.toBe('none');
      expect(document.activeElement).toBe(outside);
      initSiteShadcnControls(document);
      await settle();
      expect(root.hasAttribute('data-site-select-fallback-retained')).toBe(false);
      expect(selectValue(root)).toBe('zh-cn');
    } finally {
      css.remove();
      document.body.replaceChildren();
    }
  }
);

it('does not retain an unfocused locale fallback or take focus from another owner', async () => {
  registerSiteShadcnControls();
  document.body.innerHTML = `<div><wc-shadcn-select-root data-site-select-root><wc-shadcn-select-trigger data-site-select-trigger></wc-shadcn-select-trigger></wc-shadcn-select-root><span data-site-select-fallback><a href="/en/">English</a></span></div><button data-outside>Outside</button>`;
  const outside = document.querySelector<HTMLButtonElement>('[data-outside]')!;
  outside.focus();
  initSiteShadcnControls(document);
  await settle();
  expect(document.querySelector('[data-site-select-fallback-retained]')).toBeNull();
  expect(document.activeElement).toBe(outside);
  document.body.replaceChildren();
});

it('recognizes supported values and re-applies item props while SelectContent is portaled', async () => {
  registerSiteShadcnControls();
  document.body.innerHTML = `<header data-site-header data-docs-site-header><div data-adapter-select>
    <wc-shadcn-select-root data-site-select-root data-adapter-select-root data-site-initial-value="wc">
      <wc-shadcn-select-trigger><wc-shadcn-select-value></wc-shadcn-select-value></wc-shadcn-select-trigger>
      <wc-shadcn-select-content data-site-select-content>
        <wc-shadcn-select-surface><wc-shadcn-select-viewport>
          <wc-shadcn-select-item data-value="wc" data-text-value="Web Components"><wc-shadcn-select-item-text>Web Components</wc-shadcn-select-item-text></wc-shadcn-select-item>
          <wc-shadcn-select-item data-value="react" data-text-value="React"><wc-shadcn-select-item-text>React</wc-shadcn-select-item-text></wc-shadcn-select-item>
        </wc-shadcn-select-viewport></wc-shadcn-select-surface>
      </wc-shadcn-select-content>
    </wc-shadcn-select-root>
  </div></header>`;

  const root = document.querySelector<SiteSelectRoot>('[data-site-select-root]')!;
  const trigger = root.querySelector<HTMLElement>('wc-shadcn-select-trigger')!;
  const content = root.querySelector<HTMLElement>('wc-shadcn-select-content')!;
  const reactItem = content.querySelector<SiteSelectRoot>(
    'wc-shadcn-select-item[data-value="react"]'
  )!;
  const reactText = reactItem.querySelector<SiteSelectRoot>('wc-shadcn-select-item-text')!;

  try {
    initSiteShadcnControls(document);
    await settle();
    trigger.click();
    await settle();

    expect(root.getExposes?.().open?.get?.()).toBe(true);
    expect(content.parentElement).toBe(document.body);
    expect(root.contains(content)).toBe(false);
    expect(supportsSiteSelectValue(root, 'wc')).toBe(true);
    expect(supportsSiteSelectValue(root, 'react')).toBe(true);
    expect(supportsSiteSelectValue(root, 'vue2')).toBe(false);

    const itemReplay = vi.spyOn(reactItem, 'setProps');
    const textReplay = vi.spyOn(reactText, 'setProps');
    initSiteShadcnControls(document);
    await settle();

    expect(itemReplay).toHaveBeenCalledWith(
      expect.objectContaining({ value: 'react', textValue: 'React', disabled: false })
    );
    expect(textReplay).toHaveBeenCalledWith(
      expect.objectContaining({
        surfaceStyle: expect.objectContaining({ whiteSpace: 'normal' }),
      })
    );
  } finally {
    document.body.replaceChildren();
  }
});
