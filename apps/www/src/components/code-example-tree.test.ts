import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PREFERRED_ADAPTER_KEY } from './adapter-preference';
import { initCodeExamples } from './code-example-client';
import * as tabProjections from './code-example-tabs';
import { codeFileNodes, codeTreeIndent, enhanceCodeExampleTree } from './code-example-tree';

const projections: ReturnType<typeof enhanceCodeExampleTree>[] = [];
afterEach(() => {
  document.dispatchEvent(new Event('astro:before-swap'));
  projections.splice(0).forEach((projection) => projection.destroy());
  document.body.replaceChildren();
  localStorage.removeItem(PREFERRED_ADAPTER_KEY);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function fixture() {
  document.body.innerHTML = `<section data-code-example><nav aria-label="Files">
    <a id="main-file" aria-controls="main" aria-selected="true" data-code-file-path="src/main.ts">src/main.ts</a>
    <a id="html-file" aria-controls="html" aria-selected="false" data-code-file-path="index.html">index.html</a>
  </nav><figure id="main" role="region" aria-labelledby="main-file"><pre>main exact</pre></figure>
  <figure id="html" role="region" aria-labelledby="html-file"><pre>html exact</pre></figure></section>`;
  const list = document.querySelector('nav')!;
  const tabs = [...list.querySelectorAll<HTMLElement>('a')];
  const panels = [...document.querySelectorAll<HTMLElement>('figure')];
  return { list, tabs, panels };
}
describe('CodeExample real file Tree', () => {
  it('builds canonical ancestors and stable depth-first keys without inventing files', () => {
    expect(
      codeFileNodes(['src/a.ts', 'index.html', 'src/lib/b.ts']).map((node) => [
        node.key,
        node.parentKey,
        node.fileIndex,
      ])
    ).toEqual([
      ['src', '', undefined],
      ['src/a.ts', 'src', 0],
      ['src/lib', 'src', undefined],
      ['src/lib/b.ts', 'src/lib', 2],
      ['index.html', '', 1],
    ]);
    for (const paths of [['src', 'src/a.ts'], ['a.ts', 'a.ts'], ['../a.ts'], ['/a.ts']])
      expect(() => codeFileNodes(paths)).toThrow();
  });
  it('uses actual tree semantics and keeps source nodes in place with labelled regions', async () => {
    const { list, tabs, panels } = fixture();
    const parents = panels.map((panel) => panel.parentNode);
    const sources = panels.map((panel) => panel.firstChild);
    const projection = enhanceCodeExampleTree({ list, tabs, panels, onSelect() {} });
    projections.push(projection);
    await Promise.resolve();
    const tree = document.querySelector('[data-code-example-tree]')!;
    expect(tree.querySelectorAll('[data-code-tree-icon="file-code"]')).toHaveLength(2);
    expect(tree.querySelectorAll('[data-code-tree-icon="folder"]')).toHaveLength(1);
    expect(tree.getAttribute('role')).toBe('tree');
    expect(
      [...tree.querySelectorAll('[role="treeitem"]')].map((item) =>
        item.getAttribute('data-code-tree-path')
      )
    ).toEqual(['src', 'src/main.ts', 'index.html']);
    expect(tree.querySelector('[data-code-tree-path="src"]')?.getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(
      tree.querySelector('[data-code-tree-path="src/main.ts"]')?.getAttribute('aria-selected')
    ).toBe('true');
    expect(list.hidden).toBe(true);
    expect(panels.map((panel) => panel.parentNode)).toEqual(parents);
    expect(panels.map((panel) => panel.firstChild)).toEqual(sources);
    expect(panels.map((panel) => panel.getAttribute('aria-labelledby'))).toEqual([
      'main-file-tree',
      'html-file-tree',
    ]);
    projection.destroy();
    expect(list.hidden).toBe(false);
    expect(panels.map((panel) => panel.getAttribute('aria-labelledby'))).toEqual([
      'main-file',
      'html-file',
    ]);
  });
  it('preserves file relationships when the native links and panels have different orders', async () => {
    const { list, tabs, panels } = fixture();
    list.prepend(tabs[1]);
    const onSelect = vi.fn();
    projections.push(
      enhanceCodeExampleTree({
        list,
        tabs: [...list.querySelectorAll<HTMLElement>('a')],
        panels,
        onSelect,
      })
    );
    await Promise.resolve();
    const tree = document.querySelector('[data-code-example-tree]')!;
    const html = tree.querySelector('[data-code-tree-path="index.html"]')!;
    const main = tree.querySelector('[data-code-tree-path="src/main.ts"]')!;
    expect(html.getAttribute('aria-controls')).toBe('html');
    expect(main.getAttribute('aria-controls')).toBe('main');
    expect(panels[0].getAttribute('aria-labelledby')).toBe(main.id);
    expect(panels[1].getAttribute('aria-labelledby')).toBe(html.id);
    tree.dispatchEvent(new CustomEvent('valueChange', { detail: { value: 'index.html' } }));
    expect(onSelect).toHaveBeenCalledWith(0, panels[1]);
  });

  it('retains native controls when more than one file link names the same panel', () => {
    const { list, tabs, panels } = fixture();
    tabs[1].setAttribute('aria-controls', 'main');
    expect(() => enhanceCodeExampleTree({ list, tabs, panels, onSelect() {} })).toThrow(
      'File controls and source panels must match.'
    );
    expect(list.hidden).toBe(false);
    expect(document.querySelector('[data-code-example-tree]')).toBeNull();
    expect(panels.map((panel) => panel.getAttribute('aria-labelledby'))).toEqual([
      'main-file',
      'html-file',
    ]);
  });

  it('routes folder activation to expansion, keeps leaf selection, and ignores nested requests', async () => {
    const { list, tabs, panels } = fixture();
    const onSelect = vi.fn();
    projections.push(enhanceCodeExampleTree({ list, tabs, panels, onSelect }));
    const tree = document.querySelector('[data-code-example-tree]')!;
    const request = (value: string) =>
      tree.dispatchEvent(new CustomEvent('valueChange', { detail: { value } }));
    request('src');
    await Promise.resolve();
    expect(onSelect).not.toHaveBeenCalled();
    expect(tree.querySelector('[data-code-tree-path="src"]')?.getAttribute('aria-expanded')).toBe(
      'false'
    );
    request('src');
    await Promise.resolve();
    expect(
      tree.querySelector('[data-code-tree-path="src/main.ts"]')?.getAttribute('aria-selected')
    ).toBe('true');
    request('index.html');
    await Promise.resolve();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(1, panels[1]);
    expect(
      tree.querySelector('[data-code-tree-path="index.html"]')?.getAttribute('aria-selected')
    ).toBe('true');
    tree.firstElementChild!.dispatchEvent(
      new CustomEvent('valueChange', { bubbles: true, detail: { value: 'src/main.ts' } })
    );
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('select() expands collapsed ancestor folders and scrolls only the tree viewport to reveal the file', async () => {
    document.body.innerHTML = `<section data-code-example><div data-code-tree-scroll><nav aria-label="Files">
      <a id="f0" aria-controls="p0" aria-selected="true" data-code-file-path="proto-ui/components/react/index.ts">index.ts</a>
      <a id="f1" aria-controls="p1" aria-selected="false" data-code-file-path="button.proto.ts">button.proto.ts</a>
    </nav></div>
    <figure id="p0" role="region"><pre>facade</pre></figure>
    <figure id="p1" role="region"><pre>source</pre></figure></section>`;
    const list = document.querySelector('nav')!;
    const tabs = [...list.querySelectorAll<HTMLElement>('a')];
    const panels = [...document.querySelectorAll<HTMLElement>('figure')];
    const viewport = document.querySelector<HTMLElement>('[data-code-tree-scroll]')!;
    Object.defineProperty(viewport, 'clientWidth', { value: 200, configurable: true });
    Object.defineProperty(viewport, 'clientHeight', { value: 100, configurable: true });
    viewport.getBoundingClientRect = () =>
      ({ top: 0, left: 0, right: 200, bottom: 100, width: 200, height: 100 }) as DOMRect;

    const onSelect = vi.fn();
    const projection = enhanceCodeExampleTree({ list, tabs, panels, onSelect });
    projections.push(projection);
    await Promise.resolve();

    const tree = document.querySelector<HTMLElement>('[data-code-example-tree]')!;
    const folder = tree.querySelector<HTMLElement>('[data-code-tree-path="proto-ui"]')!;
    // Collapse the root folder through its real expandedChange event.
    tree.dispatchEvent(new CustomEvent('expandedChange', { detail: { expandedKeys: [] } }));
    await Promise.resolve();
    expect(folder.getAttribute('aria-expanded')).toBe('false');
    expect(tree.querySelector<HTMLElement>('[data-code-tree-children="proto-ui"]')!.hidden).toBe(
      true
    );

    const targetItem = tree.querySelector<HTMLElement>(
      '[data-code-tree-path="proto-ui/components/react/index.ts"]'
    )!;
    targetItem.getBoundingClientRect = () =>
      ({ top: 180, left: 20, right: 140, bottom: 210, width: 120, height: 30 }) as DOMRect;
    const docScrollBefore = document.documentElement.scrollTop;

    projection.select(0);
    await Promise.resolve();
    await Promise.resolve();

    expect(folder.getAttribute('aria-expanded')).toBe('true');
    expect(tree.querySelector<HTMLElement>('[data-code-tree-children="proto-ui"]')!.hidden).toBe(
      false
    );
    expect(targetItem.getAttribute('aria-selected')).toBe('true');
    expect(onSelect).not.toHaveBeenCalled();
    // Reveal scrolled only the tree viewport by target.bottom - (top + clientHeight) = 210 - 100 = 110.
    expect(viewport.scrollTop).toBe(110);
    expect(document.documentElement.scrollTop).toBe(docScrollBefore);
  });
  it('retains native controls on role admission failure and during active fallback focus', () => {
    const { list, tabs, panels } = fixture();
    const original = Element.prototype.getAttribute;
    vi.spyOn(Element.prototype, 'getAttribute').mockImplementation(function (this: Element, name) {
      if (this.localName.endsWith('tree-item') && name === 'role') return null;
      return original.call(this, name);
    });
    expect(() => enhanceCodeExampleTree({ list, tabs, panels, onSelect() {} })).toThrow(
      'native file controls retained'
    );
    expect(list.hidden).toBe(false);
    expect(document.querySelector('[data-code-example-tree]')).toBeNull();
    vi.restoreAllMocks();
    tabs[0].tabIndex = 0;
    tabs[0].focus();
    projections.push(enhanceCodeExampleTree({ list, tabs, panels, onSelect() {} }));
    expect(document.activeElement).toBe(tabs[0]);
    expect(document.querySelector('[data-code-example-tree]')).toBeNull();
  });
});

function codeExampleFixture() {
  localStorage.removeItem(PREFERRED_ADAPTER_KEY);
  document.body.innerHTML = `<section data-code-example data-initial-host="wc">
    <div data-code-toolbar><nav data-code-host-tabs aria-label="Host">
      <a id="host-wc" data-code-host-tab data-code-host="wc" aria-controls="panel-wc">Web Components</a>
      <a id="host-react" data-code-host-tab data-code-host="react" aria-controls="panel-react">React</a>
    </nav></div>
    ${['wc', 'react']
      .map(
        (
          host
        ) => `<section id="panel-${host}" data-code-host-panel data-code-host="${host}" ${host === 'react' ? 'hidden' : ''}>
      <section data-code-file-browser><aside><nav data-code-file-tabs aria-label="Files">
        ${['src/main.ts', 'index.html'].map((name, index) => `<a id="file-${host}-${index}" data-code-file-tab data-code-file-index="${index}" data-code-file-path="${name}" aria-controls="source-${host}-${index}">${name}</a>`).join('')}
      </nav></aside><div data-code-file-source>
        ${[0, 1].map((index) => `<figure id="source-${host}-${index}" data-code-file-panel data-code-file-index="${index}" ${index ? 'hidden' : ''}><pre>${host}-${index}</pre></figure>`).join('')}
      </div></section>
    </section>`
      )
      .join('')}
  </section>`;
  return {
    root: document.querySelector<HTMLElement>('[data-code-example]')!,
    sources: [...document.querySelectorAll('pre')],
    wc: document.querySelector<HTMLElement>('#panel-wc')!,
  };
}

it('composes queued real host Tabs and file Tree without duplicating source or resetting each host file', async () => {
  const { root, sources, wc } = codeExampleFixture();
  initCodeExamples(document);
  const reactFile = root.querySelector<HTMLElement>('#file-react-1')!;
  root.querySelector<HTMLElement>('#host-react')!.click();
  reactFile.click();
  expect(root.querySelector<HTMLElement>('#panel-react')!.hidden).toBe(false);
  expect(root.querySelector<HTMLElement>('#source-react-1')!.hidden).toBe(false);
  await vi.waitFor(() => {
    expect(root.querySelectorAll('[data-code-example-tree]')).toHaveLength(1);
    expect(root.querySelector('[data-code-example-tabs-projection]')).not.toBeNull();
  });
  expect(wc.querySelector('[data-code-example-tree]')).toBeNull();
  expect(
    root
      .querySelector('#panel-react [data-code-tree-path="index.html"]')
      ?.getAttribute('aria-selected')
  ).toBe('true');
  const hostRoot = root.querySelector('[data-code-example-tabs-projection]')!;
  expect(
    hostRoot.querySelector('[data-code-example-projected-tab="1"]')?.getAttribute('aria-selected')
  ).toBe('true');
  hostRoot.dispatchEvent(new CustomEvent('valueChange', { detail: { value: '0' } }));
  await Promise.resolve();
  expect(wc.hidden).toBe(false);
  await vi.waitFor(() => expect(wc.querySelector('[data-code-example-tree]')).not.toBeNull());
  const tree = wc.querySelector('[data-code-example-tree]')!;
  tree.dispatchEvent(new CustomEvent('valueChange', { detail: { value: 'index.html' } }));
  await Promise.resolve();
  expect(wc.querySelector<HTMLElement>('#source-wc-1')!.hidden).toBe(false);
  hostRoot.dispatchEvent(new CustomEvent('valueChange', { detail: { value: '1' } }));
  await Promise.resolve();
  expect(wc.hidden).toBe(true);
  expect(root.querySelector<HTMLElement>('#source-react-1')!.hidden).toBe(false);
  hostRoot.dispatchEvent(new CustomEvent('valueChange', { detail: { value: '0' } }));
  await Promise.resolve();
  expect(wc.hidden).toBe(false);
  expect(wc.querySelector<HTMLElement>('#source-wc-1')!.hidden).toBe(false);
  expect([...document.querySelectorAll('pre')]).toEqual(sources);
  initCodeExamples(document);
  expect(document.querySelectorAll('[data-code-example-tree]')).toHaveLength(2);
  document.dispatchEvent(new Event('astro:before-swap'));
  expect(document.querySelector('[data-code-example-tree]')).toBeNull();
});

it('keeps a focused source in place when the queued real groups reach their native focus guards', async () => {
  const { root, wc } = codeExampleFixture();
  const source = wc.querySelector('pre')!;
  const parent = source.parentNode;
  const hostAttempt = vi.spyOn(tabProjections, 'enhanceCodeExampleTabs');
  initCodeExamples(document);
  source.tabIndex = 0;
  source.focus();
  expect(document.activeElement).toBe(source);
  // Observe the real host group attempt: its legitimate focus guard creates
  // no projected host node that could otherwise supply a completion signal.
  await vi.waitFor(() => expect(hostAttempt).toHaveReturnedTimes(1));
  expect(document.activeElement).toBe(source);
  expect(source.parentNode).toBe(parent);
  expect(wc.querySelector('[data-code-example-tree]')).toBeNull();
  expect(root.querySelector('[data-code-example-tabs-projection]')).toBeNull();
  expect(root.querySelector<HTMLElement>('[data-code-toolbar]')!.hidden).toBe(false);
  expect(wc.querySelector<HTMLElement>('[data-code-file-tabs]')!.hidden).toBe(false);
});

describe('CodeExample late file Tree inside real host Tabs', () => {
  const idleClock = () => {
    let next = 0;
    const pending = new Map<number, IdleRequestCallback>();
    vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) => {
      const id = next++;
      pending.set(id, callback);
      return id;
    });
    vi.stubGlobal('cancelIdleCallback', (id: number) => {
      pending.delete(id);
    });
    return {
      pending,
      run() {
        const entry = pending.entries().next().value;
        if (!entry) throw new Error('Expected one pending CodeExample projection.');
        pending.delete(entry[0]);
        entry[1]({ didTimeout: false, timeRemaining: () => 0 });
      },
    };
  };

  it('acquires later Trees under transported hosts and restores every source on teardown', async () => {
    const clock = idleClock();
    const { root, wc, sources } = codeExampleFixture();
    const react = root.querySelector<HTMLElement>('#panel-react')!;
    const panels = [...root.querySelectorAll<HTMLElement>('[data-code-file-panel]')];
    const parents = panels.map((panel) => panel.parentNode);
    initCodeExamples(root);
    clock.run();
    const host = root.querySelector<HTMLElement>('[data-code-example-tabs-projection]')!;
    expect(host).not.toBeNull();
    expect(wc.closest('[role="tabpanel"]')).not.toBeNull();
    expect(root.querySelectorAll('[data-code-example-tree]')).toHaveLength(0);
    clock.run();
    const wcTree = wc.querySelector('[data-code-example-tree]');
    expect(wcTree).not.toBeNull();
    expect(react.querySelector('[data-code-example-tree]')).toBeNull();
    host.dispatchEvent(new CustomEvent('valueChange', { detail: { value: '1' } }));
    await Promise.resolve();
    const file = react.querySelector<HTMLElement>('#file-react-1')!;
    file.click();
    clock.run();
    expect(
      react.querySelector('[data-code-tree-path="index.html"]')?.getAttribute('aria-selected')
    ).toBe('true');
    expect(wc.querySelector('[data-code-example-tree]')).toBe(wcTree);
    expect(panels.map((panel) => panel.parentNode)).toEqual(parents);
    expect([...root.querySelectorAll('pre')]).toEqual(sources);
    document.dispatchEvent(new Event('astro:before-swap'));
    expect(clock.pending.size).toBe(0);
    expect(
      root.querySelector('[data-code-example-tabs-projection], [data-code-example-tree]')
    ).toBeNull();
    expect(wc.parentElement).toBe(root);
    expect(react.parentElement).toBe(root);
    expect(panels.map((panel) => panel.parentNode)).toEqual(parents);
    expect(panels.map((panel) => panel.getAttribute('role'))).toEqual(Array(4).fill('tabpanel'));
    expect([...root.querySelectorAll('pre')]).toEqual(sources);
  });

  it('rolls back a deferred Tree admission failure without losing outer Tabs or native file selection', async () => {
    const clock = idleClock();
    const { root, sources } = codeExampleFixture();
    initCodeExamples(root);
    clock.run();
    clock.run();
    const host = root.querySelector<HTMLElement>('[data-code-example-tabs-projection]')!;
    host.dispatchEvent(new CustomEvent('valueChange', { detail: { value: '1' } }));
    await Promise.resolve();
    const original = Element.prototype.getAttribute;
    vi.spyOn(Element.prototype, 'getAttribute').mockImplementation(function (this: Element, name) {
      if (name === 'role' && this.localName.endsWith('tree-item') && this.closest('#panel-react'))
        return null;
      return original.call(this, name);
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    clock.run();
    expect(errors).toHaveBeenCalledOnce();
    const react = root.querySelector<HTMLElement>('#panel-react')!;
    expect(react.querySelector('[data-code-example-tree]')).toBeNull();
    expect(react.querySelector<HTMLElement>('[data-code-file-tabs]')!.hidden).toBe(false);
    expect(root.querySelector('[data-code-example-tabs-projection]')).toBe(host);
    react.querySelector<HTMLElement>('#file-react-1')!.click();
    expect(react.querySelector<HTMLElement>('#source-react-1')!.hidden).toBe(false);
    expect([...root.querySelectorAll('pre')]).toEqual(sources);
    expect(clock.pending.size).toBe(0);
    document.dispatchEvent(new Event('astro:before-swap'));
    expect(react.parentElement).toBe(root);
    expect([...root.querySelectorAll('pre')]).toEqual(sources);
  });

  it('retains focus and source identity when focus enters after outer admission but before Tree acquisition', () => {
    const clock = idleClock();
    const { root, wc } = codeExampleFixture();
    initCodeExamples(root);
    clock.run();
    const source = wc.querySelector('pre')!;
    const parent = source.parentNode;
    source.tabIndex = 0;
    source.focus();
    clock.run();
    expect(document.activeElement).toBe(source);
    expect(source.parentNode).toBe(parent);
    expect(wc.querySelector('[data-code-example-tree]')).toBeNull();
    expect(wc.querySelector<HTMLElement>('[data-code-file-tabs]')!.hidden).toBe(false);
    expect(root.querySelector('[data-code-example-tabs-projection]')).not.toBeNull();
    expect(clock.pending.size).toBe(0);
  });
});

it('groups nested layout without replacing Tree semantics and uses upstream folder indentation', async () => {
  const { list, tabs, panels } = fixture();
  tabs[0].dataset.codeFilePath = 'src/lib/deep/a.ts';
  tabs[1].dataset.codeFilePath = 'src/lib/deep/b.ts';
  projections.push(enhanceCodeExampleTree({ list, tabs, panels, onSelect() {} }));
  await Promise.resolve();
  const tree = document.querySelector<HTMLElement>('[data-code-example-tree]')!;
  expect(
    [...tree.querySelectorAll('[role="treeitem"]')].map((node) =>
      node.getAttribute('data-code-tree-path')
    )
  ).toEqual(['src', 'src/lib', 'src/lib/deep', 'src/lib/deep/a.ts', 'src/lib/deep/b.ts']);
  expect(tree.children.length).toBe(1);
  const siblings = tree.querySelector<HTMLElement>('[data-code-tree-children="src/lib/deep"]')!;
  expect(siblings.children.length).toBe(2);
  expect(siblings.style.gap).toBe('0.25rem');
  expect(siblings.hasAttribute('role')).toBe(false);
  expect(codeTreeIndent(0, true)).toBe('1rem');
  expect(parseFloat(codeTreeIndent(2, true))).toBeCloseTo(3.6);
  expect(codeTreeIndent(1, false)).toBe('2.4rem');
  expect(parseFloat(codeTreeIndent(2, false))).toBeCloseTo(3.9);
  const folder = tree.querySelector<HTMLElement>('[data-code-tree-path="src/lib/deep"]')!;
  expect(parseFloat(folder.style.paddingInlineStart)).toBeCloseTo(3.6);
  tree.dispatchEvent(
    new CustomEvent('expandedChange', { detail: { expandedKeys: ['src', 'src/lib'] } })
  );
  await Promise.resolve();
  await Promise.resolve();
  expect(siblings.hidden).toBe(true);
  expect(siblings.style.display).toBe('none');
});

it('preserves explicit empty directories without inventing selectable files', async () => {
  expect(
    codeFileNodes(['proto-ui/config.json'], ['proto-ui', 'proto-ui/adapters']).map((node) => [
      node.key,
      node.fileIndex,
    ])
  ).toEqual([
    ['proto-ui', undefined],
    ['proto-ui/adapters', undefined],
    ['proto-ui/config.json', 0],
  ]);
  expect(() => codeFileNodes(['proto-ui'], ['proto-ui/adapters'])).toThrow();
  const { list, tabs, panels } = fixture();
  const onSelect = vi.fn();
  projections.push(
    enhanceCodeExampleTree({ list, tabs, panels, directories: ['src/empty'], onSelect })
  );
  const tree = document.querySelector('[data-code-example-tree]')!;
  const empty = tree.querySelector('[data-code-tree-path="src/empty"]')!;
  expect(empty.getAttribute('data-code-tree-kind')).toBe('folder');
  expect(empty.hasAttribute('aria-expanded')).toBe(false);
  expect(empty.querySelector('[data-code-tree-chevron]')).toBeNull();
  expect(empty.querySelector('[data-code-tree-icon="folder"]')).not.toBeNull();
  tree.dispatchEvent(new CustomEvent('valueChange', { detail: { value: 'src/empty' } }));
  await Promise.resolve();
  expect(onSelect).not.toHaveBeenCalled();
  expect(
    tree.querySelector('[data-code-tree-path="src/main.ts"]')?.getAttribute('aria-selected')
  ).toBe('true');
  expect(empty.getAttribute('aria-selected')).toBe('false');
});

it('keeps long Shadcn navigation labels single-line without truncating the DOM name or full path', () => {
  const { list, tabs, panels } = fixture();
  tabs[0].dataset.codeFilePath = 'src/styles/proto-ui-tokens.generated.css';
  projections.push(enhanceCodeExampleTree({ list, tabs, panels, onSelect() {} }));
  const item = document.querySelector<HTMLElement>(
    '[data-code-tree-path="src/styles/proto-ui-tokens.generated.css"]'
  )!;
  const label = item.querySelector<HTMLElement>('[data-code-tree-label]')!;
  expect(label.textContent).toBe('proto-ui-tokens.generated.css');
  expect(label.title).toBe('src/styles/proto-ui-tokens.generated.css');
  expect(item.title).toBe(label.title);
  expect(label.style.whiteSpace).toBe('nowrap');
  expect(label.style.textOverflow).toBe('ellipsis');
  expect(label.style.minWidth).toBe('10ch');
});

it('reserves readable text and describes empty directories without sacrificing their names', async () => {
  const { list, tabs, panels } = fixture();
  projections.push(
    enhanceCodeExampleTree({ list, tabs, panels, onSelect() {}, directories: ['src/components'] })
  );
  const tree = document.querySelector<HTMLElement>('[data-code-example-tree]')!;
  expect(tree.style.minWidth).toContain('10ch');
  const empty = tree.querySelector<HTMLElement>('[data-code-tree-path="src/components"]')!;
  const label = empty.querySelector<HTMLElement>('[data-code-tree-label]')!;
  expect(label.style.minWidth).toBe('max-content');
  expect(label.style.flexShrink).toBe('0');
  const description = document.getElementById(empty.getAttribute('aria-describedby')!)!;
  expect(description.textContent).toContain('empty');
  expect(description.style.flexShrink).toBe('1');
  expect(empty.title).toContain('src/components');
});

it.each(['shadcn', 'duostrap', 'brutalist', 'liquid-glass'] as const)(
  'keeps chevron slots and labels in one centered row for %s',
  (family) => {
    const { list, tabs, panels } = fixture();
    list.dataset.siteLibraryFamily = family;
    tabs[0].dataset.codeFilePath = 'src/lib/button.proto.ts';
    tabs[1].dataset.codeFilePath = 'index.html';
    projections.push(
      enhanceCodeExampleTree({
        list,
        tabs,
        panels,
        onSelect() {},
        directories: ['src/empty'],
      })
    );
    const tree = document.querySelector<HTMLElement>('[data-code-example-tree]')!;
    const slotWidth = family === 'shadcn' ? '1rem' : '0.875rem';

    const directChildren = (row: HTMLElement, attr: string) =>
      [...row.children].filter((el): el is HTMLElement => el.hasAttribute(attr));

    for (const path of ['src', 'src/lib', 'index.html', 'src/lib/button.proto.ts', 'src/empty']) {
      const row = tree.querySelector<HTMLElement>(`[data-code-tree-path="${path}"]`)!;
      const labels = directChildren(row, 'data-code-tree-label');
      expect(labels).toHaveLength(1);
      const label = labels[0]!;
      expect(label.parentElement).toBe(row);
      expect(label.style.alignSelf).toBe('center');
      expect([...row.children].indexOf(label)).toBeGreaterThan(0);
    }

    for (const path of ['src', 'src/lib']) {
      const row = tree.querySelector<HTMLElement>(`[data-code-tree-path="${path}"]`)!;
      const label = row.querySelector<HTMLElement>('[data-code-tree-label]')!;
      const chevrons = directChildren(row, 'data-code-tree-chevron');
      expect(chevrons).toHaveLength(2);
      for (const glyph of chevrons) {
        // display stays in the stylesheet so [hidden] toggling is never overridden.
        expect(glyph.style.display).toBe('');
        expect(glyph.style.alignItems).toBe('center');
        expect(glyph.style.justifyContent).toBe('center');
        expect(glyph.style.lineHeight).toBe('0');
        expect(glyph.style.transformOrigin).toBe('center');
        expect(glyph.style.pointerEvents).toBe('none');
        expect(glyph.style.flex).toBe('0 0 auto');
        expect([...row.children].indexOf(glyph)).toBeLessThan([...row.children].indexOf(label));
      }
      // Initially expanded: down visible on the row, right hidden in place (not a second line).
      expect(row.querySelector<HTMLElement>('[data-code-tree-chevron="down"]')!.hidden).toBe(false);
      expect(row.querySelector<HTMLElement>('[data-code-tree-chevron="right"]')!.hidden).toBe(true);
      expect(row.querySelector('[data-code-tree-chevron-spacer]')).toBeNull();
    }

    for (const path of ['index.html', 'src/lib/button.proto.ts', 'src/empty']) {
      const row = tree.querySelector<HTMLElement>(`[data-code-tree-path="${path}"]`)!;
      expect(directChildren(row, 'data-code-tree-chevron')).toHaveLength(0);
      const spacers = directChildren(row, 'data-code-tree-chevron-spacer');
      expect(spacers).toHaveLength(1);
      const spacer = spacers[0];
      expect(spacer.getAttribute('aria-hidden')).toBe('true');
      expect(spacer.style.width).toBe(slotWidth);
      expect(spacer.style.pointerEvents).toBe('none');
      expect(row.children[0]).toBe(spacer);
    }
  }
);

it('defines centered non-wrapping tree row and inline-flex chevron rules without breaking [hidden]', () => {
  const css = readFileSync('apps/www/src/styles/code-surfaces.css', 'utf8');
  const rowBlock = css.match(
    /\[data-code-example-tree\] \[data-code-tree-path\]:not\(\.hidden\):not\(\[hidden\]\)\s*\{([^}]*)\}/
  )?.[1];
  expect(rowBlock).toBeTruthy();
  expect(rowBlock).toContain('display: flex');
  expect(rowBlock).toContain('flex-wrap: nowrap');
  expect(rowBlock).toContain('align-items: center');

  const chevronBlock = css.match(
    /\[data-code-tree-chevron\],\s*\[data-code-tree-chevron-spacer\],\s*\[data-code-tree-icon\]\s*\{([^}]*)\}/
  )?.[1];
  expect(chevronBlock).toBeTruthy();
  expect(chevronBlock).toContain('display: inline-flex');
  expect(chevronBlock).toContain('align-items: center');

  expect(css).toMatch(/\[data-code-tree-chevron\]\[hidden\]\s*\{\s*display:\s*none;\s*\}/);
  expect(css).toMatch(
    /\[data-code-tree-chevron\]\s*>\s*svg\s*,\s*\[data-code-tree-icon\]\s*>\s*svg\s*\{[^}]*display:\s*block;[^}]*transform-origin:\s*center;[^}]*\}/
  );
});
