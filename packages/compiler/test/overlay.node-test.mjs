import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { measurePosition } from '../src/support/overlay-position.ts';

const source = new URL('./fixtures/authoring-overlay/overlay.proto.ts.txt', import.meta.url);
const manifest = fileURLToPath(new URL('../targets/gpui/Cargo.toml', import.meta.url));
const generator = process.env.PROTO_UI_GPUI_GENERATOR;
async function wire(name) {
  const r = authoredSource(source, name, name);
  assert.equal(r.status, 'produced', JSON.stringify(r.diagnostics));
  return JSON.parse(await emitGpui(r.component, { generator: '/usr/bin/tee' }));
}
function receive(input) {
  return spawnSync(
    generator ?? 'cargo',
    generator ? [] : ['run', '--quiet', '--locked', '--manifest-path', manifest],
    { encoding: 'utf8', input: JSON.stringify(input) }
  );
}
function tamper(input, mutate, code) {
  const copy = structuredClone(input),
    site = mutate(copy.ir);
  assert.throws(
    () => validateComponent(copy.ir),
    (e) => {
      if (code) assert.equal(e.code, code, e.message);
      assert.deepEqual(e.source, site, e.message);
      return true;
    }
  );
  const r = receive(copy);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /invalid-ir/);
  assert.ok(r.stderr.includes(`${site.file}:${site.start}-${site.end}`), r.stderr);
  if (code) assert.ok(r.stderr.includes(code), r.stderr);
}
function objects(value) {
  return value && typeof value === 'object'
    ? [value, ...Object.values(value).flatMap(objects)]
    : [];
}
test('both receivers validate every layer declaration and its typed callback before native lowering', async () => {
  const input = await wire('Panel');
  for (const kind of ['overlay', 'positioning', 'boundary', 'focusScope']) {
    const op = (ir) => ir.presentation.find((o) => o.kind === kind);
    const valid = structuredClone(input);
    valid.ir.presentation.sort((a, b) => Number(b.kind === kind) - Number(a.kind === kind));
    validateComponent(valid.ir);
    const r = receive(valid);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /host-lowering/);
    assert.deepEqual(JSON.parse(r.stderr).source, op(valid.ir).source);
    tamper(input, (ir) => {
      const o = op(ir);
      ir.presentation.push(o);
      return o.source;
    });
    tamper(input, (ir) => {
      const o = op(ir);
      o.policies = { alien: 'x' };
      return o.source;
    });
    tamper(input, (ir) => {
      const o = op(ir);
      o.mode = 'bad';
      return o.source;
    });
    tamper(
      input,
      (ir) => {
        const o = op(ir),
          i = o.inputs[0];
        i.name = 'bad';
        return i.source;
      },
      'type-mismatch'
    );
  }
  for (const change of [
    (b) => (b.regions.trigger = 'foreign'),
    (b) => (b.regions.family = 'foreign'),
    (b) => delete b.regions.trigger,
    (b) => (b.callback = 'foreign'),
    (b) => (b.inputs = []),
  ])
    tamper(input, (ir) => {
      const b = ir.presentation.find((o) => o.kind === 'overlay');
      change(b);
      return b.source;
    });
  for (const kind of ['focusScope', 'positioning'])
    tamper(input, (ir) => {
      const b = ir.presentation.find((o) => o.kind === kind);
      b.policies[kind === 'focusScope' ? 'entry' : 'placement'] = 'invalid';
      return b.source;
    });
  tamper(input, (ir) => {
    const b = ir.presentation.find((o) => o.kind === 'boundary');
    delete b.callback;
    return b.source;
  });
  tamper(input, (ir) => {
    const b = ir.presentation.find((o) => o.kind === 'positioning');
    b.inputs.push({ ...b.inputs.find((i) => i.name === 'sideOffset'), name: 'x' });
    return b.source;
  });
});
test('text-fold and text-contains require Text at their source even inside nested pure expressions', async () => {
  const input = await wire('Search');
  validateComponent(input.ir);
  const sites = objects(input.ir.behaviors).filter((o) =>
    ['text-fold', 'text-contains'].includes(o.kind)
  );
  assert.deepEqual(new Set(sites.map((s) => s.kind)), new Set(['text-fold', 'text-contains']));
  const r = receive(input);
  assert.equal(r.status, 1, r.stderr);
  const e = JSON.parse(r.stderr);
  assert.equal(e.code, 'host-lowering');
  assert.ok(sites.some((s) => s.source.start === e.source.start && s.source.end === e.source.end));
  for (const [kind, field] of [
    ['text-fold', 'value'],
    ['text-contains', 'left'],
    ['text-contains', 'right'],
  ])
    tamper(
      input,
      (ir) => {
        const op = objects(ir.behaviors).find((o) => o.kind === kind);
        op[field] = { kind: 'bool', value: true };
        return op.source;
      },
      'type-mismatch'
    );
});
test('point anchors, offsets and all four placements use measured dimensions and preserve the commit stamp', () => {
  const root = {
    style: {},
    ownerDocument: {
      documentElement: { clientWidth: 160, clientHeight: 100 },
      defaultView: { scrollX: 0, scrollY: 0 },
    },
  };
  const frame = {
    root,
    measurable: true,
    revision: 8,
    generation: 2,
    bounds: { left: 0, top: 0, width: 40, height: 20 },
  };
  for (const [placement, x, y] of [
    ['top', 52, 25],
    ['right', 85, 37],
    ['bottom', 52, 55],
    ['left', 35, 37],
  ]) {
    const s = measurePosition(frame, undefined, {
      x: 80,
      y: 50,
      placement,
      align: 'end',
      sideOffset: 5,
      alignOffset: 12 - (placement === 'top' || placement === 'bottom' ? 0 : 5),
      avoidCollisions: false,
    });
    assert.deepEqual(
      [s.x, s.y, s.placement, s.generation, s.revision, s.anchored],
      [x, y, placement, 2, 8, true]
    );
  }
  assert.equal(measurePosition({ ...frame, measurable: false }, undefined, {}), undefined);
  assert.equal(measurePosition(frame, undefined, {}).anchored, false);
});
