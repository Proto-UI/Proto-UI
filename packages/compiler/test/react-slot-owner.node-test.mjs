import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));

async function authored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-slot-owner-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = path.join(directory, 'entry.ts');
  await writeFile(fileName, contents);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: directory,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

async function openReactCode(t, generated, name, clientSource) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-slot-host-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const link = async (module, target) => {
    const destination = path.join(directory, 'node_modules', module);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(target, destination, 'dir');
  };
  await link('@proto.ui/compiler', compiler);
  for (const module of ['react', 'react-dom', '@types/react', '@types/react-dom'])
    await link(module, path.dirname(require.resolve(`${module}/package.json`)));
  await writeFile(path.join(directory, `${name}.tsx`), generated);
  const app = path.join(directory, 'client.tsx');
  await writeFile(app, clientSource);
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
  return { page, errors };
}

const slotOwnerSource = `
  import { createContextKey, definePrototype } from '@proto.ui/core/authoring';

  export const COUNT = createContextKey<number>('count');

  function increment(value: number): number { return value + 1; }

  export default definePrototype({ name: 'slot-owner', setup(def) {
    const count = def.state.define<number>('count', { initialize: () => 0 });
    const bump = def.action('bump', run => { run.set(count, increment(run.get(count))); });
    def.context.provide(COUNT, read => read.get(count));
    def.expose.state("count", count);
    const closed = def.expose.event<number>("closed");
    def.lifecycle.onUnmounted(def.action("retire", run => run.emit(closed, run.get(count))));
    def.expose.action('bump', bump);
    return view => view.slot();
  } });
`;

const clientSource = `
  import { createElement, useEffect } from 'react';
  import { flushSync } from 'react-dom';
  import { createRoot } from 'react-dom/client';
  import { useContextSnapshot, useRequiredContext } from '@proto.ui/compiler/support/react';
  import { COUNT, SlotOwner, type SlotOwnerHandle } from './SlotOwner';

  interface SlotTrace {
    mount(key: string): void;
    bump(): void;
    mounts(): number;
    unmounts(): number;
    dispose(): number[];
  }
  declare global {
    interface Window { slotTrace?: SlotTrace; }
  }

  let handle: SlotOwnerHandle | null = null;
  const retired: number[] = [];
  let mounts = 0;
  let unmounts = 0;

  function Read() {
    const source = useRequiredContext(COUNT, 'Read.count');
    const value = useContextSnapshot(source);
    useEffect(() => {
      mounts += 1;
      return () => { unmounts += 1; };
    }, []);
    return createElement('output', null, String(value));
  }

  const root = createRoot(document.getElementById('app')!);
  window.slotTrace = {
    mount(key: string) {
      flushSync(() => {
        root.render(createElement(SlotOwner, {
          onClosed: (count: number) => retired.push(count),
          ref: (value: SlotOwnerHandle | null) => { handle = value; },
        }, createElement(Read, { key })));
      });
    },
    bump() {
      flushSync(() => { handle?.bump(); });
    },
    dispose() { flushSync(() => root.unmount()); return retired; },
    mounts: () => mounts,
    unmounts: () => unmounts,
  };
`;

test('owned slot-root React modules retain the slot identity and owner lifetime', async (t) => {
  const component = await authored(t, slotOwnerSource, 'SlotOwner');
  const generated = emitReact(component);
  assert.match(generated, /useRetainedHandle/);
  assert.match(generated, /props\.children/);
  assert.match(generated, /createElement\(Fragment, null,[\s\S]*createElement\(COUNT\.Provider/);
  assert.doesNotMatch(generated, /FieldStore/);

  const { page, errors } = await openReactCode(t, generated, 'SlotOwner', clientSource);
  await page.waitForFunction(() => window.slotTrace !== undefined);
  await page.evaluate(() => window.slotTrace.mount('stable'));
  await page.waitForFunction(() => window.slotTrace.mounts() === 1);
  assert.equal(await page.locator('#app > output').innerText(), '0');

  await page.evaluate(() => window.slotTrace.bump());
  await page.waitForFunction(() => document.querySelector('output')?.textContent === '1');
  assert.equal(await page.evaluate(() => window.slotTrace.mounts()), 1);

  await page.evaluate(() => window.slotTrace.mount('stable'));
  assert.equal(await page.evaluate(() => window.slotTrace.unmounts()), 0);
  await page.evaluate(() => window.slotTrace.mount('replacement'));
  await page.waitForFunction(() => window.slotTrace.mounts() === 2);
  assert.equal(await page.evaluate(() => window.slotTrace.unmounts()), 1);
  assert.deepEqual(await page.evaluate(() => window.slotTrace.dispose()), [1]);
  assert.deepEqual(errors, []);
});

test('逻辑根在 StrictMode 重放和同步重显时保留视图，持续隐藏时释放偏好订阅并结束视图', async (t) => {
  const source = slotOwnerSource.replace(
    'return view => view.slot();',
    `
    const contrast = def.meta.preference("preference.contrast");
    def.expose.state("contrast", contrast);
    return view => view.slot();`
  );
  const generated = emitReact(await authored(t, source, 'SlotOwner'));
  const { page, errors } = await openReactCode(
    t,
    generated,
    'SlotOwner',
    `
    import { Activity, StrictMode, createRef } from "react";
    import { flushSync } from "react-dom";
    import { createRoot } from "react-dom/client";
    import { SlotOwner, type SlotOwnerHandle } from "./SlotOwner";
    const root = createRoot(document.getElementById("app")!);
    const ref = createRef<SlotOwnerHandle>();
    const closed: number[] = [];
    const live = new Set<() => void>();
    const preferenceSource = {
      get: () => "unknown" as const,
      subscribe(_keys: readonly string[], notify: () => void) {
        live.add(notify);
        return () => { live.delete(notify); };
      },
    };
    const render = (mode: "hidden" | "visible") => flushSync(() => root.render(
      <StrictMode><Activity mode={mode}>
        <SlotOwner ref={ref} preferenceSource={preferenceSource} onClosed={n => closed.push(n)}>
          <span/><span/>
        </SlotOwner>
      </Activity></StrictMode>
    ));
    Object.assign(window, { trace: async () => {
      const snapshots: unknown[] = [];
      const sample = () => snapshots.push([live.size, [...closed]]);
      render("visible");
      flushSync(() => { ref.current!.bump(); });
      await Promise.resolve(); sample();
      render("hidden"); sample(); render("visible");
      await Promise.resolve(); sample();
      render("hidden"); await Promise.resolve(); sample();
      render("visible"); await Promise.resolve(); sample();
      flushSync(() => root.unmount()); sample();
      await Promise.resolve(); sample();
      return snapshots;
    }});
  `
  );
  assert.deepEqual(await page.evaluate(() => window.trace()), [
    [1, []],
    [0, []],
    [1, []],
    [0, [1]],
    [1, [1]],
    [0, [1, 1]],
    [0, [1, 1]],
  ]);
  assert.deepEqual(errors, []);
});
