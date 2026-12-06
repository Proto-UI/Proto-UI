import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { ViewGeometry } from '@proto.ui/compiler/support/view-geometry';
import { WindowCoordinator } from '@proto.ui/compiler/support/viewport';
import { StructuralPresence } from '@proto.ui/compiler/support/structural-presence';

function root(t) {
  const observers = [];
  const previous = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(cb) {
      this.fire = cb;
      observers.push(this);
    }
    observe() {}
    disconnect() {
      this.ended = true;
    }
  };
  t.after(() => {
    if (previous) globalThis.ResizeObserver = previous;
    else delete globalThis.ResizeObserver;
  });
  return {
    observers,
    node: {
      isConnected: true,
      hidden: false,
      width: 80,
      getClientRects() {
        return this.hidden ? [] : [{}];
      },
      getBoundingClientRect() {
        return { width: this.width, height: 20 };
      },
    },
  };
}
test('发布、合并提交、隐藏、断开与销毁分别处理', (t) => {
  const { node, observers } = root(t);
  for (const mode of ['exact', 'at-least']) {
    const g = new ViewGeometry(mode),
      controller = new AbortController(),
      samples = [];
    node.isConnected = true;
    node.hidden = false;
    node.width = 80;
    g.attach(node, controller.signal, (s) => {
      samples.push(s);
      g.publish(2, 2);
    });
    g.publish(1);
    g.publish(2);
    g.publish(2);
    const observer = observers.at(-1);
    observer.fire();
    assert.deepEqual(samples, []);
    g.commit(2);
    assert.deepEqual(
      samples.map((s) => [s.requested, s.revision, s.status, s.width]),
      [
        [1, 2, mode === 'exact' ? 'superseded' : 'acknowledged', mode === 'exact' ? 0 : 80],
        [2, 2, 'acknowledged', 80],
      ]
    );
    g.publish(3);
    node.width = 120;
    observer.fire();
    assert.equal(samples.length, 2);
    assert.equal(g.current(), undefined);
    node.hidden = true;
    g.commit(3);
    assert.deepEqual(
      [samples[2].status, samples[2].measurable, samples[2].width],
      ['acknowledged', false, 0]
    );
    node.hidden = false;
    observer.fire();
    assert.equal(samples[3].width, 120);
    node.isConnected = false;
    g.publish(4);
    g.unavailable();
    assert.equal(samples.at(-1).status, 'host-unavailable');
    assert.equal(g.current(), undefined);
    g.publish(5);
    controller.abort();
    node.isConnected = true;
    observer.fire();
    g.commit(5);
    assert.ok(observer.ended);
    assert.equal(samples.length, 5);
    const next = new AbortController();
    g.attach(node, next.signal, (s) => samples.push(s));
    g.publish(0);
    g.commit(0);
    const latest = samples.at(-1);
    assert.ok(latest.generation > samples[0].generation);
    observer.fire();
    assert.equal(samples.at(-1), latest);
    next.abort();
  }
});
test('请求可早于目标提交，按登记顺序排出当前可确认项', (t) => {
  const { node } = root(t),
    g = new ViewGeometry('at-least'),
    life = new AbortController(),
    samples = [];
  g.attach(node, life.signal, (s) => samples.push(s));
  g.publish(0, 4);
  g.commit(0);
  g.publish(1, 1);
  g.publish(2, 2);
  g.commit(2);
  assert.deepEqual(
    samples.map((s) => [s.requested, s.revision]),
    [
      [1, 2],
      [2, 2],
    ]
  );
  g.publish(3, 2);
  g.commit(3);
  assert.equal(samples.length, 2);
  g.publish(4, 2);
  g.commit(4);
  assert.deepEqual(samples.at(-1).requested, 4);
  life.abort();
});
test('回调重入销毁拥有者会撤销本批余下的确认', (t) => {
  const { node } = root(t),
    g = new ViewGeometry('exact'),
    c = new AbortController(),
    samples = [];
  g.attach(node, c.signal, (s) => {
    samples.push(s);
    c.abort();
  });
  g.publish(1);
  g.publish(2);
  g.commit(2);
  assert.deepEqual(
    samples.map((s) => s.requested),
    [1]
  );
});
test('窗口只允许一个渲染者，拒绝过期请求、错误键和无界输入', () => {
  const w = new WindowCoordinator(),
    retired = [];
  const lease = w.acquireMaterializer(() => retired.push(1));
  assert.throws(() => w.acquireMaterializer(() => {}), /materializer/);
  const inputs = { keys: ['a', 'b', 'c', 'd'], itemExtent: 20, overscan: 0, limit: 3 };
  assert.ok(w.configure(inputs, 1));
  const old = w.propose(0, 2),
    live = w.propose(1, 3);
  assert.equal(w.commit(old, old.keys), false);
  w.reject(old);
  assert.equal(w.commit({ ...live }, live.keys), false);
  assert.equal(w.commit(live, ['c', 'b']), false);
  assert.equal(w.commit(live, live.keys), true);
  assert.equal(w.commit(live, live.keys), false);
  w.configure(inputs, 2);
  assert.equal(w.commit(live, live.keys), false);
  const pending = w.propose(0, 2);
  lease.release();
  assert.equal(lease.isCurrent(), false);
  assert.equal(w.committed, null);
  assert.deepEqual(retired, [1]);
  const next = w.acquireMaterializer(() => {});
  w.configure(inputs, 2);
  const current = w.propose(0, 2);
  assert.ok(current.generation > pending.generation);
  assert.equal(w.commit(pending, pending.keys), false);
  w.reject(current);
  assert.equal(w.commit(current, current.keys), false);
  for (const bad of [
    { keys: ['a', ''] },
    { keys: ['a', 'a'] },
    { itemExtent: 0 },
    { itemExtent: Infinity },
    { overscan: -1 },
    { overscan: 0.5 },
    { limit: 10001 },
    { limit: 0 },
  ]) {
    assert.equal(w.configure({ ...inputs, ...bad }, 3), false);
    assert.equal(w.propose(0, 1), null);
    assert.equal(w.committed, null);
  }
  w.configure(inputs, 4);
  assert.equal(w.propose(0, 4), null);
  next.release();
});
test('过渡沿用拥有者任务，在不相关更新后完成，反向与卸载撤销旧等待', async (t) => {
  const { node } = root(t),
    g = new ViewGeometry(),
    presence = new StructuralPresence(),
    c = new AbortController(),
    samples = [];
  let input = { present: true, duration: 5 },
    revision = 0,
    refreshes = 0;
  g.attach(node, c.signal);
  presence.attach(
    g,
    c.signal,
    'transition',
    () => input,
    () => ++refreshes,
    (s) => samples.push(s)
  );
  const frame = () => {
    g.publish(++revision);
    g.commit(revision);
  };
  frame();
  frame();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(
    samples.map((s) => s.phase),
    ['mounting', 'present']
  );
  assert.equal(samples.at(-1).revision, 2);
  input.present = false;
  frame();
  assert.ok(presence.keepsContent(false));
  input.present = true;
  frame();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(
    samples.slice(2).map((s) => s.phase),
    ['unmounting', 'mounting', 'present']
  );
  input = { present: false, duration: -1 };
  frame();
  assert.equal(presence.keepsContent(false), false);
  input = { present: true, duration: 5 };
  frame();
  c.abort();
  const count = samples.length;
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(samples.length, count);
  assert.equal(refreshes, count);
  const immediate = new ViewGeometry(),
    p = new StructuralPresence(),
    life = new AbortController();
  immediate.attach(node, life.signal);
  p.attach(
    immediate,
    life.signal,
    'immediate',
    () => input,
    () => {},
    (s) => samples.push(s)
  );
  immediate.publish(0);
  immediate.commit(0);
  assert.equal(samples.at(-1).phase, 'present');
  life.abort();
});
const fixture = new URL(
  './fixtures/authoring-presentation/presentation.proto.ts.txt',
  import.meta.url
);
const manifest = fileURLToPath(new URL('../targets/gpui/Cargo.toml', import.meta.url));
function authored(name) {
  const r = authoredSource(fixture, name, name);
  assert.equal(r.status, 'produced', JSON.stringify(r.diagnostics));
  return r.component;
}
test('TypeScript 和 Rust 对每个声明独立校验根节点、输入、回调和模式', async (t) => {
  const generator = process.env.PROTO_UI_GPUI_GENERATOR;
  for (const name of ['Exact', 'Axis', 'Rows', 'Fade', 'Quiet'])
    await t.test(name, async () => {
      const unit = authored(name);
      validateComponent(unit);
      await assert.rejects(emitGpui(unit, { generator }), (e) => {
        assert.equal(e.code, 'host-lowering', e.message);
        assert.deepEqual(e.source, unit.presentation[0].source);
        assert.ok(e.bindings.includes(unit.id));
        return true;
      });
      const wire = JSON.parse(await emitGpui(unit, { generator: '/usr/bin/tee' }));
      function reject(mutate) {
        const copy = structuredClone(wire),
          at = mutate(copy.ir);
        assert.throws(
          () => validateComponent(copy.ir),
          (e) => {
            assert.deepEqual(e.source, at, e.message);
            return true;
          }
        );
        const r = spawnSync(
          generator ?? 'cargo',
          generator ? [] : ['run', '--quiet', '--locked', '--manifest-path', manifest],
          { input: JSON.stringify(copy), encoding: 'utf8' }
        );
        assert.equal(r.status, 1);
        assert.equal(r.stdout, '');
        assert.match(r.stderr, /invalid-ir/);
        assert.ok(r.stderr.includes(`${at.file}:${at.start}-${at.end}`), r.stderr);
      }
      for (let index = 0; index < unit.presentation.length; index++) {
        const op = (u) => u.presentation[index];
        reject((u) => {
          const b = op(u);
          b.kind = 'unknown';
          return b.source;
        });
        reject((u) => {
          const b = op(u);
          u.presentation.push(b);
          return b.source;
        });
        reject((u) => {
          const b = op(u);
          b.mode = 'invalid';
          return b.source;
        });
        for (let i = 0; i < op(unit).inputs.length; i++) {
          reject((u) => {
            const x = op(u).inputs[i];
            x.name = 'foreign';
            return x.source;
          });
          reject((u) => {
            const x = op(u).inputs[i];
            x.fn = 'foreign';
            return x.source;
          });
          reject((u) => {
            const x = op(u).inputs[i];
            op(u).inputs.push(x);
            return x.source;
          });
        }
        const b = op(unit);
        if (b.callback)
          reject((u) => {
            const o = op(u);
            o.callback = o.inputs[0]?.fn ?? 'foreign';
            return o.source;
          });
        if (b.kind === 'axis')
          reject((u) => {
            const o = op(u);
            delete o.callback;
            return o.source;
          });
        if (['geometry', 'window', 'presence'].includes(b.kind))
          reject((u) => {
            const o = op(u);
            o.inputs = [];
            return o.source;
          });
        if (b.kind === 'window') {
          reject((u) => {
            const o = op(u);
            u.presentation = [o];
            return o.source;
          });
          reject((u) => {
            const o = op(u);
            u.view.children = [{ kind: 'slot', source: u.view.source }];
            return o.source;
          });
          reject((u) => {
            const o = op(u),
              x = o.inputs.find((i) => i.name === 'keys');
            x.fn = o.inputs.find((i) => i.name === 'itemExtent').fn;
            return x.source;
          });
        }
      }
      reject((u) => {
        u.view = { kind: 'slot', source: u.view.source };
        return u.presentation[0].source;
      });
    });
});
