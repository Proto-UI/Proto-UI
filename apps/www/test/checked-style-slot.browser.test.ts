// @vitest-environment node
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { expect, it } from 'vitest';
import type {
  Behavior,
  ComponentIR,
  CapabilityUse,
  Expr,
  LiteralValue,
} from '@proto.ui/compiler/ir';
import { emitWebComponents } from '@proto.ui/compiler/targets/web-components';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { localCounter } from '../../../packages/compiler/test/fixtures/backend-programs';
import {
  createCheckedStyleSlotPreview,
  prepareCheckedStyleSlot,
} from '../src/components/PrototypePreviewer/checked-style-slot';
import { chromeExecutable } from './helpers/browser-harness';

type Counter = HTMLElement & {
  puiCheckedStyleToken: string;
  override: boolean;
  readonly count: number;
};
declare global {
  interface Window {
    checkedStyleSlotProof: {
      Slot: new () => Counter;
      Sans: new () => Counter;
      Mono: new () => Counter;
      createCheckedStyleSlotPreview: typeof createCheckedStyleSlotPreview;
    };
  }
}

const lit = (value: LiteralValue): Expr => ({ kind: 'lit', value });
const tokens = (...values: string[]) => lit({ kind: 'tokens', values });
const bool = (value: boolean) => lit({ kind: 'bool', value });

function fixture() {
  const counter = localCounter();
  const { source } = counter;
  const rule = (id: string, when: Expr, style: Expr, dependencies: string[] = []) => {
    const cap: CapabilityUse<'style-rule'> = {
      kind: 'style-rule',
      source,
      inputs: [
        { name: 'when', fn: id + 'When', source },
        { name: 'style', fn: id + 'Style', source },
      ],
    };
    const behaviors: Behavior[] = [
      {
        binding: { id: id + 'When', name: id + 'When', type: 'bool', source },
        phase: 'pure',
        params: [],
        dependencies,
        body: [{ kind: 'return', value: when, source }],
      },
      {
        binding: { id: id + 'Style', name: id + 'Style', type: 'tokens', source },
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [{ kind: 'return', value: style, source }],
      },
    ];
    return { cap, behaviors };
  };
  const font = rule('font', bool(true), tokens('font-sans', 'text-sm'));
  const override = rule(
    'override',
    { kind: 'prop', id: 'override' },
    tokens('font-serif', 'text-lg'),
    ['override']
  );
  const component: ComponentIR = {
    ...counter,
    props: [
      ...counter.props,
      {
        id: 'override',
        name: 'override',
        type: 'bool',
        source,
        default: { kind: 'bool', value: false },
      },
    ],
    capabilities: [font.cap, override.cap],
    behaviors: [...counter.behaviors, ...font.behaviors, ...override.behaviors],
    view: { kind: 'element', tag: 'button', activate: 'increment', children: [], source },
  };
  const field = {
    componentId: component.id,
    behaviorId: 'fontStyle',
    original: 'font-sans',
    choices: ['font-sans', 'font-mono'],
  };
  return { component, field, font, override };
}

