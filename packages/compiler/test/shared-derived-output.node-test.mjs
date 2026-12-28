import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { emitFlutter } from '../src/targets/flutter.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { analyzeComponent } from '../src/middle.ts';
import { createParts, loadCompiled, mount, openDom, webEmitters } from './fixtures/web-hosts.mjs';

function component(depth, offset = false) {
  // Each node has two incoming reads through a forwarding derivation. With
  // offset, the left operand is a sum, so reusing an initial read cannot help.
  const steps = Array.from(
    { length: depth },
    (_, i) => `
    const sum${i} = def.derive('sum${i}', read =>
      ${offset ? `(read.get(level${i}) + 1)` : `read.get(level${i})`} + read.get(level${i}));
    const level${i + 1} = def.derive('level${i + 1}', read => read.get(sum${i}));`
  );
  const source = `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'shared-reads', setup(def) {
      const level0 = def.state.define<number>('level0', { initialize: () => 1 });
      def.expose.action('bump', def.action('bump', run => run.set(level0, run.get(level0) + 1)));
      ${steps.join('\n')}
      return view => view.el('div', {}, [
        view.get(level${depth}) > ${(offset ? 2 : 1) * 2 ** depth - Number(offset)} ? 'after' : 'before'
      ]);
    } });`;
  return createParts([], { 'base/shared-reads': source })('base/shared-reads', 'SharedReads');
}

async function retained(source) {
  const { outputFiles } = await build({
    stdin: { contents: source, loader: 'tsx', resolveDir: import.meta.dirname },
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    minify: true,
    external: ['react', 'react-dom', 'vue'],
  });
  const bytes = outputFiles[0].contents;
  return { min: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
}

test('forwarded pure reads grow linearly and follow committed state on every Web host', async (t) => {
  openDom();
  const small = component(6, true);
  const large = component(15, true);
  const paired = component(18);
  for (const [target, emit] of Object.entries(webEmitters)) {
    await t.test(target, async (t) => {
      const base = await retained(emit(small));
      for (const ir of [paired, large]) {
        const size = await retained(emit(ir));
        t.diagnostic(JSON.stringify({ depth: ir === paired ? 18 : 15, base, size }));
        assert.ok(size.min < base.min * 3, 'a shared subexpression expanded into a tree');
        assert.ok(size.gzip < base.gzip * 3, 'compressed output grew too quickly');
        const { SharedReads } = loadCompiled(target, ir);
        const app = await mount(target, { name: 'probe', use: SharedReads });
        try {
          assert.equal(app.host.textContent, 'before');
          await app.run(() => app.handle('probe').bump());
          assert.equal(app.host.textContent, 'after');
        } finally {
          await app.dispose();
        }
      }
    });
  }
});

test('native sources keep shared reads compact as depth triples', (t) => {
  const small = component(6);
  const large = component(18);
  for (const [target, emit] of Object.entries({ gpui: emitGpui, flutter: emitFlutter })) {
    const source = emit(large);
    const bytes = Buffer.byteLength(source);
    const gzip = gzipSync(source, { level: 9 }).length;
    t.diagnostic(JSON.stringify({ target, bytes, gzip }));
    assert.ok(bytes < 3 * Buffer.byteLength(emit(small)), target);
  }
});

test('the two operands share a single evaluation, with separate uses of its value', () => {
  const input = component(4);
  const { ir } = analyzeComponent(input, 'react');
  const sum = ir.behaviors.find((fn) => fn.binding.name === 'sum1');
  const [read, result] = sum.body;
  assert.equal(read.kind, 'let');
  assert.equal(read.value.kind, 'derived');
  assert.equal(result.kind, 'return');
  assert.deepEqual(result.value.left, { kind: 'ref', id: read.binding.id });
  assert.deepEqual(result.value.right, result.value.left);
  assert.notEqual(result.value.right, result.value.left);
  assert.equal(input.behaviors.find((fn) => fn.binding.name === 'sum1').body.length, 1);
});

test('a shared local preserves NaN comparison, boolean short circuit and name hygiene', async () => {
  openDom();
  const source = `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'value', setup(def) {
      const operand = def.state.define<number>('operand', { initialize: () => 0 });
      const value = def.derive('value', read => read.get(operand) / read.get(operand));
      const same = def.derive('same', read => read.get(value) === read.get(value));
      const both = def.derive('both', read => read.get(same) && (read.get(same) || read.get(same)));
      def.expose.action('set', def.action('set', run => run.set(operand, 1)));
      return view => view.el('div', {}, [view.get(both) ? 'same' : 'nan']);
    } });`;
  const ir = createParts([], { 'base/value': source })('base/value', 'Value');
  const both = analyzeComponent(ir, 'react').ir.behaviors.find((fn) => fn.binding.name === 'both');
  const [first, last] = both.body;
  assert.equal(first.kind, 'let');
  for (const operand of [last.value.left, last.value.right.left, last.value.right.right])
    assert.deepEqual(operand, { kind: 'ref', id: first.binding.id });
  for (const target of Object.keys(webEmitters)) {
    const app = await mount(target, { name: 'probe', use: loadCompiled(target, ir).Value });
    try {
      assert.equal(app.host.textContent, 'nan');
      await app.run(() => app.handle('probe').set());
      assert.equal(app.host.textContent, 'same');
    } finally {
      await app.dispose();
    }
  }
});
