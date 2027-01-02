// @vitest-environment node
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { expect, it } from 'vitest';
import type { Behavior, ComponentIR, CapabilityUse } from '@proto.ui/compiler/ir';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { localCounter } from '../../../packages/compiler/test/fixtures/backend-programs';
import { createWebsiteCheckedStylePlanner } from '../scripts/checked-style-slot-manifest.mjs';
import { admitCheckedStyleManifest } from '../src/components/PrototypePreviewer/checked-style-manifest';
import { mountCheckedStyleSlotControls } from '../src/components/PrototypePreviewer/checked-style-controls';
import { chromeExecutable } from './helpers/browser-harness';

const root = path.resolve('.');
const prototypeId = 'checked-counter';
const counter = localCounter();
const source = { ...counter.source, file: path.resolve(counter.source.file) };
const rule: CapabilityUse<'style-rule'> = {
  kind: 'style-rule',
  source,
  inputs: [
    { name: 'when', fn: 'fontWhen', source },
    { name: 'style', fn: 'fontStyle', source },
  ],
};
const behaviors: Behavior[] = [
  {
    binding: { id: 'label', name: 'label', type: 'text', source },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'return',
        value: { kind: 'lit', value: { kind: 'text', value: 'Increment' } },
        source,
      },
    ],
  },
  {
    binding: { id: 'fontWhen', name: 'fontWhen', type: 'bool', source },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      { kind: 'return', value: { kind: 'lit', value: { kind: 'bool', value: true } }, source },
    ],
  },
  {
    binding: { id: 'fontStyle', name: 'fontStyle', type: 'tokens', source },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [
      {
        kind: 'return',
        value: { kind: 'lit', value: { kind: 'tokens', values: ['font-sans', 'text-sm'] } },
        source,
      },
    ],
  },
];
const component: ComponentIR = {
  ...counter,
  capabilities: [rule],
  behaviors: [...counter.behaviors, ...behaviors],
  view: {
    kind: 'element',
    tag: 'button',
    children: [{ kind: 'text', value: 'label', source }],
    activate: 'increment',
    source,
  },
};
const field = {
  componentId: component.id,
  behaviorId: 'fontStyle',
  original: 'font-sans',
  choices: ['font-sans', 'font-mono'],
};
const entries = [{ id: prototypeId }];
const config = { prototypeId, parts: [prototypeId], field };
const produce = () => ({ component, declarations: new Map() });

it('plans one registered checked source batch without changing unrelated generation', async () => {
  let produced = 0;
  const empty = createWebsiteCheckedStylePlanner(
    [],
    entries,
    () => {
      ++produced;
      return produce();
    },
    root
  );
  expect(empty.get(prototypeId)).toBeUndefined();
  expect(produced).toBe(0);
  const planner = createWebsiteCheckedStylePlanner(
    [config],
    entries,
    () => {
      ++produced;
      return produce();
    },
    root
  );
  expect(planner.get('unconfigured')).toBeUndefined();
  const prepared = planner.get(prototypeId)!;
  expect(planner.get(prototypeId)).toBe(prepared);
  expect(produced).toBe(1);
  expect(prepared.component.props.map((p: { name: string }) => p.name)).toEqual([
    'initial',
    'puiCheckedStyleToken',
  ]);
  expect(prepared.output).not.toContain(root);
  const registration = {
    digest: prepared.manifest.digest,
    original: field.original,
    choices: field.choices,
    load: async () => prepared.manifest,
  };
  const admitted = await admitCheckedStyleManifest(prototypeId, registration, prepared.manifest);
  expect(admitted.field).toEqual(field);
  expect(admitted.inputs[0]?.component.props).toEqual(component.props);
  expect(admitted.inputs[0]?.component.capabilities[0]?.source.file).toBe(counter.source.file);
  await expect(
    admitCheckedStyleManifest('different', registration, prepared.manifest)
  ).rejects.toThrow('mounted host');
  const altered = {
    ...prepared.manifest,
    payload: {
      ...prepared.manifest.payload,
      inputs: prepared.manifest.payload.inputs.map((part) => ({
        ...part,
        component: { ...part.component, name: 'Unregistered' },
      })),
    },
  };
  await expect(admitCheckedStyleManifest(prototypeId, registration, altered)).rejects.toThrow(
    'source batch'
  );
  expect(() =>
    createWebsiteCheckedStylePlanner(
      [{ ...config, parts: [prototypeId, prototypeId] }],
      entries,
      produce,
      root
    )
  ).toThrow('unique registered');
  const outside = createWebsiteCheckedStylePlanner(
    [config],
    entries,
    () => ({
      ...produce(),
      component: {
        ...component,
        source: { ...source, file: path.resolve(root, '../foreign.proto.ts') },
      },
    }),
    root
  );
  expect(() => outside.get(prototypeId)).toThrow('belong to the repository');
});

