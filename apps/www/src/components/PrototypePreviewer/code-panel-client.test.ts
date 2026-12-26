import * as scrollArea from './code-scroll-area-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readCopyText } from '../site-copy-client';
import { createCopyController } from '../site-copy-controller';
import { initCodePanels, refreshCodePanel } from './code-panel-client';

function panelMarkup(id: string, raw = 'const exact = "<&";', projected = false): string {
  const escaped = raw.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const buttonTag = projected ? 'wc-site-shadcn-button' : 'button';
  return `<figure data-code-shell id="${id}">
    <div data-code-inner>
      <${buttonTag} type="button" data-copy aria-label="Copy code"><span data-copy-text>copy</span></${buttonTag}>
      <div data-code-content><pre class="proto-previewer__code" tabindex="0"><code data-raw-code="${escaped}">${raw}</code></pre></div>
      <div class="code-panel__collapsed-guard" data-code-expand-guard hidden aria-hidden="true"></div>
      <${buttonTag} type="button" data-code-toggle aria-expanded="false">View code</${buttonTag}>
    </div>
    <div class="code-panel__collapse-bar" data-code-collapse-bar hidden>
      <${buttonTag} type="button" data-code-collapse aria-expanded="true">Collapse code</${buttonTag}>
    </div>
  </figure>`;
}

function setMeasurements(
  shell: HTMLElement,
  {
    panelHeight = 96,
    visibleHeight = 96,
    fullHeight,
  }: Readonly<{
    panelHeight?: number;
    visibleHeight?: number;
    fullHeight: number;
  }>
): void {
  const panel = shell.querySelector<HTMLElement>('[data-code-inner]')!;
  const content = shell.querySelector<HTMLElement>('[data-code-content]')!;
  const pre = shell.querySelector<HTMLElement>('.proto-previewer__code')!;
  panel.getBoundingClientRect = () =>
    ({
      height: panelHeight,
      width: 320,
      top: 0,
      left: 0,
      right: 320,
      bottom: panelHeight,
    }) as DOMRect;
  Object.defineProperty(content, 'clientHeight', { configurable: true, value: visibleHeight });
  Object.defineProperty(content, 'scrollHeight', { configurable: true, value: fullHeight });
  Object.defineProperty(pre, 'scrollHeight', { configurable: true, value: fullHeight });
}

