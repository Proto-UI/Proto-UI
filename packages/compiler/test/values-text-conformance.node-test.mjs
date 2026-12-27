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
import {
  HostValueError,
  readBool,
  readNumber,
  readText,
  readTextList,
  readTokens,
} from '@proto.ui/compiler/support/react';
import { emitReact } from '@proto.ui/compiler/targets/react';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const source = {
  file: 'packages/compiler/test/values-text-conformance.node-test.mjs',
  start: 0,
  end: 0,
};

const binding = (id, type) => ({ id, name: id, type, source });
const returns = (value) =>
  value === undefined ? { kind: 'return', source } : { kind: 'return', value, source };

function numericEqualityProbeIR() {
  const zero = { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } };
  const xState = { kind: 'state', id: 'x' };
  const nextLocal = { kind: 'ref', id: 'next' };

  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: 'numeric-equality-probe',
    name: 'NumericEqualityProbe',
    source,
    types: [],
    keys: [],
    externs: [],
    capabilities: [],
    components: [],
    props: [],
    consumes: [],
    provides: [],
    fields: [{ kind: 'state', binding: binding('x', 'number'), init: 'initX' }],
    signals: [],
    tasks: [],
    created: [],
    projections: [
      { name: 'value', fn: 'readX' },
      { name: 'equalsZero', fn: 'isZero' },
      { name: 'equalsSelf', fn: 'isSelf' },
    ],
    actions: [{ name: 'setValue', fn: 'setX' }],
    behaviors: [
      {
        binding: binding('initX', 'number'),
        phase: 'init',
        params: [],
        dependencies: [],
        body: [returns(zero)],
      },
      {
        binding: binding('readX', 'number'),
        phase: 'pure',
        params: [],
        dependencies: ['x'],
        body: [returns(xState)],
      },
      {
        binding: binding('isZero', 'bool'),
        phase: 'pure',
        params: [],
        dependencies: ['x'],
        body: [returns({ kind: 'bin', op: 'eq', left: xState, right: zero })],
      },
      {
        binding: binding('isSelf', 'bool'),
        phase: 'pure',
        params: [],
        dependencies: ['x'],
        body: [returns({ kind: 'bin', op: 'eq', left: xState, right: xState })],
      },
      {
        binding: binding('setX', 'unit'),
        phase: 'action',
        params: [binding('next', 'number')],
        dependencies: ['x'],
        body: [{ kind: 'set', target: 'x', value: nextLocal, source }, returns()],
      },
      {
        binding: binding('renderText', 'text'),
        phase: 'pure',
        params: [],
        dependencies: ['x'],
        body: [
          {
            kind: 'if',
            test: { kind: 'bin', op: 'eq', left: xState, right: xState },
            then: [returns({ kind: 'lit', value: { kind: 'text', value: 'number' } })],
            else: [returns({ kind: 'lit', value: { kind: 'text', value: 'nan' } })],
            source,
          },
        ],
      },
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'renderText', source }],
      source,
    },
  };
}

function textProbeIR() {
  const inputProp = { kind: 'prop', id: 'label' };
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: 'text-probe',
    name: 'TextProbe',
    source,
    types: [],
    keys: [],
    externs: [],
    capabilities: [],
    components: [],
    props: [binding('label', 'text')],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    tasks: [],
    created: [],
    projections: [{ name: 'label', fn: 'readLabel' }],
    actions: [],
    behaviors: [
      {
        binding: binding('readLabel', 'text'),
        phase: 'pure',
        params: [],
        dependencies: ['label'],
        body: [returns(inputProp)],
      },
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'readLabel', source }],
      source,
    },
  };
}