it('imports controls in an SSR process without pulling compiled WC hosts into any browser chunk', async () => {
  // The import above runs in this node environment without an HTMLElement
  // global. Test the actual data-only helper, rather than a mock entry point.
  expect(typeof mountCheckedStyleSlotControls).toBe('function');
  const isolated = await build({
    entryPoints: ['apps/www/src/components/PrototypePreviewer/checked-style-controls.ts'],
    bundle: true,
    write: false,
    splitting: true,
    metafile: true,
    outdir: 'checked-style-isolation-test',
    format: 'esm',
    platform: 'browser',
    tsconfig: path.resolve('tsconfig.json'),
  });
  const inputs = Object.keys(isolated.metafile!.inputs);
  expect(inputs.some((file) => /(?:wc-registry\.ts|generated\/compiled\/wc\/)/.test(file))).toBe(
    false
  );
  const entries = Object.entries(isolated.metafile!.outputs);
  const entry = entries.find(([, info]) => info.entryPoint?.endsWith('checked-style-controls.ts'));
  expect(entry).toBeDefined();
  expect(entry![1].imports.some((item) => item.kind === 'dynamic-import')).toBe(true);
  expect(
    Object.keys(entry![1].inputs).some((file) => file.includes('packages/compiler/src/'))
  ).toBe(false);
}, 60_000);

