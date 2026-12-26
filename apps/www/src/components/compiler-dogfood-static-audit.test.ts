// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Direct dependencies only. Never import a consumer, execute a demo, or count
// the import examples embedded in generated docs as live website adapters.
type Category =
  | 'previewer-fallback' // arbitrary user/preview prototypes and retry chunks
  | 'material-scene-provider' // canvas, portal and resident motion services
  | 'wc-idl-blocked' // missing WC or missing host capability (split, native input)
  | 'shared-context-blocked' // families that cannot mix two Context protocols
  | 'pending-cutover-lane2' // site shell
  | 'pending-cutover-lane3' // WC registry
  | 'pending-cutover-lane4'; // framework renderers

type Exception = { category: Category; uses: string[] };
const allow = (category: Category, ...uses: string[]): Exception => ({ category, uses });
const wc = 'web-component:AdaptToWebComponent';
const props = `${wc},setElementProps`;
const adapt = 'AdaptToWebComponent(proto)';
const material =
  'base/web-material:createCanvasBackdropLease,createWebMaterialPreferences,createWebMaterialSink,type MaterialPaletteSnapshot';
const scene = 'material-scene-provider';
const fallback = 'previewer-fallback';
const blocked = 'wc-idl-blocked';
const shared = 'shared-context-blocked';

// Each import and each invocation is a separate allowance, including repeats.
// Delete the corresponding entry in the same change as its cutover.
const exceptions: Record<string, Exception> = {
  'scripts/runtime-retry-urls.mjs': allow(fallback, 'react:retry', 'vue:retry', 'vue2:retry'),
  'src/pages/en/test/liquid-glass-portal.astro': allow(
    scene,
    'base/web-material:inspectCanvasBackdrop',
    'base:registerWebPortalDestination,resolveWebPortalDestinationBinding'
  ),
  'src/components/code-example-tabs.ts': allow(
    shared,
    `${props},type WebComponentAdapterElement`,
    'AdaptToWebComponent(shadcnTabs[part])'
  ),
  'src/components/code-example-tree.ts': allow(shared, props, adapt),
  'src/components/documentation-image-controls.ts': allow(
    shared,
    props,
    'AdaptToWebComponent(prototype as any)'
  ),
  'src/components/library-card-client.ts': allow(
    scene,
    'web-component:getElementProps,setElementProps'
  ),
  'src/components/library-liquid-card-client.ts': allow(
    scene,
    wc,
    'AdaptToWebComponent(LiquidGlassSurface)'
  ),
  'src/components/library-liquid-scene.ts': allow(scene, material),
  'src/components/native-file-input-preview.ts': allow(
    fallback,
    'react:createReactAdapter',
    'createReactAdapter()'
  ),
  'src/components/site-shadcn-controls.ts': allow(shared, props, 'AdaptToWebComponent(prototype)'),
  'src/components/PrototypePreviewer/canonical-motion-palette.ts': allow(
    scene,
    'type base:ResidentMotionPaletteSource'
  ),
  'src/components/PrototypePreviewer/demo-renderer.ts': allow(
    fallback,
    'react:dynamic',
    'vue:dynamic',
    'vue2:dynamic'
  ),
  'src/components/PrototypePreviewer/preview-material-provider.ts': allow(
    scene,
    'base:subscribeWebPortalProjection,isWebPortalMaterialSuspended,subscribeWebPortalMaterialSuspension'
  ),
  'src/components/PrototypePreviewer/preview-material-scene.ts': allow(
    scene,
    'base:registerWebPortalDestination',
    'base/web-material:createCanvasBackdropLease,createWebMaterialSink,createWebMaterialPreferences,type MaterialPaletteSnapshot'
  ),
  'src/components/PrototypePreviewer/renderers/react.ts': allow(
    fallback,
    'type react:ReactRuntime,createReactAdapter as CreateReactAdapter',
    'createReactAdapter()'
  ),
  'src/components/PrototypePreviewer/renderers/vue.ts': allow(
    fallback,
    'type vue:VueRuntime as AdapterVueRuntime,createVueAdapter as CreateVueAdapter',
    'createVueAdapter()'
  ),
  'src/components/PrototypePreviewer/renderers/vue2.ts': allow(
    fallback,
    'type vue2:createVue2Adapter as CreateVue2Adapter',
    'createVue2Adapter()'
  ),
  'src/components/PrototypePreviewer/renderers/wc.ts': allow(
    fallback,
    'web-component:getElementAssociations,getElementProps,setElementAssociations,setElementProps'
  ),
  'src/components/PrototypePreviewer/runtimes/react-runtime.ts': allow(
    fallback,
    'react:dynamic',
    'createReactAdapter()'
  ),
  'src/components/PrototypePreviewer/runtimes/vue-runtime.ts': allow(
    fallback,
    'type vue:VueRuntime as AdapterVueRuntime',
    'vue:dynamic',
    'createVueAdapter()'
  ),
  'src/components/PrototypePreviewer/runtimes/vue2-runtime.ts': allow(
    fallback,
    'type vue2:Vue2Runtime as AdapterVue2Runtime',
    'vue2:dynamic',
    'createVue2Adapter()'
  ),
  'src/components/PrototypePreviewer/runtimes/wc-runtime.ts': allow(
    fallback,
    'web-component:setElementProps'
  ),
  'src/components/PrototypePreviewer/shadow-split-acceptance.ts': allow(
    blocked,
    `${wc},type ShadowColorSchemeSource`,
    adapt
  ),
  'src/components/PrototypePreviewer/shadow-split-compiled.ts': allow(
    blocked,
    'web-component:setElementProps'
  ),
  'src/components/PrototypePreviewer/shadow-split-dialog.ts': allow(blocked, props, adapt),
  'src/components/PrototypePreviewer/shadow-split-motion.ts': allow(blocked, wc, adapt),
  'src/components/PrototypePreviewer/shadow-split-tabs.ts': allow(shared, wc, adapt),
  'src/components/PrototypePreviewer/shadow-split-text-input.ts': allow(blocked, props, adapt),
  'src/components/PrototypePreviewer/wc-registry.ts': allow(fallback, props, adapt),
};

