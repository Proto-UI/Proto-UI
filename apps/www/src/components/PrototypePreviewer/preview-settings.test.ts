import { afterEach, expect, it, vi } from 'vitest';
import { initPreviewer } from './previewer-client';
import { WEBSITE_SHADCN_THEME_TOKENS } from './projection-theme';
import { currentRuntime, previewerFixture } from './previewer-test-fixture';

type Root = HTMLElement & { __previewer__: { destroy(): Promise<void> } };
const roots: Root[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await root.__previewer__.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.previewEngine;
});

async function mount(runtime: 'wc' | 'react') {
  const root = previewerFixture('shadcn') as Root;
  root.dataset.previewerId = `settings-${roots.length}`;
  root.insertAdjacentHTML(
    'beforeend',
    '<div data-preview-engine></div><div data-preview-look><p data-preview-engine-note></p></div>'
  );
  for (const target of [root, root.querySelector<HTMLElement>('.host')!])
    for (const token of WEBSITE_SHADCN_THEME_TOKENS)
      target.style.setProperty(`--pui-${token}`, token.startsWith('radius') ? '4px' : '#ffffff');
  document.body.append(root);
  roots.push(root);
  initPreviewer({
    root,
    demoId: 'demo-shadcn-button',
    initialRuntime: runtime,
    runtimeList: ['wc', 'react'],
    demoProps: {},
  });
  await vi.waitFor(() => expect(currentRuntime(root)).toBe(runtime), { timeout: 10000 });
  await vi.waitFor(() => expect(root.querySelector('[data-value=adapter]')).toBeTruthy());
  return root;
}
const engine = (root: Root) =>
  root.querySelector<HTMLElement>('[data-preview-segments=engine] [aria-pressed=true]')?.dataset
    .value;
const tags = (root: Root) =>
  [...root.querySelectorAll('.host *')].map(({ localName }) => localName).join(' ');

it.each([true, false])(
  'draws a demo with the compiler, and with the Adapter alone after a choice (storage: %s)',
  async (stores) => {
    const root = await mount('wc');
    const peer = await mount('wc');
    // Where the page may not store anything, the choice still holds for every preview.
    if (!stores)
      vi.stubGlobal('localStorage', {
        getItem: () => null,
        setItem() {
          throw new Error('denied');
        },
      });
    expect(engine(root)).toBe('compiler');
    await vi.waitFor(() => expect(tags(root)).toContain('wc-shadcn-button'));
    expect(tags(root)).not.toContain('wc-adapter-shadcn-button');

    root.querySelector<HTMLElement>('[data-value=adapter]')!.click();
    for (const each of [root, peer]) {
      await vi.waitFor(() => expect(tags(each)).toContain('wc-adapter-shadcn-button'), 10000);
      expect(tags(each)).not.toContain('wc-shadcn-button');
      expect(engine(each)).toBe('adapter');
    }
    expect(localStorage.getItem('preview-engine')).toBe(stores ? 'adapter' : null);
    // A choice, so it does not count as a gap of the compiler.
    expect(root.querySelector('[data-preview-engine-note]')!.textContent).toBe('');
  },
  30000
);

it('keeps the choice for the next preview, in a framework too', async () => {
  localStorage.setItem('preview-engine', 'adapter');
  const root = await mount('react');
  expect(engine(root)).toBe('adapter');
  expect(root.querySelector('.host button, .host [role=button]')).toBeTruthy();
}, 30000);
