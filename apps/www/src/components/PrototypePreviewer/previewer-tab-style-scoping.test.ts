import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const components = 'apps/www/src/components/PrototypePreviewer';
const previewer = `${components}/PrototypePreviewer.astro`;

function selectorsWith(file: string, property: string) {
  const source = readFileSync(file, 'utf8');
  const css = file.endsWith('.astro') ? source.split('<style>')[1]!.split('</style>')[0]! : source;
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*?)\}/g)]
    .filter(([, , body]) => body!.includes(property))
    .flatMap(([, selectors]) => selectors!.split(','))
    .map((s) => s.trim().replace(/:global\((.*?)\)/g, '$1'));
}

// Runtime Tabs owns its active panel. A demo's own tablist therefore shares
// the runtime root, including on pages that also offer native WebAssembly.
describe.each([false, true])('runtime tab styles with profile toolbar %s', (toolbar) => {
  function fixture() {
    const root = document.createElement('div');
    root.id = 'wasm-preview';
    const list = '<div data-runtime-tablist role="tablist"><button role="tab">React</button></div>';
    root.innerHTML = `
      <div class="proto-previewer" data-native-targets="gpui flutter">
        <div data-runtime-tabs-root>
          ${toolbar ? `<div data-runtime-toolbar>${list}<select></select></div>` : list}
          <div role="tabpanel">
            <div class="host">
              <div role="tablist"><div><button role="tab">Demo</button></div></div>
            </div>
          </div>
        </div>
      </div>`;
    return root;
  }

  it('preserves the layout of demo tab wrappers', () => {
    const root = fixture();
    const wrapper = root.querySelector('.host [role="tablist"] > div')!;
    expect(wrapper).toBeTruthy();
    for (const selector of selectorsWith(previewer, 'display: contents'))
      expect(wrapper.matches(selector)).toBe(false);
  });

  it.each([
    ['apps/www/src/styles/code-surfaces.css', 'scrollbar-width: none'],
    [previewer, 'scrollbar-width: thin'],
    [`${components}/NativeToggle.astro`, 'flex-wrap: wrap'],
  ])('limits %s (%s) to the runtime strip', (file, property) => {
    const root = fixture();
    const list = root.querySelector('[data-runtime-tablist]')!;
    const demoList = root.querySelector('.host [role="tablist"]')!;
    const selectors = selectorsWith(file, property);
    expect(selectors.some((selector) => list.matches(selector))).toBe(true);
    for (const selector of selectors) expect(demoList.matches(selector), selector).toBe(false);
  });
});
