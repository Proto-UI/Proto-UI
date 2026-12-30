import { afterEach, expect, it, vi } from 'vitest';
import { SHADCN_STYLE_IDS } from '@proto.ui/prototypes-shadcn/style-scope';
import { initPreviewer } from './previewer-client';
import { currentRuntime, previewerFixture } from './previewer-test-fixture';
import { WEBSITE_SHADCN_THEME_TOKENS } from './projection-theme';
import { prepareProfileDemo, syncProfileSource } from './preview-profile';
import { highlightCode } from './code-highlight';
import { codeMap } from '../../content/docs/demo_components/tabs/tabsCode';
import tabs from '../../content/docs/demo_components/tabs/demo-shadcn-tabs.demo';
import nova from '../../content/docs/demo_components/tabs/demo-shadcn-tabs-preset-nova.demo';
import compact from '../../content/docs/demo_components/card/demo-shadcn-card-density.demo';
import composite from '../../content/docs/demo_components/accordion/demo-shadcn-accordion-card.demo';

type Root = HTMLElement & { __previewer__: { destroy(): Promise<void>; reload(): Promise<void> } };
const roots: Root[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await root.__previewer__.destroy();
  document.body.replaceChildren();
  localStorage.clear();
});

it('keeps profile restrictions with the authored composition and preserves the cached tree', () => {
  expect(
    prepareProfileDemo({ type: 'demo', root: { kind: 'proto', prototypeId: 'base-button' } })
  ).toBeUndefined();
  expect(prepareProfileDemo(composite)?.presets).toEqual(['rhea', 'luma', 'new-york-v4']);
  expect(prepareProfileDemo(compact)?.presets).toEqual(['rhea', 'luma']);
  expect(prepareProfileDemo(nova)?.value).toBe('nova');
  expect(prepareProfileDemo(tabs, 'nova')?.value).toBe('nova');
  expect(prepareProfileDemo(tabs)?.value).toBe('rhea');
  expect(tabs.root.props.styleProfile).toBe('rhea');
});

for (const [runtime, lang] of [
  ['wc', 'html'],
  ['react', 'tsx'],
  ['vue', 'vue'],
  ['vue2', 'vue'],
] as const) {
  it(`${runtime}: changes real highlighted profile inputs and Copy without rewriting the snippet`, async () => {
    const content = document.createElement('div');
    const source = codeMap[runtime]!['demo-shadcn-tabs']!;
    content.innerHTML = await highlightCode(source, lang);
    const code = content.querySelector('code')!;
    const first = code.firstElementChild;
    for (const profile of ['new-york-v4', 'nova', 'rhea'] as const) {
      syncProfileSource(code, 'rhea', profile);
      const expected = source.replaceAll('rhea', profile);
      expect(code.textContent).toBe(expected);
      expect(code.dataset.rawCode).toBe(expected);
      expect(code.firstElementChild).toBe(first);
    }
  });
}

it('keeps literal content, dynamic bindings and unrelated attributes intact across split tokens', () => {
  const code = document.createElement('code');
  code.innerHTML = `style-profile="<span>rh</span>ea" rhea data-style-profile="rhea" :styleProfile="rhea" { styleProfile: 'rhea' }`;
  syncProfileSource(code, 'rhea', 'nova');
  expect(code.textContent).toBe(
    `style-profile="nova" rhea data-style-profile="rhea" :styleProfile="rhea" { styleProfile: 'nova' }`
  );
  expect(code.dataset.rawCode).toBe(code.textContent);
});

it('retains a nested explicit override even after caching a matching outer choice', () => {
  const content = document.createElement('div');
  content.innerHTML = '<code>styleProfile="rhea" styleProfile="nova"</code>';
  syncProfileSource(content.querySelector('code')!, 'rhea', 'nova');
  content.innerHTML = content.innerHTML;
  syncProfileSource(content.querySelector('code')!, 'rhea', 'lyra');
  expect(content.textContent).toBe('styleProfile="lyra" styleProfile="nova"');
});