it('mounts checked controls through the genuine WC renderer and owns its async data publication', async () => {
  const prepared = createWebsiteCheckedStylePlanner([config], entries, produce, root).get(
    prototypeId
  )!;
  const emitter = emitWebComponents(prepared.component, {
    componentName: 'Slot',
    styleTokens: 'attribute',
  });
  // Only this reviewed fixture is executable. Other site registrations are
  // unused; electing an Adapter or material path is an immediate test error.
  const site = './apps/www/src/components/PrototypePreviewer';
  const bundle = await build({
    stdin: {
      contents: `
        import { renderDemoWc } from '${site}/renderers/wc';
        import { claimHostMount } from '${site}/runtimes/host-mount';
        import { mountCheckedStyleSlotControls } from '${site}/checked-style-controls';
        import { getCompiledPreviewWcStyleSlot } from '${site}/checked-style-manifest';
        import { applyCompiledPreviewWcProps } from '${site}/wc-registry';
        export const ownsSlot = (element, id='checked-counter') => !!getCompiledPreviewWcStyleSlot(id,element);
        export function plainHostCannotEdit() {
          const host=document.createElement('section');
          const root=document.createElement('button');
          const controls=document.createElement('div');
          host.append(root,controls);
          document.body.append(host);
          try{
            const api={getPublicInstance:()=>({getExposes:()=>({})}),setProps:()=>{throw Error('non-WC write')},call:()=>{},getExposes:()=>({})};
            return !mountCheckedStyleSlotControls({host,refs:{root,controls},api},{prototypeId:'checked-counter',rootRef:'root',controlsRef:'controls'})&&!controls.childNodes.length;
          }finally{host.remove()}
        }
        export function wrongHostCannotEdit(element) {
          applyCompiledPreviewWcProps(element,'unregistered-checked-counter',{},{});
          return !ownsSlot(element);
        }
        export async function mount(editable = true) {
          const host = document.querySelector('main');
          return renderDemoWc({host, runtime:'wc', engine:'compiler', demo:{
            type:'demo',
            root:{kind:'box',children:[
              {kind:'proto',prototypeId:'checked-counter',ref:'counter',props:{initial:5}},
              {kind:'box',ref:'style-controls'}
            ]},
            setup(ctx){
              window.publicInstance = ctx.api.getPublicInstance('counter');
              window.counter = ctx.refs.counter;
              window.setupContext = ctx;
              return editable ? mountCheckedStyleSlotControls(ctx,{
                prototypeId:'checked-counter',rootRef:'counter',controlsRef:'style-controls'
              }) : undefined;
            }
          }}, claimHostMount(host));
        }`,
      loader: 'ts',
      resolveDir: root,
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'checkedControls',
    platform: 'browser',
    tsconfig: path.resolve('tsconfig.json'),
    plugins: [
      {
        name: 'fixed-checked-control-product',
        setup(builder) {
          builder.onResolve({ filter: /previewer-registry\.generated$/ }, () => ({
            namespace: 'checked-registry',
            path: 'registry',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'checked-registry' }, () => ({
            contents: `
            import {Slot} from 'checked:host';
            export const compiledPreviewWc = {'base-surface-root':{propKeys:[]}};
            const registration = ${prepared.registration.replace(`./${prepared.file.slice(0, -3)}`, 'checked:manifest')};
            const load = registration.load;
            registration.load = () => {
              window.manifestLoads = (window.manifestLoads || 0) + 1;
              if (window.waitManifest) return new Promise(resolve => {window.finishManifest=()=>load().then(resolve)});
              return load();
            };
            export const deferredPreviewWc = {'checked-counter':{
              load:async()=>Slot, propKeys:['initial','puiCheckedStyleToken'],
              exposeReadKeys:['count'],exposeMethods:['increment'],checkedStyleSlot:registration,
            }};`,
            loader: 'ts',
            resolveDir: root,
          }));
          builder.onResolve({ filter: /^checked:/ }, ({ path }) => ({
            namespace: 'checked-module',
            path,
          }));
          builder.onLoad({ filter: /.*/, namespace: 'checked-module' }, ({ path: module }) => ({
            contents: module === 'checked:host' ? emitter : prepared.output,
            loader: 'ts',
            resolveDir: path.resolve('packages/compiler'),
          }));
          builder.onResolve(
            { filter: /^(?:virtual:proto-ui\/wc\/|\.\.\/\.\.\/generated\/compiled\/wc\/)/ },
            ({ path }) => ({
              namespace: 'unrelated-registry',
              path,
            })
          );
          builder.onLoad({ filter: /.*/, namespace: 'unrelated-registry' }, ({ path: module }) => {
            const name = module
              .split('/')
              .at(-1)!
              .split('-')
              .map((v) => v[0]!.toUpperCase() + v.slice(1))
              .join('');
            return { contents: `export class ${name} extends HTMLElement {}`, loader: 'ts' };
          });
          builder.onResolve(
            { filter: /^\.\.\/(?:wc-adapter|preview-material-sink)$/ },
            ({ path }) => ({
              namespace: 'unexpected-engine',
              path,
            })
          );
          builder.onLoad({ filter: /.*/, namespace: 'unexpected-engine' }, () => ({
            contents: 'throw new Error("An unrelated Previewer engine was loaded");',
            loader: 'js',
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({
    executablePath: await chromeExecutable(),
    chromiumSandbox: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors: string[] = [];
    const network: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await context.route('**/*', async (route) => {
      if (route.request().url() === 'https://preview.test/')
        await route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><html lang="en"><style>main {max-width: 42rem; margin: 2rem auto; font-family: system-ui;} [data-pui-style~="font-sans"] {font-family: sans-serif;} [data-pui-style~="font-mono"] {font-family: monospace;} button {padding: .5rem 1rem;} fieldset {margin-top: 1rem;}</style><main></main></html>',
        });
      else {
        network.push(route.request().url());
        await route.abort();
      }
    });
    await page.goto('https://preview.test/');
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    await page.evaluate(async () => {
      const w = window as any;
      w.rendered = await w.checkedControls.mount();
      w.originalCounter = w.counter;
      w.originalInstance = w.publicInstance;
    });
    const button = page.locator('wc-checked-counter button');
    const select = page.getByRole('combobox');
    const apply = page.getByRole('button', { name: 'Compile & apply' });
    const reset = page.getByRole('button', { name: 'Reset', exact: true });
    const status = page.getByRole('status');
    const count = () =>
      page.evaluate(() => (window as any).publicInstance.getExposes().count.get());
    const snapshot = () =>
      page.evaluate(() => {
        const w = window as any;
        return {
          sameNode: w.counter === w.originalCounter,
          sameHandle: w.setupContext.api.getPublicInstance('counter') === w.originalInstance,
          initial: w.counter.initial,
          token: w.counter.querySelector('button')?.getAttribute('data-pui-style'),
          choice: w.counter.puiCheckedStyleToken,
          count: w.publicInstance.getExposes().count.get(),
        };
      });
    expect(
      await page.evaluate(() => {
        const w = window as any;
        return (
          w.checkedControls.plainHostCannotEdit() &&
          w.checkedControls.ownsSlot(w.counter) &&
          !w.checkedControls.ownsSlot(w.counter, 'different') &&
          w.checkedControls.wrongHostCannotEdit(document.createElement('div'))
        );
      })
    ).toBe(true);
    expect(await page.evaluate(() => (window as any).manifestLoads ?? 0)).toBe(0);
    await button.click();
    expect(await count()).toBe(6);
    expect((await snapshot()).token).toContain('font-sans');
    expect(await button.evaluate((el) => getComputedStyle(el).fontFamily)).toBe('sans-serif');
    await select.selectOption('font-mono');
    // Keep a real component focused across programmatic controls activation.
    await button.focus();
    await apply.evaluate((el: HTMLButtonElement) => el.click());
    await status.filter({ hasText: 'Compiled & applied: font-mono' }).waitFor();
    expect(await snapshot()).toMatchObject({
      sameNode: true,
      sameHandle: true,
      initial: 5,
      choice: 'font-mono',
      count: 6,
    });
    expect((await snapshot()).token).toContain('font-mono');
    expect(
      await page.evaluate(
        () => document.activeElement === (window as any).counter.querySelector('button')
      )
    ).toBe(true);
    expect(await button.evaluate((el) => getComputedStyle(el).fontFamily)).toBe('monospace');
    if (process.env.PUI_CHECKED_STYLE_CONTROLS_EVIDENCE)
      await page.screenshot({
        path: process.env.PUI_CHECKED_STYLE_CONTROLS_EVIDENCE,
        animations: 'disabled',
      });
    const goodCode = await page.locator('details pre').first().textContent();
    expect(goodCode?.length).toBeGreaterThan(100);
    await select.evaluate((el: HTMLSelectElement) => {
      const option = new Option('invalid', 'invalid');
      el.add(option);
      el.value = 'invalid';
    });
    await apply.evaluate((el: HTMLButtonElement) => el.click());
    await status.filter({ hasText: 'Not applied:' }).waitFor();
    expect((await snapshot()).choice).toBe('font-mono');
    expect(await page.locator('details pre').first().textContent()).toBe(goodCode);
    await reset.evaluate((el: HTMLButtonElement) => el.click());
    await status.filter({ hasText: 'Compiled & applied: font-sans' }).waitFor();
    expect(await snapshot()).toMatchObject({
      sameNode: true,
      sameHandle: true,
      initial: 5,
      choice: 'font-sans',
      count: 6,
    });
    expect(await page.evaluate(() => (window as any).manifestLoads)).toBe(1);
    await select.selectOption('font-mono');
    await button.focus();
    await apply.evaluate((el: HTMLButtonElement) => el.click());
    await status.filter({ hasText: 'Compiled & applied: font-mono' }).waitFor();
    await reset.evaluate((el: HTMLButtonElement) => el.click());
    await status.filter({ hasText: 'Reused checked result & applied: font-sans' }).waitFor();
    expect(await button.evaluate((el) => getComputedStyle(el).fontFamily)).toBe('sans-serif');
    await select.selectOption('font-mono');
    await button.focus();
    await apply.evaluate((el: HTMLButtonElement) => el.click());
    await status.filter({ hasText: 'Reused checked result & applied: font-mono' }).waitFor();
    expect(await snapshot()).toMatchObject({
      sameNode: true,
      sameHandle: true,
      initial: 5,
      choice: 'font-mono',
      count: 6,
    });
    expect(await button.evaluate((el) => getComputedStyle(el).fontFamily)).toBe('monospace');
    expect(await button.evaluate((el) => document.activeElement === el)).toBe(true);
    expect(await page.locator('details pre').first().textContent()).toBe(goodCode);
    if (process.env.PUI_CHECKED_STYLE_CONTROLS_REUSE_EVIDENCE)
      await page.screenshot({
        path: process.env.PUI_CHECKED_STYLE_CONTROLS_REUSE_EVIDENCE,
        animations: 'disabled',
      });
    await button.click();
    expect(await count()).toBe(7);
    // A delayed lazy manifest from a retired host must never publish to a replacement.
    await page.evaluate(async () => {
      const w = window as any;
      w.waitManifest = true;
      const retired = w.counter;
      await w.rendered.destroy();
      if (w.checkedControls.ownsSlot(retired)) throw Error('retired slot remained registered');
      w.rendered = await w.checkedControls.mount();
      w.counter.puiCheckedStyleToken = 'font-sans';
    });
    await select.selectOption('font-mono');
    await apply.click();
    await page.waitForFunction(() => Boolean((window as any).finishManifest));
    await page.evaluate(async () => {
      const w = window as any;
      const retired = w.counter;
      await w.rendered.destroy();
      if (w.checkedControls.ownsSlot(retired)) throw Error('retired lazy slot remained registered');
      w.rendered = await w.checkedControls.mount(false);
      await w.finishManifest();
      await new Promise(requestAnimationFrame);
    });
    await page.waitForFunction(() => document.querySelector('[data-demo-ref=counter]') !== null);
    expect(await page.locator('[data-checked-style-slot]').count()).toBe(0);
    expect((await snapshot()).choice).toBeUndefined();
    expect((await snapshot()).token).toContain('font-sans');
    expect(await count()).toBe(5);
    expect(
      await page.evaluate(() => {
        const w = window as any;
        return (
          w.checkedControls.ownsSlot(w.counter) &&
          w.checkedControls.wrongHostCannotEdit(w.counter) &&
          !w.checkedControls.ownsSlot(w.counter)
        );
      })
    ).toBe(true);
    await page.evaluate(async () => {
      await (window as any).rendered.destroy();
    });
    expect(await page.locator('main').locator('*').count()).toBe(0);
    expect(errors).toEqual([]);
    expect(network).toEqual([]);
    await context.close();
  } finally {
    await browser.close();
  }
}, 60_000);
