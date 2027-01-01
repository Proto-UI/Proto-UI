import assert from 'node:assert/strict';
import test from 'node:test';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { measurePosition } from '@proto.ui/module-positioning/web';

const source = new URL('./fixtures/authoring-overlay/overlay.proto.ts.txt', import.meta.url);
function wire(name) {
  const r = authoredSource(source, name, name);
  assert.equal(r.status, 'produced', JSON.stringify(r.diagnostics));
  return { ir: JSON.parse(JSON.stringify(r.component)) };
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
}
function objects(value) {
  return value && typeof value === 'object'
    ? [value, ...Object.values(value).flatMap(objects)]
    : [];
}
test('validator and GPUI check every layer declaration and its typed callback', async () => {
  const input = wire('Panel');
  for (const kind of ['overlay', 'positioning', 'boundary', 'focusScope']) {
    const op = (ir) => ir.capabilities.find((o) => o.kind === kind);
    const valid = structuredClone(input);
    validateComponent(valid.ir);
    tamper(input, (ir) => {
      const o = op(ir);
      ir.capabilities.push(o);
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
    if (op(valid.ir).inputs.length) {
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
  }
  assert.throws(
    () => emitGpui(input.ir),
    (e) => {
      assert.equal(e.code, 'host-lowering', e.message);
      assert.equal(e.category, 'backend-missing');
      return true;
    }
  );
  for (const change of [
    (b) => (b.meta.regions.trigger = 'foreign'),
    (b) => (b.meta.regions.family = 'foreign'),
    (b) => delete b.meta.regions.trigger,
    (b) => (b.callback = 'foreign'),
    (b) => (b.inputs = []),
  ])
    tamper(input, (ir) => {
      const b = ir.capabilities.find((o) => o.kind === 'overlay');
      change(b);
      return b.source;
    });
  for (const kind of ['focusScope', 'positioning'])
    tamper(input, (ir) => {
      const b = ir.capabilities.find((o) => o.kind === kind);
      b.policies[kind === 'focusScope' ? 'entry' : 'placement'] = 'invalid';
      return b.source;
    });
  tamper(input, (ir) => {
    const b = ir.capabilities.find((o) => o.kind === 'boundary');
    delete b.callback;
    return b.source;
  });
  tamper(input, (ir) => {
    const b = ir.capabilities.find((o) => o.kind === 'positioning');
    const added = { ...b.inputs.find((i) => i.name === 'sideOffset'), name: 'alien' };
    b.inputs.push(added);
    return added.source;
  });
});
test('text-fold and text-contains require Text at their source even inside nested pure expressions', async () => {
  const input = wire('Search');
  validateComponent(input.ir);
  const sites = objects(input.ir.behaviors).filter(
    (o) => o.kind === 'capOp' && o.cap === 'text' && ['fold', 'contains'].includes(o.op)
  );
  assert.deepEqual(new Set(sites.map((s) => s.op)), new Set(['fold', 'contains']));
  for (const [op, idx] of [
    ['fold', 0],
    ['contains', 0],
    ['contains', 1],
  ])
    tamper(
      input,
      (ir) => {
        const node = objects(ir.behaviors).find(
          (o) => o.kind === 'capOp' && o.cap === 'text' && o.op === op
        );
        node.args[idx] = { kind: 'lit', value: { kind: 'bool', value: true } };
        return node.source;
      },
      'type-mismatch'
    );
});
test('point anchors, offsets and all four placements use measured dimensions and preserve the commit stamp', () => {
  const published = new Map();
  const root = {
    style: {
      getPropertyValue: (name) => published.get(name) ?? '',
      setProperty: (name, value) => published.set(name, value),
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 40, height: 20 }),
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
  for (const [placement, x, y, origin] of [
    ['top', 52, 25, '28px 100%'],
    ['right', 85, 37, '0% 13px'],
    ['bottom', 52, 55, '28px 0%'],
    ['left', 35, 37, '100% 13px'],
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
    assert.equal(published.get('--proto-ui-transform-origin'), origin);
    assert.equal(published.get('--proto-ui-available-width'), `${s.availableWidth}px`);
  }
  assert.equal(measurePosition({ ...frame, measurable: false }, undefined, {}), undefined);
  assert.equal(measurePosition(frame, undefined, {}).anchored, false);
});