async function mount(demoId = 'demo-shadcn-tabs') {
  const root = previewerFixture('shadcn') as Root;
  const label = `preset-${roots.length}`;
  root.dataset.previewerId = label;
  root.insertAdjacentHTML(
    'beforeend',
    `<div data-preview-profile></div>
    <div data-code-shell><div data-code-content><code>style-profile="rhea"</code></div></div>`
  );
  for (const target of [root, root.querySelector<HTMLElement>('.host')!])
    for (const token of WEBSITE_SHADCN_THEME_TOKENS)
      target.style.setProperty(`--pui-${token}`, token.startsWith('radius') ? '4px' : '#ffffff');
  document.body.append(root);
  roots.push(root);
  initPreviewer({
    root,
    demoId,
    initialRuntime: 'wc',
    runtimeList: ['wc', 'vue'],
    demoProps: {},
  });
  await vi.waitFor(() => expect(currentRuntime(root), root.textContent ?? '').toBe('wc'), {
    timeout: 10000,
  });
  const mount = root.querySelector<HTMLElement>('[data-preview-profile]')!;
  const items = () => [...mount.querySelectorAll<HTMLElement>('[data-value]')];
  const control = {
    get element() {
      return mount.querySelector<HTMLElement>('[data-preview-segments="styleProfile"]');
    },
    get values() {
      return items().map((item) => item.dataset.value);
    },
    get value() {
      return items().find((item) => item.getAttribute('aria-pressed') === 'true')?.dataset.value;
    },
    get disabled() {
      return control.element?.getAttribute('aria-disabled') === 'true';
    },
    pick: (value: string) =>
      items()
        .find((item) => item.dataset.value === value)!
        .click(),
  };
  await vi.waitFor(() => {
    expect(control.value).toBe('rhea');
    expect(control.disabled).toBe(false);
  });
  expect(control.element!.getAttribute('aria-label')).toBeTruthy();
  expect(mount.closest('[role=tablist]')).toBeNull();
  return { root, control };
}

it('a real local choice keeps the selected tab, sibling preview and runtime independent', async () => {
  const { root, control } = await mount();
  const peer = await mount();
  const tab = root.querySelectorAll<HTMLElement>('.host [role=tab]')[1]!;
  tab.click();
  await vi.waitFor(() => expect(tab.getAttribute('aria-selected')).toBe('true'));
  expect(control.values).toEqual(SHADCN_STYLE_IDS);
  control.pick('nova');
  await vi.waitFor(() => expect(control.value).toBe('nova'));
  await vi.waitFor(() =>
    expect(tab.getAttribute('data-pui-style')?.split(/\s+/)).toContain('rounded-md')
  );
  expect(tab.isConnected).toBe(true);
  expect(tab.getAttribute('aria-selected')).toBe('true');
  expect(currentRuntime(root)).toBe('wc');
  expect(peer.root.querySelector('code')?.textContent).toBe('style-profile="rhea"');
  expect(peer.control.value).toBe('rhea');
  expect(root.querySelector('code')?.textContent).toBe('style-profile="nova"');
  const omitted = peer.root.querySelector('code')!;
  omitted.textContent = 'actionProfile="rhea"';
  peer.control.pick('luma');
  expect(omitted.textContent).toBe('actionProfile="rhea"');
  expect(peer.root.querySelector('[data-preview-scope-note]')?.textContent).toContain(
    'styleProfile="luma"'
  );
  peer.control.pick('rhea');
  expect(peer.root.querySelector('[data-preview-scope-note]')).toBeNull();
  await root.__previewer__.reload();
  expect(control.value).toBe('nova');
  expect(control.disabled).toBe(false);
  expect(
    root.querySelector('.host [role=tab]')?.getAttribute('data-pui-style')?.split(/\s+/)
  ).toContain('rounded-md');
  await root.__previewer__.destroy();
  expect(control.element).toBeNull();
}, 20000);

it('routes in-demo preset clicks and shortcuts through the live toolbar and copy source', async () => {
  const { root, control } = await mount('demo-shadcn-tabs-profile-switch');
  const host = root.querySelector<HTMLElement>('.host')!;
  const code = root.querySelector('code')!;
  const toolbar = (value: string) => control.pick(value);
  const verify = async (value: string) => {
    await vi.waitFor(() => {
      expect(control.value).toBe(value);
      expect(control.disabled).toBe(false);
      expect(host.textContent).toContain(`Active preset: ${value}`);
      expect(code.dataset.rawCode).toBe(`style-profile="${value}"`);
      expect(code.textContent).toBe(code.dataset.rawCode);
    });
  };
  toolbar('luma');
  await verify('luma');
  host.querySelector<HTMLElement>('[data-demo-ref="profile-nova"]')!.click();
  await verify('nova');
  toolbar('luma');
  await verify('luma');
  host.dispatchEvent(new KeyboardEvent('keydown', { key: '3', altKey: true, bubbles: true }));
  await verify('new-york-v4');
  await root.__previewer__.reload();
  await verify('new-york-v4');
  expect(control.value).toBe('new-york-v4');
}, 20000);
