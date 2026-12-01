import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitVue2 } from '@proto.ui/compiler/targets/vue2';
import { emitVue3 } from '@proto.ui/compiler/targets/vue3';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../../', import.meta.url));
const hosts = {
  vue2: { emit: emitVue2, vue: 'vue2' },
  vue3: { emit: emitVue3, vue: 'vue' },
  'web-components': { emit: emitWebComponents },
};

export async function openGeneratedConsumer(
  t,
  runtime,
  { source, bindings, files, client, origin }
) {
  const { emit, vue } = hosts[runtime];
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  const generated = emit(source.component, { bindings });
  const directory = await mkdtemp(path.join(tmpdir(), `proto-generated-${runtime}-`));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const modules = path.join(directory, 'node_modules');
  await mkdir(path.join(modules, '@proto.ui'), { recursive: true });
  await symlink(compiler, path.join(modules, '@proto.ui/compiler'), 'dir');
  if (vue) {
    await symlink(
      path.dirname(require.resolve(`${vue}/package.json`)),
      path.join(modules, 'vue'),
      'dir'
    );
  }
  await writeFile(path.join(directory, `${source.component.name}.ts`), generated);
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
  return { page, errors };
}
