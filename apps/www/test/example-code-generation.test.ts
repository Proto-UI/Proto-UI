// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeTypes } from '@vue/compiler-dom';
import { parse } from '@vue/compiler-sfc';
import { parseFragment } from 'parse5';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { getComponentEntry } from '../../../packages/cli/src/registry/components';
import { planDemoFolder } from '../scripts/example_code_generation/cli';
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
import { codeMap as buttonExamples } from '../src/content/docs/demo_components/button/buttonCode';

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

  it('round-trips quoted text and nested arrays through HTML and Vue bindings', async () => {
    const label = `"don't" & &quot; <go> \\n\r\nnext`;
    const items = [
      [label, '\\n'],
      ['\r', '\n', '\r\n', '&amp;'],
    ];
    const demo: DemoSpec = {
      type: 'demo',
      root: { kind: 'proto', prototypeId: 'shadcn-button', props: { label, items } },
    };

    const [wc] = parseFragment(generateWebComponentCode(demo)).childNodes;
    if (!wc || !('attrs' in wc)) throw new Error('Missing Web Component');
    expect(wc.attrs.find((attr) => attr.name === 'label')?.value).toBe(label);
    const itemsAttr = wc.attrs.find((attr) => attr.name === 'items');
    if (!itemsAttr) throw new Error('Missing Web Component items');
    expect(JSON.parse(itemsAttr.value)).toEqual(items);

    const { descriptor, errors } = parse(await generateVueCode(demo));
    expect(errors).toEqual([]);
    const component = descriptor.template?.ast?.children.find(
      (node) => node.type === NodeTypes.ELEMENT
    );
    if (!component) throw new Error('Missing Vue component');
    expect(component.props.find((prop) => prop.name === 'label')).toMatchObject({
      type: NodeTypes.ATTRIBUTE,
      value: { content: label },
    });
    // Vue parses v-bind as JavaScript after entity decoding. The formatter may change quote style.
    expect(component.props.find((prop) => prop.name === 'bind')).toMatchObject({
      arg: { content: 'items' },
      exp: {
        ast: {
          type: 'ArrayExpression',
          elements: items.map((row) => ({
            type: 'ArrayExpression',
            elements: row.map((value) => ({ type: 'StringLiteral', value })),
          })),
        },
      },
    });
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

function readImports(script: string, runtimePackage?: string) {
  const file = ts.createSourceFile('demo.tsx', script, ts.ScriptTarget.Latest);
  return file.statements
    .filter(ts.isImportDeclaration)
    .filter(
      ({ moduleSpecifier }) =>
        !ts.isStringLiteral(moduleSpecifier) || moduleSpecifier.text !== runtimePackage
    )
    .map((statement) => {
      const names = statement.importClause?.namedBindings;
      if (!ts.isStringLiteral(statement.moduleSpecifier) || !names || !ts.isNamedImports(names)) {
        throw new Error('Expected named component imports');
      }
      return [
        statement.moduleSpecifier.text,
        names.elements.map((entry) => entry.getText(file)),
      ] as const;
    });
}

describe('example regeneration scope', () => {
  const root = resolve('apps/www/src/content/docs/demo_components');

  it.each([
    ['checkbox', 'checkboxCode.ts'],
    ['input-otp', 'input-otpCode.ts'],
  ])('preserves the manual %s map without creating a competing projection', async (folder, map) => {
    const directory = resolve(root, folder);
    await expect(planDemoFolder(directory, false)).resolves.toBeNull();
    await expect(planDemoFolder(directory, true)).rejects.toThrow(resolve(directory, map));
  });

  it('regenerates Button alongside Base Button and uses only available host exports', async () => {
    const plan = await planDemoFolder(resolve(root, 'button'), true);
    if (!plan?.authored) throw new Error('Button must retain its four authored host projections');
    expect(plan.outFile).toBe(resolve(root, 'button/buttonCode.ts'));
    const entry = getComponentEntry('shadcn-button');
    if (!entry) throw new Error('Missing public Button entry');
    const adapters = {
      react: 'createReactAdapter',
      vue: 'createVueAdapter',
      vue2: 'createVue2Adapter',
    };
    for (const id of ['demo-button', 'demo-button-sizes']) {
      const demo = plan.authored.demos.find((example) => example.demoId === id);
      if (!demo) throw new Error(`Missing Button example ${id}`);
      for (const host of ['wc', 'react', 'vue', 'vue2'] as const) {
        const code = buttonExamples[host][id];
        expect(code, `${id}/${host}`).toBe(demo[host]);
        // The preview's copy action returns this snippet without the companion application files.
        const notes = code
          .split('\n')
          .filter((line) => line.trimStart().startsWith('//'))
          .join('\n');
        for (const dependency of [
          '@proto.ui/prototypes-lucide',
          './styles/proto-ui-style.css',
          './button-demo.css',
          '.sr-only',
        ]) {
          expect(notes, `${id}/${host}`).toContain(dependency);
        }
        if (host === 'wc') {
          expect(notes, id).toContain('src/main.ts');
          expect(notes, id).toContain("import '../proto-ui/components/wc';");
          continue;
        }
        let script = code;
        if (host !== 'react') {
          const { descriptor, errors } = parse(code);
          expect(errors).toEqual([]);
          script = (host === 'vue' ? descriptor.scriptSetup : descriptor.script)!.content;
        }
        const imports = readImports(script, host === 'react' ? 'react' : 'vue');
        expect(imports).toHaveLength(3);
        expect(imports).toEqual(
          expect.arrayContaining([
            [`@proto.ui/adapter-${host}`, [adapters[host]]],
            ['@proto.ui/prototypes-lucide/icons/arrow-right', ['lucideArrowRightIcon']],
            [
              `../proto-ui/components/${host}`,
              entry.items.map((item) => (host === 'react' ? item.reactExport : item.vueExport)),
            ],
          ])
        );
      }
    }
  });
});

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
