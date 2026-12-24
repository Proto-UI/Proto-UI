// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderHostIndex } from '../src/services/codegen';
import { collectProtoStyleTokens } from '../src/services/prototype-style-tokens';
import {
  renderProtoStyleTokenCss,
  renderProtoShadowStyleTokenCss,
} from '../src/services/proto-style-css';
import { SHADCN_STYLE_TOKENS } from '../src/generated/shadcn-style-tokens';
import { BRUTALIST_STYLE_TOKENS } from '../src/generated/brutalist-style-tokens';
import { collectFamilyStyleClosure } from '../../../scripts/styles/family-style-closure';
import { COMPONENT_REGISTRY } from '../src/registry/components';

const required = {
  'text-inherit': 'color: inherit;',
  'text-xs': 'font-size: 0.75rem;',
  'text-sm': 'font-size: 0.875rem;',
  'text-base': 'font-size: 1rem;',
  'text-lg': 'font-size: 1.125rem;',
  'text-xl': 'font-size: 1.25rem;',
  'text-2xl': 'font-size: 1.5rem;',
  'text-3xl': 'font-size: 1.875rem;',
  'text-4xl': 'font-size: 2.25rem;',
  'text-5xl': 'font-size: 3rem;',
  'font-normal': 'font-weight: 400;',
  'font-medium': 'font-weight: 500;',
  'font-semibold': 'font-weight: 600;',
  'font-bold': 'font-weight: 700;',
  italic: 'font-style: italic;',
  'not-italic': 'font-style: normal;',
  underline: 'text-decoration-line: underline;',
  'no-underline': 'text-decoration-line: none;',
  'line-through': 'text-decoration-line: line-through;',
  'tracking-normal': 'letter-spacing: 0;',
  'tracking-tight': 'letter-spacing: -0.025em;',
  'leading-tight': 'line-height: 1.25;',
  'leading-snug': 'line-height: 1.375;',
  'leading-normal': 'line-height: 1.5;',
  'leading-relaxed': 'line-height: 1.625;',
};

