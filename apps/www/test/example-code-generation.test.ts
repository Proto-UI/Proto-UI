// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  generateReactCode,
  generateVueCode,
  generateWebComponentCode,
  propsToHtmlAttrs,
  propsToReactProps,
  propsToVueAttrs,
} from '../scripts/example_code_generation/generate-code';
import {
  getPrefix,
  resolveImportPath,
} from '../scripts/example_code_generation/generate-prototype';

describe('example_code_generation prop serialization', () => {
  it('emits valid Vue v-bind bindings for non-string props and escapes string attributes', () => {
    expect(
      propsToVueAttrs({
        open: true,
        disabled: false,
        rows: 3,
        items: ['a', 'b'],
        label: 'Say "hi" & <go>',
        omitted: undefined,
        handler: () => {},
      })
    ).toBe(
      `open :disabled="false" :rows="3" :items='["a","b"]' label="Say &quot;hi&quot; &amp; &lt;go&gt;"`
    );
  });

  it('escapes quotes/newlines in React string props and omits undefined/functions', () => {
    expect(
      propsToReactProps({
        open: true,
        disabled: false,
        title: 'Line 1\n"Line 2"',
        plain: 'Hello',
        rows: 4,
        omitted: undefined,
        handler: () => {},
      })
    ).toBe(`open disabled={false} title={"Line 1\\n\\"Line 2\\""} plain="Hello" rows={4}`);
  });

  it('quotes and escapes HTML attributes for Web Components', () => {
    expect(
      propsToHtmlAttrs({
        defaultOpen: true,
        disabled: false,
        maxRows: 5,
        items: ['a', 'b'],
        placeholder: 'Type "here"',
        omitted: undefined,
      })
    ).toBe(
      `default-open max-rows="5" items="[&quot;a&quot;,&quot;b&quot;]" placeholder="Type &quot;here&quot;"`
    );
  });

  it('formats generated Vue, React, and Web Component code containing boolean false, numbers, and arrays without parser failure', async () => {
    const spec = {
      type: 'demo' as const,
      root: {
        kind: 'proto' as const,
        prototypeId: 'shadcn-button',
        props: { disabled: false, rows: 3, items: ['a', 'b'], title: 'Quote "here"' },
        children: ['Click'],
      },
    };
    const vue = await generateVueCode(spec);
    const react = await generateReactCode(spec);
    const wc = generateWebComponentCode(spec);
    expect(vue).toContain(':disabled="false"');
    expect(vue).toContain(':rows="3"');
    expect(react).toContain('disabled={false}');
    expect(react).toContain('rows={3}');
    expect(wc).toContain('rows="3"');
    expect(wc).not.toContain('disabled');
  });
});

describe('example_code_generation package mapping', () => {
  it('maps single-word and multi-word prototype families to @proto.ui/prototypes-*', () => {
    expect(getPrefix('shadcn-tabs-root')).toBe('shadcn');
    expect(getPrefix('liquid-glass-toggle')).toBe('liquid-glass');
    expect(resolveImportPath(getPrefix('base-button'))).toBe('@proto.ui/prototypes-base');
    expect(resolveImportPath(getPrefix('shadcn-button'))).toBe('@proto.ui/prototypes-shadcn');
    expect(resolveImportPath(getPrefix('brutalist-button'))).toBe('@proto.ui/prototypes-brutalist');
    expect(resolveImportPath(getPrefix('duostrap-button'))).toBe('@proto.ui/prototypes-duostrap');
    expect(resolveImportPath(getPrefix('liquid-glass-toggle'))).toBe(
      '@proto.ui/prototypes-liquid-glass'
    );
  });
});

describe('shadcn prototype evidence scripts flag parsing', () => {
  it.each([
    'scripts/prototypes/shadcn-card-evidence.mjs',
    'scripts/prototypes/shadcn-command-evidence.mjs',
    'scripts/prototypes/shadcn-select-evidence.mjs',
    'scripts/prototypes/shadcn-textarea-evidence.mjs',
  ])('%s skips --flag arguments when resolving the output directory', (scriptPath) => {
    const source = readFileSync(scriptPath, 'utf8');
    expect(source).toContain("process.argv.slice(2).find((arg) => !arg.startsWith('--'))");
    expect(source).not.toContain('resolve(process.argv[2] ??');
  });
});
