import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import {
  authoredContextNoteSource,
  authoredContextRelaySource,
} from './fixtures/authoring-source.mjs';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));

async function openReact(t, source, name, client) {
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  return openReactCode(t, emitReact(source.component), name, client);
}

async function openReactCode(t, generated, name, client) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-context-host-react-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const link = async (module, target) => {
    const destination = path.join(directory, 'node_modules', module);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(target, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  await link(
    '@proto.ui/module-feedback',
    fileURLToPath(new URL('../../modules/feedback/', import.meta.url))
  );
  for (const module of ['react', 'react-dom', '@types/react', '@types/react-dom'])
    await link(module, path.dirname(require.resolve(`${module}/package.json`)));
  await writeFile(path.join(directory, `${name}.tsx`), generated);
  const app = path.join(directory, client.replace(/\.in$/, ''));
  await copyFile(new URL(`./consumers/react/${client}`, import.meta.url), app);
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
      getCurrentDirectory: () => directory,
      getNewLine: () => '\n',
    })
  );
  const bundle = await build({
    entryPoints: [app],
    bundle: true,
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return { page, errors, generated };
}

test('a derived observer follows the selected input and ignores changes to inactive branches', async (t) => {
  const entry = new URL('./fixtures/authoring-context/owner.proto.ts.txt', import.meta.url);
  const fileName = fileURLToPath(entry);
  const source = `
    import { createContextKey, definePrototype, type ReadContext, type ReadHandle } from '@proto.ui/core/authoring';
    export const LEVEL = createContextKey<string>('level');
    function label(read: ReadContext, h: ReadHandle<string>): string { return read.get(h); }
    export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } }, name: 'dependency-view', setup(def) {
      const props = def.props.define({ fallback: { type: 'string' }, extra: { type: 'string' } });
      const level = def.context.consume(LEVEL);
      const remote = def.state.define<boolean>('remote', { initialize: () => false });
      const active = def.derive('active', read => read.get(remote) ? label(read, level) : label(read, props.fallback));
      const display = def.derive('display', read => read.get(active) + '!');
      const seen = def.expose.event<string>('seen');
      def.observe(display, def.action('report', run => { run.emit(seen, run.get(display)); }));
      def.expose.action('choose', def.action('choose', (run, on: boolean) => { run.set(remote, on); }));
      return view => view.get(display);
    } });`;
  const program = createProtoProgram({
    rootNames: [fileName],
    project: fileURLToPath(new URL('tsconfig.json', entry)),
    sourceOverrides: { [fileName]: source },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'DependencyView' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  // Conservative input metadata cannot be relied on for transitive observer subscriptions.
  const component = {
    ...result.component,
    behaviors: result.component.behaviors.map((fn) => ({ ...fn, dependencies: [] })),
  };
  const { page, errors } = await openReact(
    t,
    { ...result, component },
    'DependencyView',
    'dependencies.tsx.in'
  );
  await page.waitForFunction(() => window.dependencyTrace !== undefined);
  assert.deepEqual(await page.evaluate(() => window.dependencyTrace), {
    rendered: ['local!', 'local!', 'next!', 'next!', 'one!', 'one!', 'two!', 'later!', 'later!'],
    seen: ['next!', 'one!', 'two!', 'later!'],
  });
  assert.equal(
    await page.locator('#app > [data-pui-root-layout="contents"]').innerText(),
    'later!'
  );
  assert.deepEqual(errors, []);
});

test('React host state hands a consumer what its provider published, before React renders', async (t) => {
  const source = authoredContextNoteSource();
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  const generated = emitReact(source.component);
  assert.doesNotMatch(generated, /FieldStore/);
  const provider =
    'useProvidedContext(SPAN, from + ".." + to, () => fromRef.current + ".." + toRef.current)';
  assert.equal(generated.split(provider).length, 2, 'expected exactly one native live provider');

  async function trace(code) {
    const { page, errors } = await openReactCode(t, code, 'NoteOwner', 'context-note.tsx.in');
    await page.waitForFunction(() => window.noteTrace !== undefined);
    const result = await page.evaluate(() => window.noteTrace);
    assert.deepEqual(errors, []);
    return result;
  }

  const expected = { initial: 'a..a', move: 'committed', rendered: 'a..a', noted: 'b..b' };
  assert.deepEqual(await trace(generated), expected);
  // Change only the getter. Capturing render-time values must leave the press one move behind.
  const stale = generated.replace(
    provider,
    'useProvidedContext(SPAN, from + ".." + to, () => from + ".." + to)'
  );
  assert.deepEqual(await trace(stale), { ...expected, noted: 'a..a' });
});

test('nested context relay lowers natively and keeps keyed descendants across owner updates', async (t) => {
  const source = authoredContextRelaySource();
  assert.equal(source.status, 'produced', JSON.stringify(source.diagnostics));
  const generated = emitReact(source.component);
  assert.doesNotMatch(generated, /FieldStore/);
  assert.match(
    generated,
    /const contextValue = useProvidedContext\(LEVEL, value, \(\) => valueRef\.current\);/
  );
  const { page, errors } = await openReactCode(t, generated, 'RelayOwner', 'context-relay.tsx.in');
  await page.waitForFunction(() => window.relayTrace !== undefined);
  assert.deepEqual(await page.evaluate(() => window.relayTrace), {
    initial: '[first]',
    status: 'committed',
    updated: '[second]',
    retainedSpan: true,
  });
  assert.deepEqual(errors, []);
});
