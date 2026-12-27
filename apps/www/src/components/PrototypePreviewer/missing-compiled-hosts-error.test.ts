import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MissingCompiledHostsError,
  compiledHostQueryKey,
  missingHostFrameworkLabel,
  renderMissingCompiledHostsSurface,
} from './missing-compiled-hosts-error';
import { PREVIEW_ERROR_MARKER, PREVIEW_RECOVERY_ATTRIBUTE } from './preview-error-surface';

afterEach(() => document.body.replaceChildren());

describe('MissingCompiledHostsError and surface', () => {
  it('labels runtimes and maps canonical host query keys separately from prototypeId', () => {
    expect(missingHostFrameworkLabel('react')).toBe('React');
    expect(missingHostFrameworkLabel('vue')).toBe('Vue');
    expect(missingHostFrameworkLabel('vue2')).toBe('Vue 2');
    expect(missingHostFrameworkLabel('wc')).toBe('Web Components');
    expect(compiledHostQueryKey('shadcn-input-shell-root')).toBe('shadcn-input-shell');
    expect(compiledHostQueryKey('base-button')).toBe('base-button');
  });

  it('renders English title, expandable queryKey/prototypeId/tag details and single-shot Retry', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const error = new MissingCompiledHostsError('Web Components', [
      { queryKey: 'shadcn-input-shell', prototypeId: 'shadcn-input-shell-root', tagName: 'wc-shadcn-input-shell' },
      { queryKey: 'shadcn-tabs-trigger', prototypeId: 'shadcn-tabs-trigger' },
    ]);
    expect(error.name).toBe('MissingCompiledHostsError');
    expect(error.missingIds).toEqual(['shadcn-input-shell-root', 'shadcn-tabs-trigger']);
    const onRetry = vi.fn();
    renderMissingCompiledHostsSurface({ host, error, language: 'en', onRetry });

    const surface = host.firstElementChild as HTMLElement;
    expect(surface.getAttribute(PREVIEW_RECOVERY_ATTRIBUTE)).toBe('error');
    expect(surface.hasAttribute('data-missing-compiled-hosts')).toBe(true);
    expect(host.querySelector('[data-missing-compiled-title]')?.textContent).toBe(
      'Compiled components are missing for Web Components'
    );
    const details = host.querySelector('details[data-missing-compiled-details]')!;
    expect(details).toBeTruthy();
    expect(details.querySelector('summary')?.textContent).toBe('Show missing compiled host IDs');
    expect(details.textContent).toContain('shadcn-input-shell');
    expect(details.textContent).toContain('prototypeId: shadcn-input-shell-root');
    expect(details.textContent).toContain('tag: wc-shadcn-input-shell');
    expect(details.textContent).toContain('prototypeId: shadcn-tabs-trigger');
    expect(details.textContent).toContain(PREVIEW_ERROR_MARKER);

    const retry = host.querySelector<HTMLButtonElement>('[data-missing-compiled-retry]')!;
    expect(retry.textContent).toBe('Retry');
    retry.click();
    retry.click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(retry.disabled).toBe(true);
  });

  it('renders Chinese copy with 重试 and re-enables retry when callback throws synchronously', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const error = new MissingCompiledHostsError('React', [
      { queryKey: 'brutalist-tooltip-group', prototypeId: 'brutalist-tooltip-group' },
    ]);
    const onRetry = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('sync failure');
      })
      .mockImplementationOnce(() => {});
    renderMissingCompiledHostsSurface({ host, error, language: 'zh', onRetry });
    expect(host.querySelector('[data-missing-compiled-title]')?.textContent).toBe(
      '此预览缺少 React 编译产物'
    );
    const retry = host.querySelector<HTMLButtonElement>('[data-missing-compiled-retry]')!;
    expect(retry.textContent).toBe('重试');
    expect(() => retry.click()).toThrow('sync failure');
    expect(retry.disabled).toBe(false);
    retry.click();
    expect(onRetry).toHaveBeenCalledTimes(2);
  });
});
