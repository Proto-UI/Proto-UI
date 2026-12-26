// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./PrototypePreviewer.astro', import.meta.url), 'utf8');

function rule(selector: string) {
  const start = source.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return source.slice(start, source.indexOf('}', start));
}

describe('PrototypePreviewer documentation layout', () => {
  it('bounds the grid track by available width instead of the runtime label min-content size', () => {
    const frame = rule('.proto-previewer');
    expect(frame).toContain('display: grid;');
    expect(frame).toContain('grid-template-columns: minmax(0, 1fr);');
  });

  it('allows both the runtime strip and the content to shrink to the preview frame', () => {
    for (const part of ['runtime-tabs', 'preview-panel', 'preview .host']) {
      expect(rule(`.proto-previewer__${part}`)).toContain('min-width: 0;');
    }
    expect(rule('.proto-previewer__runtime-tabs')).toContain('overflow: visible;');
    expect(rule('.proto-previewer__runtime-fallback')).toContain('overflow-x: auto;');
  });

  it('renders one toolbar before the preview panel and keeps the loading status in the host', () => {
    expect(source.match(/data-runtime-tabs-mount/g)).toHaveLength(1);
    expect(source).toMatch(/toolbar && \(\s*<div[^>]+data-runtime-tabs-mount/);
    expect(source.indexOf('data-runtime-tabs-mount')).toBeLessThan(
      source.indexOf('data-panel="preview"')
    );
    expect(source).toMatch(/<div class="host">\s*<div class="proto-previewer__skeleton"/);
    expect(source).not.toContain('data-projection-mode');
    expect(source).not.toContain('data-previewer-startup-tabs');
  });
});

it('keeps readable no-JS runtime labels without a fake interactive tab or dropdown', () => {
  expect(source).toContain('data-runtime-tabs-mount');
  expect(source).toContain('proto-previewer__runtime-fallback');
  expect(source).toContain('overflow-x: auto');
  expect(source).toContain('<noscript>');
  expect(source).not.toContain('<AdapterSelect');
  expect(source).not.toContain('role="tab"');
});

it('collapses runtime Button slot wrappers without exposing .sr-only accessible-name boxes', () => {
  const css = readFileSync(new URL('../../styles/runtime-box.css', import.meta.url), 'utf8');
  const selector =
    ".pui-runtime-preview-surface [data-pui-style~='inline-flex'][role='button'] > div:not(.sr-only)";
  const hasContentsRule = (text: string) => {
    const code = text
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' ')
      .replace(/"/g, "'");
    const start = code.indexOf(`${selector} {`);
    if (start < 0) return false;
    const body = code.slice(start + selector.length + 2).split('}')[0];
    return /(?:^|;)\s*display\s*:\s*contents\s*(?:;|$)/.test(body);
  };
  expect(hasContentsRule(css)).toBe(true);
  expect(hasContentsRule(css.replace('display: contents;', 'display: block;'))).toBe(false);
});
