import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPreviewProgress, normalizeProgressFamily } from './preview-progress';

describe('preview progress', () => {
  let container: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  function labelOf(el: HTMLElement | null) {
    return el?.querySelector('.pui-preview-progress__label')?.textContent;
  }
  function countOf(el: HTMLElement | null) {
    const node = el?.querySelector<HTMLElement>('.pui-preview-progress__count');
    return node && !node.hidden ? node.textContent : null;
  }
  function trackOf(el: HTMLElement | null) {
    return el?.querySelector<HTMLElement>('[role="progressbar"]') ?? null;
  }

  it('never renders for work finishing within the 120ms fast path', () => {
    const progress = createPreviewProgress(container);
    const theme = vi.fn(() => ({}));
    progress.begin({ generation: 1, family: 'shadcn', language: 'zh', runtime: 'react', theme });
    progress.update(1, { plan: ['load', 'render'], stage: 'render' });
    vi.advanceTimersByTime(119);
    expect(progress.element()).toBeNull();
    progress.done(1);
    vi.advanceTimersByTime(500);
    expect(container.querySelector('[data-preview-progress]')).toBeNull();
    expect(theme).not.toHaveBeenCalled();
  });

  it('falls back when delayed theme input fails and releases the generation for retry', () => {
    const progress = createPreviewProgress(container);
    const init = { family: 'shadcn', language: 'en', runtime: 'react' } as const;
    progress.begin({
      ...init,
      generation: 1,
      theme: () => {
        throw new Error('missing required --pui-primary');
      },
    });
    vi.advanceTimersByTime(120);
    expect(labelOf(progress.element())).toBe('Loading component');
    progress.done(1);
    expect(progress.element()).toBeNull();
    progress.begin({ ...init, generation: 2, theme: () => ({ '--pui-primary': 'red' }) });
    vi.advanceTimersByTime(120);
    const card = progress.element()?.querySelector<HTMLElement>('.pui-preview-progress__card');
    expect(card?.style.getPropertyValue('--pui-primary')).toBe('red');
    progress.dispose();
  });

  it('shows only stage text before the plan is known and adds denominator once planned', () => {
    const progress = createPreviewProgress(container);
    progress.begin({ generation: 1, family: 'shadcn', language: 'zh', runtime: 'react' });
    vi.advanceTimersByTime(120);
    const initial = progress.element();
    expect(initial).not.toBeNull();
    expect(labelOf(initial)).toBe('正在加载组件');
    expect(countOf(initial)).toBeNull();
    expect(trackOf(initial)?.getAttribute('aria-valuenow')).toBeNull();
    expect(initial?.querySelectorAll('.pui-preview-progress__seg.is-indeterminate')).toHaveLength(
      1
    );

    progress.update(1, { plan: ['load', 'adapt', 'render'], stage: 'adapt' });
    expect(labelOf(initial)).toBe('正在适配 React');
    expect(countOf(initial)).toBe('2/3');
    expect(trackOf(initial)?.getAttribute('aria-valuemax')).toBe('3');
    expect(trackOf(initial)?.getAttribute('aria-valuenow')).toBe('2');
    expect(initial?.querySelectorAll('.is-done')).toHaveLength(1);
    expect(initial?.querySelectorAll('.is-current')).toHaveLength(1);
    expect(initial?.querySelectorAll('.is-pending')).toHaveLength(1);

    progress.update(1, { plan: ['load', 'adapt', 'render'], stage: 'render' });
    expect(labelOf(initial)).toBe('正在渲染组件');
    expect(countOf(initial)).toBe('3/3');
    progress.done(1);
    expect(progress.element()).toBeNull();
    expect(container.querySelector('[data-preview-progress]')).toBeNull();
  });

  it('uses English copy and skips adaptation for compiled-only plans', () => {
    const progress = createPreviewProgress(container);
    const theme = vi.fn(() => ({ '--pui-card': '#111' }));
    progress.begin({
      generation: 7,
      family: 'brutalist',
      language: 'en',
      runtime: 'vue2',
      theme,
    });
    vi.advanceTimersByTime(121);
    const el = progress.element()!;
    expect(el.dataset.projection).toBe('brutalist');
    expect(
      el
        .querySelector<HTMLElement>('.pui-preview-progress__card')!
        .style.getPropertyValue('--pui-card')
    ).toBe('#111');
    expect(labelOf(el)).toBe('Loading component');
    progress.update(7, { plan: ['load', 'render'], stage: 'render' });
    expect(labelOf(el)).toBe('Rendering component');
    expect(countOf(el)).toBe('2/2');
    progress.update(7, { plan: ['load', 'adapt', 'render'], stage: 'adapt' });
    expect(labelOf(el)).toBe('Adapting to Vue 2');
    expect(theme).toHaveBeenCalledOnce();
  });

  it('ignores stale updates and stale done calls for newer generations', () => {
    const progress = createPreviewProgress(container);
    progress.begin({ generation: 1, family: 'unknown-family', language: 'zh', runtime: 'wc' });
    vi.advanceTimersByTime(120);
    expect(progress.element()?.dataset.projection).toBe('base');

    progress.begin({ generation: 2, family: 'liquid-glass', language: 'en', runtime: 'vue' });
    vi.advanceTimersByTime(120);
    const current = progress.element()!;
    expect(current.dataset.projection).toBe('liquid-glass');

    progress.update(1, { plan: ['load', 'render'], stage: 'render' });
    expect(labelOf(current)).toBe('Loading component');
    progress.done(1);
    expect(progress.element()).toBe(current);

    progress.done(2);
    expect(progress.element()).toBeNull();
  });

  it('dispose removes any visible overlay and cancels pending timers', () => {
    const progress = createPreviewProgress(container);
    progress.begin({ generation: 1, family: 'duostrap', language: 'zh', runtime: 'react' });
    vi.advanceTimersByTime(120);
    expect(progress.element()).not.toBeNull();
    progress.dispose();
    expect(container.children).toHaveLength(0);
    progress.begin({ generation: 2, family: 'duostrap', language: 'zh', runtime: 'react' });
    vi.advanceTimersByTime(1000);
    expect(progress.element()).toBeNull();
  });

  it('normalizes projection families with base fallback', () => {
    expect(normalizeProgressFamily('shadcn')).toBe('shadcn');
    expect(normalizeProgressFamily('liquid-glass')).toBe('liquid-glass');
    expect(normalizeProgressFamily('mystery')).toBe('base');
    expect(normalizeProgressFamily('')).toBe('base');
  });
});
