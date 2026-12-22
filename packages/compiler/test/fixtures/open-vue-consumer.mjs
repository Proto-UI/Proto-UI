import assert from 'node:assert/strict';
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../../', import.meta.url));

export async function openVueConsumer(
  t,
  runtime,
  {
    source,
    also = [],
    bindings,
    files,
    client,
    origin,
    transform,
    nodeModules,
    workspaceAdapter = false,
  }
) {
  const emit = runtime === 'vue2' ? emitVue2 : emitVue3;
  const dependency = runtime === 'vue2' ? 'vue2' : 'vue';
  for (const each of [source, ...also])
    assert.equal(each.status, 'produced', JSON.stringify(each.diagnostics));
  const directory = await mkdtemp(path.join(tmpdir(), `proto-generated-${runtime}-`));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const modules = path.join(directory, 'node_modules');
  if (nodeModules) {
    assert.ok(path.isAbsolute(nodeModules), 'installed node_modules must be an absolute path');
    assert.equal(workspaceAdapter, false, 'installed consumers cannot link a workspace adapter');
    const installed = path.resolve(nodeModules);
    assert.ok((await lstat(installed)).isDirectory(), 'installed node_modules must be a directory');
    assert.ok(
      (await lstat(path.join(installed, '@proto.ui/compiler'))).isDirectory(),
      'the installed consumer must contain a copied compiler package'
    );
    await symlink(await realpath(installed), modules, 'dir');
  } else {
    await mkdir(path.join(modules, '@proto.ui'), { recursive: true });
    await symlink(compiler, path.join(modules, '@proto.ui/compiler'), 'dir');
    await symlink(
      path.dirname(require.resolve(`${dependency}/package.json`)),
      path.join(modules, 'vue'),
      'dir'
    );
    if (workspaceAdapter)
      await symlink(
        path.resolve(compiler, '../adapters/base'),
        path.join(modules, '@proto.ui/adapter-base'),
        'dir'
      );
  }
  const generated = new Map();
  for (const each of [source, ...also]) {
    const code = emit(each.component, { bindings });
    const output = transform ? transform(code, each.component.name) : code;
    generated.set(each.component.name, output);
    await writeFile(path.join(directory, `${each.component.name}.ts`), output);
  }
  for (const [fixture, name] of files) {
    await copyFile(new URL(`../consumers/${fixture}`, import.meta.url), path.join(directory, name));
  }
  const entry = path.join(directory, client);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([entry], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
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
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );

  const bundle = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    metafile: true,
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  if (origin) await page.goto(origin);
  else await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return { page, errors, generated, metafile: bundle.metafile, directory, modules };
}
