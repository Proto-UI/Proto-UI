import { afterEach, expect, it, vi } from 'vitest';
import { BaseButton } from '../generated/compiled/wc/base-button';
import { initCodeFileBrowsers, initStandaloneCodeFileBrowsers } from './code-file-browser-client';
afterEach(() => {
  document.dispatchEvent(new Event('astro:before-swap'));
  document.body.replaceChildren();
  document.documentElement.scrollTop = 0;
  sessionStorage.removeItem('proto-ui:code-files:wide');
  sessionStorage.removeItem('proto-ui:code-files:narrow');
  vi.restoreAllMocks();
});
function fixture() {
  document.body.innerHTML = `<section data-standalone-file-browser data-code-file-browser><nav data-code-file-tabs aria-label="Files">
    <span data-code-directory-path="proto-ui"></span><span data-code-directory-path="proto-ui/empty"></span>
    <a href="#config" id="config-link" aria-controls="config" data-code-file-tab data-code-file-path="proto-ui/config.json" data-code-file-selected="true">config.json</a>
    <a href="#css" id="css-link" aria-controls="css" data-code-file-tab data-code-file-path="src/style.css">style.css</a>
    </nav><figure id="config" data-code-file-panel aria-labelledby="config-link"><pre>config exact</pre></figure>
    <figure id="css" data-code-file-panel aria-labelledby="css-link" hidden><pre>css exact</pre></figure></section>`;
}
it('selects real files without host preference coupling or source replacement, and cleans up', async () => {
  fixture();
  const sources = [...document.querySelectorAll('pre')];
  initStandaloneCodeFileBrowsers();
  initStandaloneCodeFileBrowsers();
  expect(document.querySelectorAll('[role="tree"]')).toHaveLength(1);
  const tree = document.querySelector('[role="tree"]')!;
  tree.dispatchEvent(new CustomEvent('valueChange', { detail: { value: 'src/style.css' } }));
  await Promise.resolve();
  expect(document.querySelector<HTMLElement>('#css')!.hidden).toBe(false);
  expect(document.querySelector<HTMLElement>('#config')!.hidden).toBe(true);
  expect([...document.querySelectorAll('pre')]).toEqual(sources);
  document.dispatchEvent(new Event('astro:before-swap'));
  expect(document.querySelector('[role="tree"]')).toBeNull();
  expect(document.querySelector<HTMLElement>('nav')!.hidden).toBe(false);
  expect(
    [...document.querySelectorAll<HTMLElement>('figure')].every((panel) => !panel.hidden)
  ).toBe(true);
});
it('selects the declared source when file links are reordered independently of panels', () => {
  fixture();
  const list = document.querySelector('nav')!;
  list.prepend(document.querySelector('#css-link')!);
  initStandaloneCodeFileBrowsers();
  const tree = document.querySelector('[role="tree"]')!;
  tree.dispatchEvent(new CustomEvent('valueChange', { detail: { value: 'src/style.css' } }));
  expect(document.querySelector<HTMLElement>('#css')!.hidden).toBe(false);
  expect(document.querySelector<HTMLElement>('#config')!.hidden).toBe(true);
  expect(document.querySelector('#css')!.getAttribute('aria-labelledby')).toBe('css-link-tree');
});

