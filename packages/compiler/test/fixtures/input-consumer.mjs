import assert from 'node:assert/strict';
import { copyFile, mkdir, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { factory as f, printNode } from '../../src/emit/typescript-ast.ts';
import ts from 'typescript';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../../', import.meta.url));
export const emitters = {
  react: emitReact,
  vue3: emitVue3,
  vue2: emitVue2,
  'web-components': emitWebComponents,
};
const dependencies = {
  react: ['react', 'react-dom', '@types/react', '@types/react-dom'],
  vue2: ['vue2'],
  vue3: ['vue'],
  'web-components': [],
};

/** Type-check the emitted module and its handwritten consumer together, then bundle the app. */
export async function bundleInputConsumer(directory, host, ir, client, shared) {
  const root = path.join(directory, host);
  const links = [
    ['@proto.ui/compiler', compiler],
    ['@proto.ui/module-feedback', path.resolve(compiler, '../modules/feedback')],
    ...dependencies[host].map((name) => [
      name === 'vue2' ? 'vue' : name,
      path.dirname(require.resolve(`${name}/package.json`)),
    ]),
  ];
  for (const [name, source] of links) {
    const destination = path.join(root, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  }
  await writeFile(path.join(root, `${ir.name}.ts`), emitters[host](ir));
  for (const file of [shared, `${host}/${client}`].filter(Boolean)) {
    await copyFile(
      new URL(`../consumers/${file}.in`, import.meta.url),
      path.join(root, path.basename(file))
    );
  }
  const app = path.join(root, client);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([app], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      types: [],
      allowImportingTsExtensions: true,
      strict: true,
      noEmit: true,
    })
  );
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => root,
      getNewLine: () => '\n',
    })
  );
  const bundle = await build({
    entryPoints: [app],
    bundle: true,
    write: false,
    jsx: 'automatic',
    define: {
      'process.env.NODE_ENV': '"development"',
      __VUE_OPTIONS_API__: 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
  });
  return bundle.outputFiles[0].text;
}

const sdk = {
  react: [
    ['react', 'createElement'],
    ['react', 'StrictMode'],
    ['react', 'startTransition'],
    ['react', 'useLayoutEffect'],
    ['react', 'useState'],
    ['react-dom/client', 'createRoot'],
    ['react-dom', 'flushSync'],
  ],
  vue2: [['vue', 'default', 'Vue']],
  vue3: [
    ['vue', 'createApp'],
    ['vue', 'h'],
    ['vue', 'ref'],
    ['vue', 'nextTick'],
  ],
};

/** `component` is the export under test, or all the exports a trace mounts from one module.
 * `imports` are modules that the traced ones reach as `generated:<name>`. StrictMode renders
 * and attaches twice only in the `development` build of React. */
export async function inputTraces(
  browser,
  target,
  component,
  modules,
  trace,
  { imports = {}, build: mode = 'production' } = {}
) {
  const resolveDir = fileURLToPath(new URL('../../', import.meta.url));
  const exports = [
    ...(sdk[target] ?? []),
    ...Object.keys(modules).flatMap((name) =>
      Array.isArray(component)
        ? component.map((part) => [`generated:${name}`, part])
        : [[`generated:${name}`, component, name]]
    ),
  ].map(([module, name, alias]) =>
    printNode(
      f.createExportDeclaration(
        undefined,
        false,
        f.createNamedExports([f.createExportSpecifier(false, alias && name, alias ?? name)]),
        f.createStringLiteral(module)
      )
    )
  );
  const bundle = await build({
    stdin: { contents: exports.join('\n'), loader: 'ts', resolveDir },
    bundle: true,
    write: false,
    globalName: 'consumer',
    define: {
      'process.env.NODE_ENV': JSON.stringify(mode),
      __VUE_OPTIONS_API__: 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
    ...(target === 'vue2' && { alias: { vue: require.resolve('vue2') } }),
    plugins: [
      {
        name: 'input-traces',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path: path.slice('generated:'.length),
            namespace: 'generated',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'generated' }, ({ path }) => ({
            contents: modules[path] ?? imports[path],
            loader: 'ts',
            resolveDir,
          }));
        },
      },
    ],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const result = {};
    for (const name of Object.keys(modules))
      result[name] = await page.evaluate(trace, { target, name });
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await page.close();
  }
}

export const nativeInputTargets = Object.keys(sdk);