describe('Text public compiler consumption', () => {
  // T-TEXT-0001-CASE-COMPILER
  it.each(['shadcn', 'brutalist', 'duostrap', 'liquid-glass'])(
    'closes all %s Text tokens from actual source and emits owned Web CSS',
    async (family) => {
      const tokens = (await collectProtoStyleTokens(
        path.resolve(`packages/prototypes/${family}/src/text`)
      )) as string[];
      const css = renderProtoStyleTokenCss(tokens);
      expect(css).not.toContain('Unsupported Proto UI style tokens');
      const familyRequired = { ...required } as Record<string, string>;
      if (family === 'shadcn' || family === 'brutalist') {
        familyRequired['leading-[1.1]'] = 'line-height: 1.1;';
        familyRequired['tracking-tighter'] = 'letter-spacing: -0.05em;';
      }
      if (family === 'liquid-glass') {
        // The iOS text styles, each with its own line height for leading=size.
        for (const size of ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl'])
          delete familyRequired[`text-${size}`];
        for (const [font, line] of [
          ['0.75rem', '1rem'],
          ['0.9375rem', '1.25rem'],
          ['1.0625rem', '1.375rem'],
          ['1.25rem', '1.5625rem'],
          ['1.375rem', '1.75rem'],
          ['1.75rem', '2.125rem'],
          ['2.125rem', '2.5625rem'],
          ['2.5rem', '3rem'],
          ['3rem', '3.5rem'],
        ]) {
          familyRequired[`text-[${font}]`] = `font-size: ${font};`;
          familyRequired[`leading-[${line}]`] = `line-height: ${line};`;
        }
      }
      if (family === 'duostrap') {
        delete familyRequired['leading-normal'];
        // P-DUOSTRAP-TEXT-PROJECTION requires rem scaling, the
        // archived 24.5px-at-16px-root 2xl size, 20/14 normal leading and
        // 40px-at-16px-root 2xl relaxed leading. Muted ink is theme-owned.
        delete familyRequired['text-2xl'];
        familyRequired['text-[1.53125rem]'] = 'font-size: 1.53125rem;';
        familyRequired['leading-[2.5rem]'] = 'line-height: 2.5rem;';
        familyRequired['leading-[1.1]'] = 'line-height: 1.1;';
        familyRequired['tracking-tighter'] = 'letter-spacing: -0.05em;';
        familyRequired['text-muted-foreground'] = 'color: var(--pui-muted-foreground);';
        familyRequired['leading-[1.4285714285714286]'] = 'line-height: 1.4285714285714286;';
      }
      for (const [token, declaration] of Object.entries(familyRequired)) {
        expect(tokens).toContain(token);
        expect(css).toContain(`:where([data-pui-style~="${token}"]) {\n    ${declaration}`);
      }
      expect(tokens).toEqual(
        expect.arrayContaining([
          'font-sans',
          'font-heading',
          'font-mono',
          'text-foreground',
          'text-muted-foreground',
          ...(family === 'duostrap' ? ['text-inherit'] : []),
        ])
      );
      expect(css).toContain('var(--pui-font-heading');
      // Composite text-size line-height must yield to the explicit leading input.
      expect(
        css.indexOf(
          family === 'duostrap'
            ? 'data-pui-style~="leading-[2.5rem]"'
            : 'data-pui-style~="leading-normal"'
        )
      ).toBeGreaterThan(
        css.indexOf(
          family === 'duostrap'
            ? 'data-pui-style~="text-[1.53125rem]"'
            : family === 'liquid-glass'
              ? 'data-pui-style~="text-[3rem]"'
              : 'data-pui-style~="text-5xl"'
        )
      );
      expect(css).not.toMatch(/(?:^|\n)\s*(?:body|h1|h2|p|label|a)\s*\{/);
    }
  );

  // T-TEXT-0001-CASE-PUBLIC
  it.each(['base', 'shadcn', 'brutalist'])(
    'exports %s Text and generates all four public Adapter facades',
    (family) => {
      const entry = COMPONENT_REGISTRY[`${family}-text`];
      expect(entry.importPath).toBe(`@proto.ui/prototypes-${family}/text`);
      const manifest = JSON.parse(
        readFileSync(`packages/prototypes/${family}/package.json`, 'utf8')
      );
      expect(manifest.exports['./text']).toEqual({
        ...(family === 'base' ? { proto: './src/text/index.ts' } : {}),
        types: './dist/text/index.d.ts',
        import: './dist/text/index.js',
        default: './dist/text/index.js',
      });
      for (const runtime of ['wc', 'react', 'vue', 'vue2']) {
        const code = renderHostIndex(runtime, [`${family}-text`]);
        expect(code).toContain(`from "@proto.ui/prototypes-${family}/text"`);
        expect(code).toContain(entry.items[0].prototypeImport);
        expect(code).toContain(
          runtime === 'wc' ? entry.items[0].wcExport : entry.items[0].reactExport
        );
      }
    }
  );

  it.each(['duostrap', 'liquid-glass'])(
    'keeps %s Text source-only and generates complete four-Web facades only explicitly',
    (family) => {
      for (const runtime of ['wc', 'react', 'vue', 'vue2']) {
        expect(() => renderHostIndex(runtime, [`${family}-text`])).toThrow(/workspace-source-only/);
        expect(renderHostIndex(runtime, [`${family}-text`], { sourceMode: 'workspace' })).toContain(
          `from "@proto.ui/prototypes-${family}/text"`
        );
      }
      const manifest = JSON.parse(
        readFileSync(`packages/prototypes/${family}/package.json`, 'utf8')
      );
      expect(manifest.private).toBe(true);
      expect(manifest.exports['./text']).toEqual({
        types: './src/text/index.ts',
        default: './src/text/index.ts',
      });
    }
  );

  // T-TEXT-0001-CASE-LIMITS
  it('reports unsupported targets and unknown style tokens instead of inventing parity', () => {
    expect(() => renderHostIndex('gpui', ['shadcn-text'])).toThrow('unsupported host "gpui"');
    const css = renderProtoStyleTokenCss(['text-5xl', 'unsupported-text-feature']);
    expect(css).toContain('Unsupported Proto UI style tokens');
    expect(css).toContain('unsupported-text-feature');
    expect(css).toContain('font-size: 3rem;');
  });
});

// T-TEXT-0001-CASE-DENSITY: bounded author vocabulary and actual generated family closure.
describe('Text density token closure', () => {
  const sizeLineBoxes = {
    'text-xs': ['0.75rem', '1rem'],
    'text-sm': ['0.875rem', '1.25rem'],
    'text-base': ['1rem', '1.5rem'],
    'text-lg': ['1.125rem', '1.75rem'],
    'text-xl': ['1.25rem', '1.75rem'],
    'text-2xl': ['1.5rem', '2rem'],
    'text-3xl': ['1.875rem', '2.25rem'],
    'text-4xl': ['2.25rem', '2.5rem'],
    'text-5xl': ['3rem', '1'],
  };
  it('retains every selected size line box in document and Shadow CSS', () => {
    for (const render of [renderProtoStyleTokenCss, renderProtoShadowStyleTokenCss]) {
      for (const [token, [size, lineHeight]] of Object.entries(sizeLineBoxes)) {
        const css = render([token]);
        expect(css).not.toContain('Unsupported Proto UI style tokens');
        expect(css).toContain(`font-size: ${size};`);
        expect(css).toContain(`line-height: ${lineHeight};`);
        expect(css.match(/(?:^|\n)\s*line-height:/g)).toHaveLength(1);
      }
      const explicit = render(['text-lg', 'leading-normal']);
      expect(explicit).toContain('line-height: 1.5;');
      expect(explicit.lastIndexOf('line-height: 1.5;')).toBeGreaterThan(
        explicit.indexOf('line-height: 1.75rem;')
      );
    }
  });
  it('accepts only the named tighter additions without opening an expression parser', () => {
    for (const render of [renderProtoStyleTokenCss, renderProtoShadowStyleTokenCss]) {
      const css = render(['text-5xl', 'leading-[1.1]', 'tracking-tighter']);
      expect(css).not.toContain('Unsupported Proto UI style tokens');
      expect(css).toContain('line-height: 1.1;');
      expect(css).toContain('letter-spacing: -0.05em;');
      expect(css.lastIndexOf('line-height: 1.1;')).toBeGreaterThan(css.indexOf('font-size: 3rem;'));
      for (const token of [
        'leading-[1.10]',
        'leading-[1.2]',
        'leading-[-1.1]',
        'leading-[1.1;color:red]',
        'leading-[var(--private-leading)]',
        'leading-[calc(1+.1)]',
        'leading-size',
        'tracking-[-0.05em]',
        'tracking-[var(--private-tracking)]',
        'tracking-tighter;color:red',
      ]) {
        const rejected = render([token]);
        expect(rejected).toContain('Unsupported Proto UI style tokens');
        expect(rejected).not.toMatch(/(?:^|\n)\s*line-height:/);
        expect(
          (rejected.match(/letter-spacing:[^;]+;/g) ?? []).every(
            (declaration) => declaration === 'letter-spacing: inherit;'
          )
        ).toBe(true);
      }
    }
  });
  it.each([
    ['shadcn', SHADCN_STYLE_TOKENS],
    ['brutalist', BRUTALIST_STYLE_TOKENS],
  ] as const)(
    'closes the generated %s preset over actual family and Base sources',
    async (family, preset) => {
      const closure = await collectFamilyStyleClosure(
        path.resolve(`packages/prototypes/${family}/src`),
        path.resolve('packages/prototypes/base/src')
      );
      expect(preset).toEqual(closure.tokens);
      expect(preset).toContain('leading-[1.1]');
      expect(preset).toContain('tracking-tighter');
      for (const render of [renderProtoStyleTokenCss, renderProtoShadowStyleTokenCss]) {
        const css = render([...preset]);
        expect(css).not.toContain('Unsupported Proto UI style tokens');
      }
      // Full family+Base source collection far exceeds the 5s default once
      // multi-profile recipes are projected; under concurrent suites it can
      // also exceed 120s, so keep the real scan unfiltered.
    },
    300_000
  );
});
