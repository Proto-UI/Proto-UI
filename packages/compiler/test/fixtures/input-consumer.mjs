import assert from 'node:assert/strict';
import { copyFile, mkdir, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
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
export async function bundleInputConsumer(directory, host, ir, client, shared, options) {
  const root = path.join(directory, host);
  const links = [
    ['@proto.ui/compiler', compiler],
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
  await writeFile(path.join(root, `${ir.name}.ts`), emitters[host](ir, options));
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
