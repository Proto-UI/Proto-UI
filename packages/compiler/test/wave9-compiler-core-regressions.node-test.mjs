import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import { analyzeProtoProgram, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { requireExternBinding } from '../src/targets/extern-bindings.ts';
import { validateComponent } from '../src/targets/validate.ts';
import { createControlLabelRef, createLabelParticipant } from '../src/support/control-label.ts';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const span = { file: 'test.proto.ts', start: 0, end: 1 };

function createProgramFromSource(t, code, fileName = 'sample.proto.ts') {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-compiler-wave9-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'node_modules/@proto.ui'), { recursive: true });
  symlinkSync(
    path.join(repository, 'packages/core'),
    path.join(dir, 'node_modules/@proto.ui/core'),
    'dir'
  );
  const file = path.join(dir, fileName);
  writeFileSync(file, code);
  return { dir, file, program: createProtoProgram({ rootNames: [file], currentDirectory: dir }) };
}

test('TS emitters reserve String, RangeError, HTMLElement, and Symbol so emitted code never shadows globals', (t) => {
  const { file, program } = createProgramFromSource(
    t,
    `import { createContextKey, definePrototype } from '@proto.ui/core/authoring';

const HTMLElement = createContextKey<string>('html-el');
const String = createContextKey<string>('str');
const RangeError = createContextKey<string>('range-err');
const Symbol = createContextKey<string>('sym');

export default definePrototype({
  name: 'global-safe',
  setup(def) {
    def.context.provide(HTMLElement, () => 'a');
    def.context.provide(String, () => 'b');
    def.context.provide(RangeError, () => 'c');
    def.context.provide(Symbol, () => 'd');
    const open = def.state.define<boolean>('open', { initialize: () => true });
    def.expose.state('open', open);
    return (view) => view.el('div', {}, [view.get(open) ? 'yes' : 'no']);
  },
});
`
  );

  const produced = produceComponentIR(program, { fileName: file, publicName: 'GlobalSafe' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  for (const [label, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
  ]) {
    const tsCode = emit(produced.component);
    assert.doesNotMatch(
      tsCode,
      /\b(?:const|let|var|function)\s+(String|RangeError|HTMLElement|Symbol)\b/,
      `${label} shadowed a global`
    );
    assert.match(tsCode, /\bHTMLElement_\d+\b/, `${label} missing renamed HTMLElement`);
    assert.match(tsCode, /\bString_\d+\b/, `${label} missing renamed String`);
    assert.match(tsCode, /\bRangeError_\d+\b/, `${label} missing renamed RangeError`);
    assert.match(tsCode, /\bSymbol_\d+\b/, `${label} missing renamed Symbol`);
  }
});

test('requireExternBinding rejects empty string fields and inherited prototype properties', () => {
  const esmExtern = {
    binding: { id: 'ext_1', name: 'fetchData', type: 'text', source: span },
    name: 'fetchData',
    effect: 'after-state-commit',
    lifetime: 'task',
    async: true,
    params: [],
    targets: ['react', 'gpui'],
  };

  assert.throws(
    () => requireExternBinding(esmExtern, 'gpui', { fetchData: { path: '' } }, span, ['c']),
    (err) => err?.code === 'extern-unbound'
  );
  assert.throws(
    () =>
      requireExternBinding(esmExtern, 'react', { fetchData: { module: '', export: 'fn' } }, span, [
        'c',
      ]),
    (err) => err?.code === 'extern-unbound'
  );
  assert.throws(
    () =>
      requireExternBinding(esmExtern, 'react', { fetchData: { module: './m', export: '' } }, span, [
        'c',
      ]),
    (err) => err?.code === 'extern-unbound'
  );
  const inherited = Object.create({ module: './m', export: 'fn' });
  assert.throws(
    () => requireExternBinding(esmExtern, 'react', { fetchData: inherited }, span, ['c']),
    (err) => err?.code === 'extern-unbound'
  );

  assert.deepEqual(
    requireExternBinding(esmExtern, 'react', { fetchData: { module: './m', export: 'fn' } }, span, [
      'c',
    ]),
    { module: './m', export: 'fn' }
  );
});

test('validateComponent rejects private preferences and focus publishers reused by capabilities, actions, or connections', (t) => {
  const { file, program } = createProgramFromSource(
    t,
    `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'pref-box',
  setup(def) {
    const motion = def.meta.preference('preference.reducedMotion');
    return (view) => view.el('div', {}, [view.get(motion)]);
  },
});
`
  );

  const produced = produceComponentIR(program, { fileName: file, publicName: 'PrefBox' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const base = produced.component;
  const prefCap = base.capabilities.find((c) => c.kind === 'preferences');
  const publishId = prefCap?.meta?.publish;
  assert.equal(typeof publishId, 'string');

  // Baseline valid component passes validation.
  validateComponent(base);

  const pureFn = (id, type, value) => ({
    binding: { id, name: id, type, source: span },
    phase: 'pure',
    params: [],
    dependencies: [],
    body: [{ kind: 'return', value: { kind: 'lit', value: { kind: type, value } }, source: span }],
  });

  // Reusing private preferences publisher as a boundary capability callback must be rejected.
  const withBoundary = structuredClone(base);
  withBoundary.behaviors.push(pureFn('fn_open_true', 'bool', true));
  withBoundary.capabilities.push(
    {
      kind: 'overlay',
      source: span,
      inputs: [{ name: 'open', fn: 'fn_open_true', source: span }],
    },
    {
      kind: 'boundary',
      source: span,
      inputs: [],
      callback: publishId,
    }
  );
  assert.throws(
    () => validateComponent(withBoundary),
    (err) => err?.code === 'illegal-effect'
  );

  // Reusing private preferences publisher as an image-view capability callback must be rejected.
  const withImageView = structuredClone(base);
  withImageView.behaviors.push(
    pureFn('fn_src', 'text', 'a.png'),
    pureFn('fn_alt', 'text', 'pic'),
    pureFn('fn_dec', 'bool', false),
    pureFn('fn_fit', 'text', 'cover')
  );
  withImageView.capabilities.push({
    kind: 'image-view',
    source: span,
    inputs: [
      { name: 'src', fn: 'fn_src', source: span },
      { name: 'alt', fn: 'fn_alt', source: span },
      { name: 'decorative', fn: 'fn_dec', source: span },
      { name: 'fit', fn: 'fn_fit', source: span },
    ],
    callback: publishId,
  });
  withImageView.view = { kind: 'element', tag: 'native-control', source: span, children: [] };
  assert.throws(
    () => validateComponent(withImageView),
    (err) => err?.code === 'illegal-effect'
  );

  // Reusing private preferences publisher as a public action must also be rejected.
  const withAction = structuredClone(base);
  withAction.actions.push({ name: 'leakPref', fn: publishId, source: span });
  assert.throws(
    () => validateComponent(withAction),
    (err) => err?.code === 'illegal-effect'
  );
});

test('createLabelParticipant().attach() guards against stale aborts and already-aborted re-attaches', () => {
  const win = new Window();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevHtmlEl = globalThis.HTMLElement;
  const prevEl = globalThis.Element;
  const prevNode = globalThis.Node;
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.HTMLElement = win.HTMLElement;
  globalThis.Element = win.Element;
  globalThis.Node = win.Node;
  try {
    const ref = createControlLabelRef();
    const labelEl = win.document.createElement('label');
    labelEl.textContent = 'Username';
    const target1 = win.document.createElement('button');
    const target2 = win.document.createElement('button');
    const target3 = win.document.createElement('button');
    win.document.body.append(labelEl, target1, target2, target3);

    let activations = 0;
    const labelPart = createLabelParticipant();
    const targetPart = createLabelParticipant();
    const labelAbort = new AbortController();
    labelPart.update({ controlLabel: ref });
    labelPart.attach(labelEl, labelAbort.signal, { naming: true, activation: true });

    const c1 = new AbortController();
    const c2 = new AbortController();
    targetPart.update({ controlLabel: ref });
    targetPart.attach(target1, c1.signal, { naming: true, activation: true }, () => {
      activations++;
    });
    // Re-attach to target2 before c1 aborts.
    targetPart.attach(target2, c2.signal, { naming: true, activation: true }, () => {
      activations++;
    });

    // Stale abort of c1 must NOT tear down target2's active binding.
    c1.abort();
    const labelId = labelEl.getAttribute('id');
    assert.ok(labelId);
    assert.equal(target2.getAttribute('aria-labelledby'), labelId);
    assert.equal(target1.getAttribute('aria-labelledby'), null);
    labelEl.dispatchEvent(
      new win.PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 })
    );
    labelEl.dispatchEvent(
      new win.PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1 })
    );
    labelEl.dispatchEvent(new win.MouseEvent('click', { bubbles: true, button: 0 }));
    assert.equal(activations, 1);

    // Re-attaching with an already-aborted signal MUST tear down target2's binding cleanly.
    targetPart.attach(target3, AbortSignal.abort(), { naming: true, activation: true }, () => {
      activations++;
    });
    assert.equal(target2.getAttribute('aria-labelledby'), null);
    labelEl.dispatchEvent(
      new win.PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 2 })
    );
    labelEl.dispatchEvent(
      new win.PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 2 })
    );
    labelEl.dispatchEvent(new win.MouseEvent('click', { bubbles: true, button: 0 }));
    assert.equal(activations, 1);

    c2.abort();
    labelAbort.abort();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.HTMLElement = prevHtmlEl;
    globalThis.Element = prevEl;
    globalThis.Node = prevNode;
    win.close();
  }
});