test('host value guards reject implicit coercions, unpaired surrogates, and preserve immutable token snapshots', () => {
  const sample = 'A\u{1F642}e\u0301';
  assert.equal(readText(sample, 'text.sample'), sample);
  assert.deepEqual([...sample], ['A', '\u{1F642}', 'e', '\u0301']);
  assert.notEqual(sample, sample.normalize('NFC'));

  for (const invalid of ['bad\uD800', 'bad\uDC00', '\uDC00\uD800', 42, true, null, undefined]) {
    assert.throws(
      () => readText(invalid, 'text.invalid'),
      (error) => error instanceof HostValueError && error.code === 'invalid-host-value'
    );
  }

  for (const invalid of [1, 0, 'true', '', null, undefined]) {
    assert.throws(
      () => readBool(invalid, 'bool.invalid'),
      (error) => error instanceof HostValueError && error.code === 'invalid-host-value'
    );
  }

  for (const invalid of ['1', true, null, undefined, {}]) {
    assert.throws(
      () => readNumber(invalid, 'number.invalid'),
      (error) => error instanceof HostValueError && error.code === 'invalid-host-value'
    );
  }

  assert.equal(Object.is(readNumber(-0, 'number.negZero'), -0), true);
  assert.equal(Number.isNaN(readNumber(Number.NaN, 'number.nan')), true);

  const mutable = ['alpha', 'beta'];
  const snapshot = readTokens(mutable, 'tokens.valid');
  mutable.push('mutated');
  assert.deepEqual(snapshot, ['alpha', 'beta']);
  assert.equal(Object.isFrozen(snapshot), true);

  for (const invalid of [[''], ['a b'], ['bad\uD800'], 'not-an-array']) {
    assert.throws(
      () => readTokens(invalid, 'tokens.invalid'),
      (error) => error instanceof HostValueError && error.code === 'invalid-host-value'
    );
  }
});

test('host lists read each original own element once and reject inherited or disappearing entries', () => {
  for (const read of [readTextList, readTokens]) {
    const inherited = Object.setPrototypeOf(new Array(1), ['inherited']);
    assert.throws(() => read(inherited, 'list'), { code: 'invalid-host-value', origin: 'list[0]' });
    const shrinking = ['first', 'last'];
    Object.defineProperty(shrinking, 0, {
      get() {
        shrinking.length = 1;
        return 'first';
      },
    });
    assert.throws(() => read(shrinking, 'list'), { code: 'invalid-host-value', origin: 'list[1]' });
    const growing = ['first'];
    let reads = 0;
    Object.defineProperty(growing, 0, {
      get() {
        reads++;
        growing.push('new');
        return 'e\u0301';
      },
    });
    const snapshot = read(growing, 'list');
    assert.deepEqual(snapshot, ['e\u0301']);
    assert.ok(Object.isFrozen(snapshot));
    assert.equal(reads, 1);
  }
});

