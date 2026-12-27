import { describe, expect, it } from 'vitest';
import {
  PREVIEW_HOST_MODE_ATTRIBUTE,
  resolveHostMode,
} from './host-mode';

describe('resolveHostMode', () => {
  it('defaults to compiler and only treats an exact adapter value as authorization', () => {
    const root = document.createElement('div');
    expect(resolveHostMode(undefined, root)).toBe('compiler');
    root.setAttribute(PREVIEW_HOST_MODE_ATTRIBUTE, 'adapter');
    expect(resolveHostMode(undefined, root)).toBe('adapter');
    for (const value of ['compiler', 'Adapter', 'ADAPTER', '', 'true', 'auto']) {
      root.setAttribute(PREVIEW_HOST_MODE_ATTRIBUTE, value);
      expect(resolveHostMode(undefined, root)).toBe('compiler');
    }
  });

  it('lets an explicit option win over any root attribute', () => {
    const root = document.createElement('div');
    root.setAttribute(PREVIEW_HOST_MODE_ATTRIBUTE, 'adapter');
    expect(resolveHostMode('compiler', root)).toBe('compiler');
    expect(resolveHostMode('adapter', root)).toBe('adapter');
    root.setAttribute(PREVIEW_HOST_MODE_ATTRIBUTE, 'compiler');
    expect(resolveHostMode('adapter', root)).toBe('adapter');
    expect(resolveHostMode('compiler', root)).toBe('compiler');
  });

  it('never inherits authorization from ancestors or sibling/outer preview roots', () => {
    document.body.innerHTML = `
      <div data-preview-host-mode="adapter">
        <div id="outer">
          <div id="inner">
            <div id="nested" data-preview-host-mode="adapter"></div>
          </div>
        </div>
      </div>`;
    const inner = document.getElementById('inner')!;
    const nested = document.getElementById('nested')!;
    expect(resolveHostMode(undefined, inner)).toBe('compiler');
    expect(resolveHostMode(undefined, nested)).toBe('adapter');
    expect(resolveHostMode(undefined, document.body)).toBe('compiler');
    expect(resolveHostMode('compiler', nested)).toBe('compiler');
  });

  it('has no global hook: mutating another root never changes this root', () => {
    const a = document.createElement('div');
    const b = document.createElement('div');
    b.setAttribute(PREVIEW_HOST_MODE_ATTRIBUTE, 'adapter');
    document.body.append(a, b);
    expect(resolveHostMode(undefined, a)).toBe('compiler');
    a.setAttribute('data-preview-adapter', 'true');
    expect(resolveHostMode(undefined, a)).toBe('compiler');
  });
});
