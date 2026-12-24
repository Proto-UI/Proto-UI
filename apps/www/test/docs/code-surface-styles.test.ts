import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync('apps/www/src/styles/code-surfaces.css', 'utf8');

it('allows vertical document chaining without changing native code overflow or horizontal containment', () => {
  // The native scroller owns its overflow in the block that declares it; the
  // collapsed preview clips separately instead of becoming a second scroller.
  const block = [...css.matchAll(/(?:^|\n)\s*\.proto-previewer__code\s*\{([^}]+)\}/g)]
    .map((match) => match[1])
    .find((body) => body.includes('overscroll-behavior-x'))!;
  for (const token of [
    'overscroll-behavior-x: contain;',
    'overscroll-behavior-y: auto;',
    'overflow: auto;',
    'white-space: pre;',
    'max-height: none;',
  ])
    expect(block).toContain(token);
  expect(block).not.toMatch(/overscroll-behavior\s*:/);
  const collapsed = css.match(
    /\[data-code-expanded='false'\] \.proto-previewer__code\s*\{([^}]+)\}/
  )![1];
  expect(collapsed).toContain('max-height: 6rem;');
  expect(collapsed).toContain('overflow: hidden;');
});
it('keeps decorative line numbers in the same horizontal flow as selectable code', () => {
  const rule = css.match(
    /\[data-code-line-numbers='true'\] \.proto-previewer__code \.line::before\s*\{([^}]*)\}/
  )?.[1];
  expect(rule).toBeDefined();
  expect(rule).toContain('content: counter(code-line)');
  expect(rule).toContain('display: inline-block');
  expect(rule).toContain('width: 2rem');
  expect(rule).toContain('margin-inline-end: 1.25rem');
  expect(rule).toContain('user-select: none');
  expect(rule).toContain('pointer-events: none');
  expect(rule).not.toMatch(/\bposition:\s*(sticky|fixed|absolute)|\bz-index:|\bbackground:/);
});

it('uses a real Copy row and full source width only for pressure-sized code containers', () => {
  const copy = readFileSync('apps/www/src/styles/site-copy-command.css', 'utf8');
  expect(css).toContain('container: code-panel / inline-size');
  expect(css).toContain('padding: var(--docs-code-padding)');
  expect(css).toMatch(/@container code-panel \(max-width: 14rem\)[\s\S]*padding-inline: 16px/);
  expect(copy).toMatch(/@container code-panel \(max-width: 14rem\)[\s\S]*position: static/);
  // Decorative numbers yield their width under pressure, in the same owner file.
  expect(css).toMatch(
    /@container code-panel \(max-width: 14rem\)\s*\{\s*\.proto-previewer__code \.line::before\s*\{\s*display: none;/
  );
});
