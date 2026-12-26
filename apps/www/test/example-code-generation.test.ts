// @vitest-environment node
import { readFileSync } from 'node:fs';
import { parse } from '@vue/compiler-sfc';
import ts from 'typescript';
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
  generatePrototypeMapping,
  getPrefix,
  resolveImportPath,
} from '../scripts/example_code_generation/generate-prototype';
import { buildCodeFileContent } from '../scripts/example_code_generation/source';
import type { DemoSpec } from '../src/components/PrototypePreviewer/demo-types';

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

function readImports(script: string) {
  const file = ts.createSourceFile('demo.tsx', script, ts.ScriptTarget.Latest);
  return file.statements.filter(ts.isImportDeclaration).map((statement) => {
    const names = statement.importClause?.namedBindings;
    if (!ts.isStringLiteral(statement.moduleSpecifier) || !names || !ts.isNamedImports(names)) {
      throw new Error('Expected named component imports');
    }
    return [statement.moduleSpecifier.text, names.elements.map((entry) => entry.name.text)];
  });
}

describe('example_code_generation package mapping', () => {
  const demo: DemoSpec = {
    type: 'demo',
    root: {
      kind: 'box',
      children: [
        { kind: 'proto', prototypeId: 'liquid-glass-toggle', children: ['Toggle'] },
        {
          kind: 'box',
          ref: 'options',
          dynamicChildren: {
            prototypeIds: ['base-tabs-trigger', 'liquid-glass-toggle', 'base-tabs-list'],
          },
        },
      ],
    },
  };

  it('groups static and declared dynamic dependencies per package without rendering future children', async () => {
    const expected = [
      ['@proto.ui/prototypes-liquid-glass', ['LiquidGlassToggle']],
      ['@proto.ui/prototypes-base', ['BaseTabsList', 'BaseTabsTrigger']],
    ];
    const vue = parse(await generateVueCode(demo));
    expect(vue.errors).toEqual([]);
    expect(readImports(vue.descriptor.scriptSetup!.content)).toEqual(expected);
    expect(vue.descriptor.template!.content).toContain(
      '<LiquidGlassToggle>Toggle</LiquidGlassToggle>'
    );
    expect(vue.descriptor.template!.content).not.toContain('BaseTabs');
    expect(readImports(await generateReactCode(demo))).toEqual(expected);
    const next: DemoSpec = { type: 'demo', root: { kind: 'proto', prototypeId: 'shadcn-button' } };
    expect(readImports(await generateReactCode(next))).toEqual([
      ['@proto.ui/prototypes-shadcn', ['ShadcnButton']],
    ]);
  });

  it('uses exactly one selected facade per host and keeps the requested React export', async () => {
    const components = generatePrototypeMapping(demo.root);
    const names = ['BaseTabsList', 'BaseTabsTrigger', 'LiquidGlassToggle'];
    const reactPath = '../proto-ui/components/react';
    const vuePath = '../proto-ui/components/vue';
    const react = await generateReactCode(demo, 'ToggleDemo', { components, path: reactPath });
    const vue = parse(await generateVueCode(demo, { components, path: vuePath }));
    expect(readImports(react)).toEqual([[reactPath, names]]);
    expect(react).toContain('export function ToggleDemo()');
    expect(vue.errors).toEqual([]);
    expect(readImports(vue.descriptor.scriptSetup!.content)).toEqual([[vuePath, names]]);
  });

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

it('preserves authored snippets as literal data for every runtime, including nested substitutions', async () => {
  const snippet = 'const label = `Hello ${name}`;\nconst slash = "\\\\";';
  const demoId = "owner's-example";
  const source = await buildCodeFileContent(
    [{ demoId, wc: snippet, react: snippet, vue: snippet, vue2: snippet }],
    'authored-code.ts'
  );
  const file = ts.createSourceFile('example.ts', source, ts.ScriptTarget.Latest);
  const snippets: string[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isStringLiteral(node.name) &&
      node.name.text === demoId
    ) {
      const expression = node.initializer;
      if (
        !ts.isCallExpression(expression) ||
        !ts.isNoSubstitutionTemplateLiteral(expression.arguments[0])
      ) {
        throw new Error('Expected a literal example');
      }
      snippets.push(expression.arguments[0].text.trim());
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  expect(snippets).toEqual([snippet, snippet, snippet, snippet]);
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