const adapter = '@proto.ui/adapter-';
const factory =
  /^(?:AdaptTo(?:WebComponent|React|Vue2?)|create(?:React|Vue2?|WebComponent)Adapter)$/;
const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

function scripts(file: string, text: string) {
  if (!/\.(?:astro|mdx?|vue|svelte|html)$/.test(file)) return [text];
  const blocks: string[] = [];
  // Documentation examples are data. Keep MDX module declarations and
  // expressions, Astro frontmatter and every inline script as separate units.
  if (/\.mdx?$/.test(file)) text = text.replace(/^\s*(```+|~~~+).*?^\s*\1\s*$/gms, '');
  text = text.replace(/^---\r?\n([\s\S]*?)^---\s*$/m, (_, source) => {
    blocks.push(source);
    return '';
  });
  text = text.replace(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi, (_, source) => {
    blocks.push(source);
    return '';
  });
  if (/\.mdx$/.test(file)) {
    text = text.replace(/^(?:import|export)\b[\s\S]*?(?=;|\n[ \t]*\n|(?![\s\S]))/gm, (source) => {
      blocks.push(source);
      return '';
    });
  }
  if (/\.mdx?$/.test(file)) text = text.replace(/`[^`\n]*`/g, '');
  // Keep nested object literals in inline component expressions intact.
  for (const match of text.matchAll(/\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)) blocks.push(match[1]);
  return blocks;
}

function scan(file: string, text: string) {
  const uses: string[] = [];
  let compiled = false;
  const aliases = new Map<string, string>();
  for (const source of scripts(file, text)) {
    if (
      !aliases.size &&
      !/(?:AdaptTo|create\w+Adapter|@proto\.ui\/adapter-|generated\/compiled\/|virtual:proto-ui\/wc\/|\\u)/.test(
        source
      )
    )
      continue;
    const ast = ts.createSourceFile(
      file,
      source,
      ts.ScriptTarget.Latest,
      true,
      /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    for (const statement of ast.statements) {
      if (!ts.isImportDeclaration(statement)) continue;
      const names = statement.importClause?.namedBindings;
      if (names && ts.isNamedImports(names))
        for (const item of names.elements) {
          const original = (item.propertyName ?? item.name).text;
          if (factory.test(original)) aliases.set(item.name.text, original);
        }
    }
    function moduleUse(node: ts.Node | undefined, kind: string, typeOnly = false) {
      if (!node) return;
      if (ts.isTemplateExpression(node)) node = node.head;
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
        node = node.left;
      if (!ts.isStringLiteralLike(node) && !ts.isTemplateHead(node)) return;
      if (
        !typeOnly &&
        (node.text.includes('generated/compiled/') || node.text.startsWith('virtual:proto-ui/wc/'))
      )
        compiled = true;
      if (node.text.startsWith(adapter))
        uses.push(`${typeOnly ? 'type ' : ''}${node.text.slice(adapter.length)}:${kind}`);
    }
    function visit(node: ts.Node) {
      if (ts.isImportDeclaration(node)) {
        const clause = node.importClause;
        const bindings = clause?.namedBindings;
        const typeOnly =
          clause?.phaseModifier === ts.SyntaxKind.TypeKeyword ||
          (!clause?.name &&
            !!bindings &&
            ts.isNamedImports(bindings) &&
            bindings.elements.length > 0 &&
            bindings.elements.every((item) => item.isTypeOnly));
        const names = [clause?.name?.text];
        if (bindings && ts.isNamedImports(bindings)) {
          for (const item of bindings.elements) {
            names.push(normalize(item.getText(ast)));
            const original = (item.propertyName ?? item.name).text;
            if (factory.test(original) && !typeOnly && !item.isTypeOnly) {
              if (!node.moduleSpecifier.getText(ast).includes(adapter))
                uses.push(`import ${original}`);
            }
          }
        } else if (bindings) names.push(bindings.getText(ast));
        moduleUse(node.moduleSpecifier, names.filter(Boolean).join(',') || 'side-effect', typeOnly);
        return;
      }
      if (ts.isTypeQueryNode(node)) return;
      if (ts.isExportDeclaration(node)) moduleUse(node.moduleSpecifier, 'export', node.isTypeOnly);
      // A reference handed to another function or assigned to a new alias is
      // also an escape from the admitted direct-call sites. Reject it explicitly.
      if (
        ts.isIdentifier(node) ||
        (ts.isStringLiteralLike(node) && ts.isElementAccessExpression(node.parent))
      ) {
        const name = aliases.get(node.text) ?? node.text;
        const target =
          (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) ||
          (ts.isElementAccessExpression(node.parent) && node.parent.argumentExpression === node)
            ? node.parent
            : node;
        if (
          /^AdaptTo(?:WebComponent|React|Vue2?)$/.test(name) &&
          !(ts.isCallExpression(target.parent) && target.parent.expression === target)
        )
          uses.push(`reference ${name}`);
      }
      if (ts.isExternalModuleReference(node)) moduleUse(node.expression, 'require');
      if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
        moduleUse(node.argument.literal, 'import', true);
      if (ts.isPropertyAssignment(node)) moduleUse(node.initializer, 'retry');
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        if (callee.kind === ts.SyntaxKind.ImportKeyword) moduleUse(node.arguments[0], 'dynamic');
        if (
          ts.isPropertyAccessExpression(callee) &&
          callee.name.text === 'glob' &&
          ts.isMetaProperty(callee.expression) &&
          callee.expression.name.text === 'meta'
        ) {
          const pattern = node.arguments[0];
          if (pattern && ts.isArrayLiteralExpression(pattern)) {
            for (const item of pattern.elements) moduleUse(item, 'glob');
          } else moduleUse(pattern, 'glob');
        }
        if (ts.isIdentifier(callee) && callee.text === 'require')
          moduleUse(node.arguments[0], 'require');
        const name = ts.isIdentifier(callee)
          ? (aliases.get(callee.text) ?? callee.text)
          : ts.isPropertyAccessExpression(callee)
            ? callee.name.text
            : ts.isElementAccessExpression(callee) &&
                ts.isStringLiteralLike(callee.argumentExpression)
              ? callee.argumentExpression.text
              : '';
        if (factory.test(name))
          uses.push(
            `${name}(${name.startsWith('AdaptTo') ? normalize(node.arguments[0]?.getText(ast) ?? '') : ''})`
          );
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
  }
  return { uses: uses.sort(), compiled };
}

function* files(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      // src/pages/en/test is a shipped route, so do not skip directories named test.
      if (!['__tests__', 'tests'].includes(entry.name)) yield* files(path);
    } else if (!/\.(?:test|spec)\./.test(entry.name)) yield path;
  }
}

describe('static compiler dogfood', () => {
  it('checks both additions and stale exceptions, including extra calls in admitted files', () => {
    const root = resolve('apps/www');
    const actual: Record<string, string[]> = {};
    const compiled: string[] = [],
      runtime: string[] = [],
      types: string[] = [];
    for (const dir of ['src', 'scripts'])
      for (const path of files(join(root, dir))) {
        const file = relative(root, path).split(sep).join('/');
        const result = scan(file, readFileSync(path, 'utf8'));
        if (result.compiled) compiled.push(file);
        if (!result.uses.length) continue;
        actual[file] = result.uses;
        (result.uses.every((use) => use.startsWith('type ')) ? types : runtime).push(file);
      }
    const mixed = compiled.filter((file) => runtime.includes(file));
    console.info(
      `[dogfood] direct compiled ${compiled.length}, runtime ${runtime.length}, both ${mixed.length}, compiled-only ${compiled.length - mixed.length}, runtime-only ${runtime.length - mixed.length}, type-only ${types.length}`,
      {
        compiled,
        runtime: runtime.map((file) => `${file} (${exceptions[file]?.category ?? 'UNTRACKED'})`),
        mixed,
        types,
      }
    );
    expect(actual).toEqual(
      Object.fromEntries(
        Object.entries(exceptions).map(([file, entry]) => [file, [...entry.uses].sort()])
      )
    );
  });
  it('recognizes aliases, repeated calls, namespace access, dynamic imports and re-exports', () => {
    expect(
      scan(
        'fixture.ts',
        `import { AdaptToReact as wrap } from '@proto.ui/adapter-react'; wrap(A); wrap(A); ui.AdaptToVue(B); ui['AdaptToVue2'](C); import('@proto.ui/adapter-vue'); export * from '@proto.ui/adapter-base'; require('@proto.ui/adapter-other');`
      ).uses
    ).toEqual(
      [
        'react:AdaptToReact as wrap',
        'AdaptToReact(A)',
        'AdaptToReact(A)',
        'AdaptToVue(B)',
        'AdaptToVue2(C)',
        'vue:dynamic',
        'base:export',
        'other:require',
      ].sort()
    );
  });
  it('rejects indirect adapter references and scans executable MDX across line breaks', () => {
    expect(
      scan('aliases.ts', `const invoke = AdaptToReact; invoke(C); (ui.AdaptToVue)(D);`).uses
    ).toEqual(['reference AdaptToReact', 'reference AdaptToVue']);
    expect(
      scan(
        'page.mdx',
        `import {
  AdaptToReact as render
} from '@proto.ui/adapter-react';

{AdaptToVue(A, {root: true})}`
      ).uses
    ).toEqual(['AdaptToVue(A)', 'react:AdaptToReact as render']);
    expect(scan('route.ts', "import('@proto.ui/adapter-' + framework)").uses).toEqual([':dynamic']);
  });
  it('counts linked WC modules and Vite glob consumers without executing them', () => {
    expect(
      scan('tabs.ts', `import {Content} from 'virtual:proto-ui/wc/tabs-content';`).compiled
    ).toBe(true);
    expect(
      scan(
        'icons.ts',
        `const icons = import.meta.glob<Icon>('../generated/compiled/wc/icon-*.ts');`
      ).compiled
    ).toBe(true);
    expect(
      scan('loader.ts', `import.meta.glob(['@proto.ui/adapter-react', './other']);`).uses
    ).toEqual(['react:glob']);
  });
  it('separates type-only references from live compiled consumers', () => {
    expect(
      scan(
        'example.ts',
        `import {type Runtime} from '@proto.ui/adapter-vue'; import type { T } from '../generated/compiled/wc/card';`
      )
    ).toEqual({ compiled: false, uses: ['type vue:type Runtime'] });
    expect(scan('example.ts', `import { Button } from '../generated/compiled/wc/button';`)).toEqual(
      { compiled: true, uses: [] }
    );
    expect(
      scan(
        'example.mdx',
        `import { AdaptToVue as adapt } from '@proto.ui/adapter-vue';\n\n{adapt(A)}`
      ).uses
    ).toEqual(['AdaptToVue(A)', 'vue:AdaptToVue as adapt']);
  });
  it('covers Astro frontmatter and scripts while ignoring comments, snippets and fenced examples', () => {
    expect(
      scan(
        'fixture.astro',
        `---\nimport '@proto.ui/adapter-base';\n---\n<script>AdaptToReact(A)</script><script>AdaptToVue(B)</script>`
      ).uses
    ).toEqual(['AdaptToReact(A)', 'AdaptToVue(B)', 'base:side-effect']);
    expect(scan('docs.mdx', '```ts\nAdaptToReact(A)\n```').uses).toEqual([]);
    expect(
      scan(
        'code.ts',
        "// AdaptToVue(B)\nconst example = `import '@proto.ui/adapter-react'; AdaptToReact(A)`"
      ).uses
    ).toEqual([]);
  });
});
