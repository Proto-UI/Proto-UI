// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./PrototypePreviewer.astro', import.meta.url), 'utf8');

function fixedFamilyRule(className: string): string {
  const selector = `.proto-previewer[data-projection-mode='fixed-family'] :global(.${className}) {`;
  const start = source.lastIndexOf(selector);
  expect(start, `${className}: fixed-family layout rule`).toBeGreaterThanOrEqual(0);
  return source.slice(start + selector.length, source.indexOf('}', start));
}

describe('PrototypePreviewer fixed-family consumer layout', () => {
  it('bounds the grid track by available width instead of the runtime label min-content size', () => {
    const scope = fixedFamilyRule('pui-projection-scope');
    expect(scope).toContain('display: grid;');
    expect(scope).toContain('grid-template-columns: minmax(0, 1fr);');
  });

  it('allows both toolbar and content grid items to shrink to the preview frame', () => {
    for (const className of ['pui-projection-controls', 'pui-projection-content']) {
      expect(fixedFamilyRule(className), className).toContain('min-width: 0;');
    }
  });

  it('does not stretch fixed-family runtime Tabs lists to full row width', () => {
    const runtimeBoxCss = readFileSync(
      new URL('../../styles/runtime-box.css', import.meta.url),
      'utf8'
    );
    expect(runtimeBoxCss).toContain(
      '.pui-runtime-box .pui-projection-control:not(.pui-runtime-tabs-control) > [data-pui-root]'
    );
    expect(runtimeBoxCss).not.toMatch(
      /\.pui-runtime-box\s+\.pui-projection-control\s*>\s*\[data-pui-root\]\s*\{\s*flex:\s*1 1 auto;/
    );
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