test('analyzeProtoProgram checks implicit coercion and unresolved domains for all 13 bitwise and shift operators', (t) => {
  const { program } = createProgramFromSource(
    t,
    `export function bad(flag: boolean, text: string, unk: any) {
  let n = 1;
  const a = ~flag;
  const b = flag & 1;
  const c = flag | 1;
  const d = flag ^ 1;
  const e = text << 1;
  const f = text >> 1;
  const g = text >>> 1;
  n &= flag as any;
  n |= unk;
  n ^= unk;
  n <<= unk;
  n >>= unk;
  n >>>= unk;
  const h = ~unk;
  return [a, b, c, d, e, f, g, h, n];
}
export function good(x: number, y: number) {
  let n = ~x;
  n &= y;
  n |= y;
  n ^= y;
  n <<= 1;
  n >>= 1;
  n >>>= 1;
  return (x & y) | (x ^ y) | (x << 1) | (x >> 1) | (x >>> 1) | n;
}
`,
    'bitwise.proto.ts'
  );

  const analysis = analyzeProtoProgram(program);
  const coercion = analysis.diagnostics.filter((d) => d.code === 'PUI_IMPLICIT_COERCION');
  const missingNumeric = analysis.diagnostics.filter(
    (d) =>
      d.code === 'PUI_COMPILER_MISSING' && d.capabilityKey === 'frontend/numeric-operand-domain'
  );

  // 7 non-numeric operands (~flag, flag &, flag |, flag ^, text <<, text >>, text >>>).
  assert.equal(coercion.length, 7, JSON.stringify(coercion, null, 2));
  // 7 unresolved `any` operands (flag as any in &=, unk in |=, ^=, <<=, >>=, >>>=, ~unk).
  assert.equal(missingNumeric.length, 7, JSON.stringify(missingNumeric, null, 2));

  // None of the coercion/numeric-domain diagnostics should come from `good(...)`.
  const goodStartLine = 19;
  for (const d of [...coercion, ...missingNumeric]) {
    assert.ok(
      (d.location?.line ?? 0) < goodStartLine,
      `unexpected diagnostic in good(): ${JSON.stringify(d)}`
    );
  }
});