it('keeps every source reachable if real Tree admission fails', () => {
  fixture();
  const get = Element.prototype.getAttribute;
  vi.spyOn(Element.prototype, 'getAttribute').mockImplementation(function (
    this: Element,
    name: string
  ) {
    return name === 'role' && this.localName.endsWith('tree-item') ? null : get.call(this, name);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  initStandaloneCodeFileBrowsers();
  expect(document.querySelector('[role="tree"]')).toBeNull();
  expect(document.querySelector<HTMLElement>('nav')!.hidden).toBe(false);
  expect(
    [...document.querySelectorAll<HTMLElement>('figure')].every((panel) => !panel.hidden)
  ).toBe(true);
  expect(document.querySelector('a')?.hasAttribute('aria-selected')).toBe(false);
});

it('restores the selected source when a focused fallback can later acquire the Tree', () => {
  fixture();
  const root = document.querySelector<HTMLElement>('[data-code-file-browser]')!;
  const config = document.querySelector<HTMLElement>('#config-link')!;
  const css = document.querySelector<HTMLElement>('#css-link')!;
  config.dataset.codeFileSelected = 'false';
  css.dataset.codeFileSelected = 'true';
  css.focus();
  initStandaloneCodeFileBrowsers();
  expect(root.hasAttribute('data-file-browser-fallback')).toBe(true);
  expect([...root.querySelectorAll<HTMLElement>('figure')].every((panel) => !panel.hidden)).toBe(
    true
  );

  css.blur();
  initStandaloneCodeFileBrowsers();
  expect(root.hasAttribute('data-file-browser-fallback')).toBe(false);
  expect(root.dataset.fileBrowserInit).toBe('1');
  expect(document.querySelector<HTMLElement>('#config')!.hidden).toBe(true);
  expect(document.querySelector<HTMLElement>('#css')!.hidden).toBe(false);
  expect(
    root
      .querySelector('[role="treeitem"][aria-selected="true"]')
      ?.getAttribute('data-code-tree-path')
  ).toBe('src/style.css');
});

it('reveals native file focus inside the actual bounded viewport after its content is wrapped', () => {
  document.body.innerHTML = `<section data-code-file-browser><aside data-code-files>
    <div data-code-tree-scroll data-code-scroll-root><div data-code-content>
      <nav data-code-file-tabs><a href="#first" data-code-file-tab>first.ts</a>
      <a href="#last" data-code-file-tab>last.ts</a></nav>
    </div></div></aside></section>`;
  const viewport = document.querySelector<HTMLElement>('[data-code-tree-scroll]')!;
  const content = document.querySelector<HTMLElement>('[data-code-content]')!;
  const [first, last] = [...document.querySelectorAll<HTMLAnchorElement>('a')];
  Object.defineProperties(viewport, {
    clientHeight: { value: 100 },
    clientWidth: { value: 200 },
  });
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 200, 100));
  vi.spyOn(last, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 140, 200, 44));
  first.focus();
  initCodeFileBrowsers();
  initCodeFileBrowsers();
  document.documentElement.scrollTop = 37;

  // Native host navigation deliberately prevents the browser from moving the page.
  last.focus({ preventScroll: true });
  expect(viewport.scrollTop).toBe(64);
  expect(content.scrollTop).toBe(0);
  expect(document.documentElement.scrollTop).toBe(37);

  vi.spyOn(first, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, -20, 200, 44));
  first.focus({ preventScroll: true });
  expect(viewport.scrollTop).toBe(24);
  expect(document.documentElement.scrollTop).toBe(37);
});