describe('CodePanel client', () => {
  beforeEach(() => {
    document.body.innerHTML = panelMarkup('first');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('enhances each code scroller once near the viewport and drops pending work on disposal', () => {
    const enhance = vi.spyOn(scrollArea, 'enhanceCodeScrollArea').mockResolvedValue(undefined);
    const callbacks: IntersectionObserverCallback[] = [];
    const disconnect = vi.fn();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          callbacks.push(callback);
        }
        observe() {}
        disconnect = disconnect;
      }
    );
    try {
      document.body.insertAdjacentHTML('beforeend', panelMarkup('second'));
      const shells = document.querySelectorAll<HTMLElement>('[data-code-shell]');
      for (const shell of shells)
        shell.querySelector('[data-code-inner]')!.setAttribute('data-code-scroll-root', '');
      initCodePanels(document);
      const intersect = (index: number, isIntersecting: boolean) =>
        callbacks[index]!(
          [{ target: shells[index], isIntersecting } as IntersectionObserverEntry],
          {} as IntersectionObserver
        );
      intersect(0, false);
      expect(enhance).not.toHaveBeenCalled();
      intersect(0, true);
      intersect(0, true);
      expect(enhance).toHaveBeenCalledWith(shells[0]);
      document.dispatchEvent(new Event('astro:before-swap'));
      intersect(1, true);
      expect(enhance).toHaveBeenCalledTimes(1);
      expect(disconnect).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('copies the exact raw source rather than highlighted text', async () => {
    const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
    setMeasurements(shell, { fullHeight: 48 });
    initCodePanels(document);
    const owner = createCopyController({
      readText: () => readCopyText(shell.querySelector('[data-copy]')!),
      writeText: (text) => navigator.clipboard.writeText(text),
    });
    await owner.copy();
    owner.dispose();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('const exact = "<&";');
  });

  it('handles only the projected Button outward click signal', () => {
    document.body.innerHTML = panelMarkup('projected', 'line\n'.repeat(80), true);
    const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
    const toggle = shell.querySelector<HTMLElement>('[data-code-toggle]')!;
    setMeasurements(shell, { fullHeight: 400 });
    initCodePanels(document);
    refreshCodePanel(shell, { reset: true });

    toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(shell.dataset.codeExpanded).toBe('false');
    toggle.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    expect(shell.dataset.codeExpanded).toBe('true');
  });

  it('auto-expands short content and keeps long content collapsed', () => {
    const short = document.querySelector<HTMLElement>('[data-code-shell]')!;
    setMeasurements(short, { fullHeight: 48 });
    initCodePanels(document);
    refreshCodePanel(short, { reset: true });
    expect(short.dataset.codeExpanded).toBe('true');
    expect(short.querySelector('[data-code-toggle]')?.getAttribute('aria-expanded')).toBe('true');

    document.body.insertAdjacentHTML('beforeend', panelMarkup('long', 'line\n'.repeat(80)));
    const long = document.querySelector<HTMLElement>('#long')!;
    setMeasurements(long, { fullHeight: 400 });
    initCodePanels(long);
    refreshCodePanel(long, { reset: true });
    expect(long.dataset.codeExpanded).toBe('false');
    expect(long.querySelector('[data-code-toggle]')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('defers hidden measurement until a direct visibility refresh', () => {
    const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
    setMeasurements(shell, { panelHeight: 0, fullHeight: 48 });
    initCodePanels(document);
    expect(shell.dataset.codeExpanded).toBe('false');
    setMeasurements(shell, { panelHeight: 96, fullHeight: 48 });
    refreshCodePanel(shell);
    expect(shell.dataset.codeExpanded).toBe('true');
  });

  it('preserves expansion independently while switching panels', () => {
    document.body.insertAdjacentHTML('beforeend', panelMarkup('second', 'line\n'.repeat(80)));
    const first = document.querySelector<HTMLElement>('#first')!;
    const second = document.querySelector<HTMLElement>('#second')!;
    setMeasurements(first, { fullHeight: 400 });
    setMeasurements(second, { fullHeight: 400 });
    initCodePanels(document);
    refreshCodePanel(first, { reset: true });
    refreshCodePanel(second, { reset: true });
    first.querySelector<HTMLButtonElement>('[data-code-toggle]')!.click();
    expect(first.dataset.codeExpanded).toBe('true');
    expect(second.dataset.codeExpanded).toBe('false');

    first.hidden = true;
    second.hidden = false;
    refreshCodePanel(second);
    first.hidden = false;
    refreshCodePanel(first);
    expect(first.dataset.codeExpanded).toBe('true');
    expect(second.dataset.codeExpanded).toBe('false');
  });

  it('measures the final collapsed height during a runtime change without finishing other animations', () => {
    const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
    setMeasurements(shell, { fullHeight: 244 });
    const content = shell.querySelector<HTMLElement>('[data-code-content]')!;
    content.insertAdjacentHTML(
      'beforebegin',
      '<div data-code-scroll-ready><div data-code-scroll-viewport></div></div>'
    );
    const viewport = shell.querySelector<HTMLElement>('[data-code-scroll-viewport]')!;
    viewport.append(content);
    let height = 244;
    Object.defineProperties(viewport, {
      clientHeight: { get: () => height },
      scrollHeight: { value: 244 },
    });
    const other = vi.fn();
    Object.defineProperty(viewport, 'getAnimations', {
      value: () => [
        {
          transitionProperty: 'max-height',
          finish: () => {
            height = 96;
          },
        },
        { transitionProperty: 'opacity', finish: other },
      ],
    });
    shell.dataset.codeExpanded = 'true';
    refreshCodePanel(shell, { reset: true });
    expect(shell.dataset.codeExpanded).toBe('false');
    expect(shell.dataset.codeCanCollapse).toBe('true');
    expect(other).not.toHaveBeenCalled();
  });

  it('resets measurement after Previewer replaces highlighted code', () => {
    const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
    setMeasurements(shell, { fullHeight: 400 });
    initCodePanels(document);
    refreshCodePanel(shell, { reset: true });
    shell.querySelector<HTMLButtonElement>('[data-code-toggle]')!.click();
    expect(shell.dataset.codeExpanded).toBe('true');

    shell.querySelector<HTMLElement>('[data-code-content]')!.innerHTML =
      '<pre class="proto-previewer__code" tabindex="0"><code data-raw-code="replacement">replacement</code></pre>';
    setMeasurements(shell, { fullHeight: 400 });
    refreshCodePanel(shell, { reset: true });
    expect(shell.dataset.codeExpanded).toBe('false');
  });

  it('initializes each shell idempotently', () => {
    const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
    setMeasurements(shell, { fullHeight: 400 });
    initCodePanels(document);
    initCodePanels(document);
    shell.querySelector<HTMLButtonElement>('[data-code-toggle]')!.click();
    expect(shell.dataset.codePanelInit).toBe('1');
    expect(shell.dataset.codeExpanded).toBe('true');
  });

  it('guards the entire collapsed area, disables code interaction while collapsed, and collapses back cleanly', () => {
    const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
    const content = shell.querySelector<HTMLElement>('[data-code-content]')!;
    const pre = shell.querySelector<HTMLElement>('pre')!;
    const guard = shell.querySelector<HTMLElement>('[data-code-expand-guard]')!;
    const toggle = shell.querySelector<HTMLButtonElement>('[data-code-toggle]')!;
    const collapseBar = shell.querySelector<HTMLElement>('[data-code-collapse-bar]')!;
    const collapse = shell.querySelector<HTMLButtonElement>('[data-code-collapse]')!;
    const copy = shell.querySelector<HTMLElement>('[data-copy]')!;
    setMeasurements(shell, { fullHeight: 400 });
    initCodePanels(document);
    refreshCodePanel(shell, { reset: true });

    expect(shell.dataset.codeExpanded).toBe('false');
    expect(content.inert).toBe(true);
    expect(guard.hidden).toBe(false);
    expect(toggle.hidden).toBe(false);
    expect(copy.hidden).toBe(true);
    expect(collapseBar.hidden).toBe(true);

    guard.click();
    expect(shell.dataset.codeExpanded).toBe('true');
    expect(content.inert).toBe(false);
    expect(guard.hidden).toBe(true);
    expect(toggle.hidden).toBe(true);
    expect(copy.hidden).toBe(false);
    expect(collapseBar.hidden).toBe(false);

    pre.scrollTop = 120;
    pre.scrollLeft = 40;
    collapse.focus();
    collapse.click();
    expect(shell.dataset.codeExpanded).toBe('false');
    expect(content.inert).toBe(true);
    expect(guard.hidden).toBe(false);
    expect(toggle.hidden).toBe(false);
    expect(copy.hidden).toBe(true);
    expect(collapseBar.hidden).toBe(true);
    expect(pre.scrollTop).toBe(0);
    expect(pre.scrollLeft).toBe(0);
    expect(document.activeElement).toBe(toggle);
  });

  it('never shows collapse bar or expand guard for short auto-expanded snippets', () => {
    const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
    setMeasurements(shell, { fullHeight: 48 });
    initCodePanels(document);
    refreshCodePanel(shell, { reset: true });
    expect(shell.dataset.codeExpanded).toBe('true');
    expect(shell.querySelector<HTMLElement>('[data-code-toggle]')!.hidden).toBe(true);
    expect(shell.querySelector<HTMLElement>('[data-code-expand-guard]')!.hidden).toBe(true);
    expect(shell.querySelector<HTMLElement>('[data-code-collapse-bar]')!.hidden).toBe(true);
    expect(shell.querySelector<HTMLElement>('[data-code-content]')!.inert).toBe(false);
  });

  it('filters duplicate native clicks on projected collapse buttons across families', () => {
    document.body.innerHTML = panelMarkup('projected-collapse', 'line\n'.repeat(80), true);
    const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
    const toggle = shell.querySelector<HTMLElement>('[data-code-toggle]')!;
    const collapse = shell.querySelector<HTMLElement>('[data-code-collapse]')!;
    setMeasurements(shell, { fullHeight: 400 });
    initCodePanels(document);
    refreshCodePanel(shell, { reset: true });

    toggle.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    expect(shell.dataset.codeExpanded).toBe('true');
    collapse.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(shell.dataset.codeExpanded).toBe('true');
    collapse.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    expect(shell.dataset.codeExpanded).toBe('false');
  });
});

it('moves focus from the disappearing expansion Button to the native code viewport', () => {
  document.body.innerHTML = panelMarkup('keyboard', 'line\n'.repeat(80));
  const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
  setMeasurements(shell, { fullHeight: 400 });
  initCodePanels(document);
  const toggle = shell.querySelector<HTMLButtonElement>('[data-code-toggle]')!;
  toggle.focus();
  toggle.click();
  expect(toggle.hidden).toBe(true);
  expect(document.activeElement).toBe(shell.querySelector('pre'));
  document.body.replaceChildren();
});

it('keeps required usage and its copy visible through initialization and reset without measurement', () => {
  document.body.innerHTML = panelMarkup('required', 'line\n'.repeat(80));
  const shell = document.querySelector<HTMLElement>('[data-code-shell]')!;
  shell.dataset.codeCollapsible = 'false';
  shell.querySelector('[data-code-toggle]')!.remove();
  setMeasurements(shell, { panelHeight: 0, fullHeight: 400 });
  initCodePanels(document);
  expect(shell.dataset.codeExpanded).toBe('true');
  refreshCodePanel(shell, { reset: true });
  expect(shell.dataset.codeExpanded).toBe('true');
  expect(shell.querySelector<HTMLElement>('[data-copy]')!.hidden).toBe(false);
  expect(shell.querySelector('[data-code-toggle]')).toBeNull();
  document.body.replaceChildren();
});