it('admits one root style slot and publishes only current checked compiler receipts as data', async () => {
  const { component, field, font, override } = fixture();
  const batch = [{ component, declarations: new Map() }];
  validateComponent(component);
  const slot = prepareCheckedStyleSlot(batch, field)[0]!.component;
  validateComponent(slot);
  expect(slot.capabilities).toEqual(component.capabilities);
  expect(slot.view).toEqual(component.view);
  expect(slot.behaviors.filter((fn) => fn.binding.id !== field.behaviorId)).toEqual(
    component.behaviors.filter((fn) => fn.binding.id !== field.behaviorId)
  );
  expect(component.props.some((prop) => prop.name === 'puiCheckedStyleToken')).toBe(false);
  const bad: ComponentIR[] = [
    { ...component, view: { kind: 'slot', source: component.source } },
    {
      ...component,
      capabilities: [{ ...font.cap, meta: { target: 'decoration' } }, override.cap],
    },
    {
      ...component,
      projections: [...component.projections, { name: 'styleToo', fn: field.behaviorId }],
    },
    {
      ...component,
      props: [
        ...component.props,
        {
          id: 'prop:puiCheckedStyleToken',
          name: 'puiCheckedStyleToken',
          type: 'text',
          source: component.source,
        },
      ],
    },
  ];
  for (const modified of bad)
    expect(() => prepareCheckedStyleSlot([{ component: modified }], field)).toThrow(
      /rooted style rule|shared behavior|conflicts with/
    );
  expect(() => prepareCheckedStyleSlot(batch, { ...field, choices: ['font-sans'] })).toThrow(
    'two or more choices'
  );

  // Only fixed, audited fixture modules are built as executable test references.
  // The in-browser compiler's subsequent outputs are never executed.
  const staticReference = (choice: string): ComponentIR => ({
    ...component,
    behaviors: component.behaviors.map((fn) =>
      fn.binding.id === field.behaviorId
        ? {
            ...fn,
            body: [{ kind: 'return', source: component.source, value: tokens(choice, 'text-sm') }],
          }
        : fn
    ),
  });
  const code = new Map([
    ['Slot', emitWebComponents(slot, { componentName: 'Slot' })],
    ['Sans', emitWebComponents(staticReference('font-sans'), { componentName: 'Sans' })],
    ['Mono', emitWebComponents(staticReference('font-mono'), { componentName: 'Mono' })],
  ]);
  const pathForCompiler = () => path.resolve('packages/compiler');
  const bundle = await build({
    stdin: {
      contents: `export { Slot } from 'generated:Slot';
        export { Sans } from 'generated:Sans';
        export { Mono } from 'generated:Mono';
        export { createCheckedStyleSlotPreview } from './apps/www/src/components/PrototypePreviewer/checked-style-slot';`,
      loader: 'ts',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'checkedStyleSlotProof',
    platform: 'browser',
    tsconfig: path.resolve('tsconfig.json'),
    plugins: [
      {
        name: 'checked-style-slot-fixed-test-hosts',
        setup(builder) {
          builder.onResolve({ filter: /^generated:/ }, ({ path }) => ({
            path: path.slice('generated:'.length),
            namespace: 'checked-style-slot-test',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'checked-style-slot-test' }, ({ path }) => ({
            contents: code.get(path)!,
            loader: 'ts',
            resolveDir: pathForCompiler(),
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({
    executablePath: await chromeExecutable(),
    chromiumSandbox: true,
    headless: true,
  });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    const external: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(/^https?:/, (route) => {
      external.push(route.request().url());
      return route.abort();
    });
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    const result = await page.evaluate(
      async ({ component, field }) => {
        const { Slot, Sans, Mono, createCheckedStyleSlotPreview } = window.checkedStyleSlotProof;
        for (const [name, Constructor] of Object.entries({ Slot, Sans, Mono }))
          customElements.define('proof-' + name.toLowerCase(), Constructor);
        const [slot, sans, mono] = [new Slot(), new Sans(), new Mono()];
        document.body.append(slot, sans, mono);
        const settle = () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          );
        await settle();
        const button = (host: Counter) => host.querySelector('button')!;
        const style = (host: Counter) => button(host).className;
        const equal = (actual: unknown, expected: unknown) => {
          if (actual !== expected) throw new Error(JSON.stringify({ actual, expected }));
        };
        const node = button(slot);
        node.focus();
        node.click();
        const original = style(slot);
        equal(original, style(sans));
        const writes: string[] = [];
        const inputs = [{ component, declarations: new Map() }];
        const editor = createCheckedStyleSlotPreview(inputs, field, (props) => {
          writes.push(props.puiCheckedStyleToken);
          slot.puiCheckedStyleToken = props.puiCheckedStyleToken;
        });
        const foreign = createCheckedStyleSlotPreview(inputs, field, () => {
          throw new Error('A foreign editor cannot publish.');
        });
        const first = await editor.reset();
        if (first.kind !== 'ready') throw new Error('The original checked batch failed.');
        const firstLease = editor.preparePreview(first.publication)!;
        equal(editor.publish(firstLease), true);
        await settle();
        equal(style(slot), original);

        const changed = await editor.apply('font-mono');
        if (changed.kind !== 'ready') throw new Error('The edited checked batch failed.');
        const generatedChanged =
          changed.publication.output.parts[0]!.code.includes('font-mono') &&
          !changed.publication.output.parts[0]!.code.includes('font-sans');
        const lease = editor.preparePreview(changed.publication)!;
        equal(editor.publish(firstLease), false);
        equal(editor.publish({ ...lease }), false);
        equal(foreign.publish(lease), false);
        equal(editor.publish(lease), true);
        await settle();
        const edited = style(slot);
        equal(edited, style(mono));
        const sameNode = button(slot) === node;
        const focused = document.activeElement === node;
        slot.override = true;
        mono.override = true;
        await settle();
        const conflict = style(slot);
        equal(conflict, style(mono));

        slot.override = false;
        await settle();
        equal((await editor.apply('unlisted-token')).kind, 'rejected');
        equal(editor.publish(lease), false);
        equal(editor.preparePreview(changed.publication), undefined);
        equal(editor.lastGood(), changed.publication);
        equal(style(slot), edited);

        const earlier = editor.apply('font-mono');
        const latest = editor.reset();
        equal((await earlier).kind, 'superseded');
        const reset = await latest;
        if (reset.kind !== 'ready') throw new Error('The reset checked batch failed.');
        const resetLease = editor.preparePreview(reset.publication)!;
        equal(editor.publish(resetLease), true);
        await settle();
        const final = style(slot);
        editor.dispose();
        equal(editor.publish(resetLease), false);
        foreign.dispose();
        return {
          original,
          edited,
          conflict,
          final,
          generatedChanged,
          sameNode,
          focused,
          finalNode: button(slot) === node,
          finalFocus: document.activeElement === node,
          count: slot.count,
          writes,
        };
      },
      { component, field }
    );
    expect(result).toEqual({
      original: 'font-sans text-sm',
      edited: 'font-mono text-sm',
      conflict: 'font-mono text-lg font-serif',
      final: 'font-sans text-sm',
      generatedChanged: true,
      sameNode: true,
      focused: true,
      finalNode: true,
      finalFocus: true,
      count: 1,
      writes: ['font-sans', 'font-mono', 'font-sans'],
    });
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  } finally {
    await browser.close();
  }
}, 60_000);