test('generated React component preserves language numeric equality, Object.is reactive sameness (-0/+0/NaN), and unnormalized Unicode scalars', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-values-text-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const modules = path.join(directory, 'node_modules');
  await mkdir(path.join(modules, '@proto.ui'), { recursive: true });
  await mkdir(path.join(modules, '@types'), { recursive: true });
  await symlink(compiler, path.join(modules, '@proto.ui/compiler'), 'dir');
  for (const name of ['react', 'react-dom', '@types/react', '@types/react-dom']) {
    await symlink(
      path.dirname(require.resolve(`${name}/package.json`)),
      path.join(modules, name),
      'dir'
    );
  }

  await writeFile(
    path.join(directory, 'NumericEqualityProbe.tsx'),
    emitReact(numericEqualityProbeIR())
  );
  await writeFile(path.join(directory, 'TextProbe.tsx'), emitReact(textProbeIR()));

  const app = path.join(directory, 'client.tsx');
  await writeFile(
    app,
    `import { createRef, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { NumericEqualityProbe, type NumericEqualityProbeHandle } from './NumericEqualityProbe';
import { TextProbe, type TextProbeHandle } from './TextProbe';

const host = document.getElementById('app')!;
const root = createRoot(host);
const numRef = createRef<NumericEqualityProbeHandle>();
const textRef = createRef<TextProbeHandle>();

function mount(label: string) {
  flushSync(() =>
    root.render(
      <div>
        <NumericEqualityProbe
          ref={numRef}
          styleProjection={(obs) => ({ '--reciprocal': String(1 / obs.value) }) as CSSProperties}
        />
        <TextProbe ref={textRef} label={label} />
      </div>
    )
  );
}

declare global {
  interface Window {
    probe: {
      mount(label: string): void;
      setValue(kind: 'pos-zero' | 'neg-zero' | 'nan' | 'one'): string;
      numeric(): {
        isPosZero: boolean;
        isNegZero: boolean;
        isNaN: boolean;
        reciprocalIsNegInf: boolean;
        reciprocal: string;
        dom: string;
        equalsZero: boolean;
        equalsSelf: boolean;
      };
      text(): {
        projection: string;
        dom: string;
        scalars: string[];
        codePoints: number[];
      };
    };
  }
}

window.probe = {
  mount,
  setValue(kind) {
    const val =
      kind === 'pos-zero' ? 0 : kind === 'neg-zero' ? -0 : kind === 'nan' ? Number.NaN : 1;
    let status = '';
    flushSync(() => {
      status = numRef.current!.setValue(val).status;
    });
    return status;
  },
  numeric() {
    const h = numRef.current!;
    const surface = host.querySelector<HTMLElement>(':scope > div > [data-pui-root-layout="block"]:first-child')!;
    const span = surface.querySelector(':scope > span')!;
    const reciprocal = surface.style.getPropertyValue('--reciprocal');
    return {
      isPosZero: Object.is(h.value, 0),
      isNegZero: Object.is(h.value, -0),
      isNaN: Number.isNaN(h.value),
      reciprocalIsNegInf: reciprocal === '-Infinity',
      reciprocal,
      dom: span.textContent ?? '',
      equalsZero: h.equalsZero,
      equalsSelf: h.equalsSelf,
    };
  },
  text() {
    const projection = textRef.current!.label;
    const dom = host.querySelector(':scope > div > [data-pui-root-layout="block"]:nth-child(2) > span')?.textContent ?? '';
    const scalars = [...dom];
    return {
      projection,
      dom,
      scalars,
      codePoints: scalars.map((s) => s.codePointAt(0)!),
    };
  },
};
`
  );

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
  assert.equal(diagnostics.length, 0, JSON.stringify(diagnostics.map((d) => d.messageText)));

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
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const sample = 'A\u{1F642}e\u0301';
  await page.evaluate((text) => window.probe.mount(text), sample);

  // Unicode scalar preservation (4 scalars, no NFC normalization)
  assert.deepEqual(await page.evaluate(() => window.probe.text()), {
    projection: sample,
    dom: sample,
    scalars: ['A', '\u{1F642}', 'e', '\u0301'],
    codePoints: [0x41, 0x1f642, 0x65, 0x0301],
  });

  // Initial +0
  const initial = await page.evaluate(() => window.probe.numeric());
  assert.deepEqual(initial, {
    isPosZero: true,
    isNegZero: false,
    isNaN: false,
    reciprocalIsNegInf: false,
    reciprocal: 'Infinity',
    dom: 'number',
    equalsZero: true,
    equalsSelf: true,
  });

  // +0 -> -0 MUST invalidate reactive derivation (1/x flips +Infinity -> -Infinity),
  // while language equality (-0 === +0) stays true!
  assert.equal(await page.evaluate(() => window.probe.setValue('neg-zero')), 'committed');
  const negZero = await page.evaluate(() => window.probe.numeric());
  assert.deepEqual(negZero, {
    isPosZero: false,
    isNegZero: true,
    isNaN: false,
    reciprocalIsNegInf: true,
    reciprocal: '-Infinity',
    dom: 'number',
    equalsZero: true,
    equalsSelf: true,
  });

  // EQUALITY allows extra pure recomputation. A repeated value must preserve
  // the committed projection and DOM, regardless of React's render attempts.
  assert.equal(await page.evaluate(() => window.probe.setValue('neg-zero')), 'committed');
  assert.deepEqual(await page.evaluate(() => window.probe.numeric()), negZero);

  // -0 -> NaN invalidates; language equality NaN === NaN is false
  assert.equal(await page.evaluate(() => window.probe.setValue('nan')), 'committed');
  const firstNaN = await page.evaluate(() => window.probe.numeric());
  assert.deepEqual(firstNaN, {
    isPosZero: false,
    isNegZero: false,
    isNaN: true,
    reciprocalIsNegInf: false,
    reciprocal: 'NaN',
    dom: 'nan',
    equalsZero: false,
    equalsSelf: false,
  });

  // NaN -> NaN is treated as unchanged by reactive sameness (Object.is(NaN, NaN) === true)
  assert.equal(await page.evaluate(() => window.probe.setValue('nan')), 'committed');
  assert.deepEqual(await page.evaluate(() => window.probe.numeric()), firstNaN);

  assert.deepEqual(pageErrors, []);
});