it('collapses and expands the left file panel via toggle controls and moves focus cleanly', () => {
  document.body.innerHTML = `<section data-code-file-browser>
    <aside id="ex-files" data-code-files>
      <wc-base-button data-code-files-toggle="collapse" aria-controls="ex-files" aria-expanded="true" aria-label="Hide files">Hide</wc-base-button>
      <nav data-code-file-tabs><a href="#p0" data-code-file-tab>main.ts</a></nav>
    </aside>
    <div data-code-file-source>
      <figure id="p0" data-code-file-panel>
        <figcaption data-code-file-header>
          <wc-base-button data-code-files-toggle="expand" aria-controls="ex-files" aria-expanded="true" aria-label="Show files">Files</wc-base-button>
        </figcaption>
        <pre>code</pre>
      </figure>
    </div>
  </section>`;
  const browser = document.querySelector<HTMLElement>('[data-code-file-browser]')!;
  const files = browser.querySelector<HTMLElement>('[data-code-files]')!;
  const collapseBtn = browser.querySelector<BaseButton>('[data-code-files-toggle="collapse"]')!;
  const expandBtn = browser.querySelector<BaseButton>('[data-code-files-toggle="expand"]')!;

  initCodeFileBrowsers();
  expect(collapseBtn).toBeInstanceOf(BaseButton);
  expect(collapseBtn.getAttribute('role')).toBe('button');
  expect(collapseBtn.getAttribute('aria-label')).toBe('Hide files');
  expect(expandBtn.getAttribute('aria-label')).toBe('Show files');
  expect(browser.dataset.filesCollapsed).toBe('false');
  expect(files.hidden).toBe(false);

  collapseBtn.focus();
  collapseBtn.click();
  expect(browser.dataset.filesCollapsed).toBe('true');
  expect(files.hidden).toBe(true);
  expect(collapseBtn.getAttribute('aria-expanded')).toBe('false');
  expect(expandBtn.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(expandBtn);

  expandBtn.click();
  expect(browser.dataset.filesCollapsed).toBe('false');
  expect(files.hidden).toBe(false);
  expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');
  expect(expandBtn.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(collapseBtn);
});

it('honors disabled file controls and commits Enter and Space once each', async () => {
  document.body.innerHTML = `<section data-code-file-browser>
    <aside data-code-files><wc-base-button data-code-files-toggle="collapse">Hide</wc-base-button></aside>
    <figure data-code-file-panel><wc-base-button data-code-files-toggle="expand">Files</wc-base-button></figure>
  </section>`;
  initCodeFileBrowsers();
  const files = document.querySelector<HTMLElement>('[data-code-files]')!;
  const collapse = document.querySelector<BaseButton>('[data-code-files-toggle="collapse"]')!;
  const expand = document.querySelector<BaseButton>('[data-code-files-toggle="expand"]')!;
  const save = vi.spyOn(sessionStorage, 'setItem');
  collapse.disabled = true;
  await Promise.resolve();
  expect(collapse.tabIndex).toBe(-1);
  expect(collapse.getAttribute('aria-disabled')).toBe('true');
  collapse.click();
  collapse.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(files.hidden).toBe(false);
  expect(save).not.toHaveBeenCalled();

  collapse.disabled = false;
  await Promise.resolve();
  collapse.focus();
  collapse.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(files.hidden).toBe(true);
  expect(document.activeElement).toBe(expand);
  expect(sessionStorage.getItem('proto-ui:code-files:wide')).toBe('true');
  expand.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  expect(files.hidden).toBe(true);
  expand.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
  expect(files.hidden).toBe(false);
  expect(document.activeElement).toBe(collapse);
  expect(sessionStorage.getItem('proto-ui:code-files:wide')).toBe('false');
  expect(save.mock.calls).toEqual([
    ['proto-ui:code-files:wide', 'true'],
    ['proto-ui:code-files:wide', 'false'],
  ]);
});

it('starts collapsed by default on narrow viewports or narrow containers', () => {
  document.body.innerHTML = `<section data-code-file-browser>
    <aside id="narrow-files" data-code-files>
      <wc-base-button data-code-files-toggle="collapse" aria-controls="narrow-files" aria-expanded="true">Hide</wc-base-button>
    </aside>
    <div data-code-file-source>
      <figure id="np0" data-code-file-panel>
        <wc-base-button data-code-files-toggle="expand" aria-controls="narrow-files" aria-expanded="true">Files</wc-base-button>
      </figure>
    </div>
  </section>`;
  const browser = document.querySelector<HTMLElement>('[data-code-file-browser]')!;
  const files = browser.querySelector<HTMLElement>('[data-code-files]')!;
  vi.spyOn(browser, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 480, 320));

  initCodeFileBrowsers();
  expect(browser.dataset.filesCollapsed).toBe('true');
  expect(files.hidden).toBe(true);
  expect(
    browser.querySelector('[data-code-files-toggle="expand"]')?.getAttribute('aria-expanded')
  ).toBe('false');
});

it('restores user choices independently across layout changes and page swaps', () => {
  const markup = `<section data-code-file-browser>
    <aside data-code-files><wc-base-button data-code-files-toggle="collapse">Hide</wc-base-button></aside>
    <figure data-code-file-panel><wc-base-button data-code-files-toggle="expand">Files</wc-base-button></figure>
  </section>`;
  let width = 720;
  const mount = () => {
    document.body.innerHTML = markup;
    const browser = document.querySelector<HTMLElement>('section')!;
    vi.spyOn(browser, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 0, width, 320)
    );
    initCodeFileBrowsers();
    return browser;
  };
  const first = mount();
  expect(first.dataset.filesCollapsed).toBe('false');
  width = 420;
  window.dispatchEvent(new Event('resize'));
  expect(first.dataset.filesCollapsed).toBe('true');
  first.querySelector<HTMLElement>('[data-code-files-toggle="expand"]')!.click();
  expect(first.dataset.filesCollapsed).toBe('false');
  width = 720;
  window.dispatchEvent(new Event('resize'));
  first.querySelector<HTMLElement>('[data-code-files-toggle="collapse"]')!.click();
  document.dispatchEvent(new Event('astro:before-swap'));
  const second = mount();
  expect(second.dataset.filesCollapsed).toBe('true');
  width = 420;
  window.dispatchEvent(new Event('resize'));
  expect(second.dataset.filesCollapsed).toBe('false');
  expect(first.dataset.filesCollapsed).toBe('true');
});

it('does not move focus from another example when an instance initializes', () => {
  document.body.innerHTML = `<section data-code-file-browser>
    <figure data-code-file-panel><wc-base-button tabindex="0" data-code-files-toggle="expand">Files</wc-base-button></figure>
  </section><section data-code-file-browser>
    <aside data-code-files><wc-base-button data-code-files-toggle="collapse">Hide</wc-base-button></aside>
  </section>`;
  const focused = document.querySelector<HTMLElement>('figure [data-code-files-toggle]')!;
  focused.focus();
  initCodeFileBrowsers();
  expect(document.activeElement).toBe(focused);
});

it('keeps toggles usable when session storage is blocked', () => {
  vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
    throw new Error('Storage denied');
  });
  document.body.innerHTML = `<section data-code-file-browser>
    <aside data-code-files><wc-base-button data-code-files-toggle="collapse">Hide</wc-base-button></aside>
    <figure data-code-file-panel><wc-base-button data-code-files-toggle="expand">Files</wc-base-button></figure>
  </section>`;
  initCodeFileBrowsers();
  document.querySelector<HTMLElement>('aside [data-code-files-toggle]')!.click();
  expect(document.querySelector('aside')!.hidden).toBe(true);
  vi.restoreAllMocks();
});
