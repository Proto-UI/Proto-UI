import assert from 'node:assert/strict';
import test from 'node:test';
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
test('几何样本使用未变换 border-box 尺寸，display:none 视为不可测量', (t) => {
  const { node } = root(t);
  let style = {
    display: 'block',
    boxSizing: 'border-box',
    width: '80px',
    height: '20px',
  };
  node.ownerDocument = {
    defaultView: { getComputedStyle: () => style },
  };
  // A transform scales the painted rect; layout size must stay untransformed.
  node.getBoundingClientRect = () => ({ width: 160, height: 40 });
  const g = new ViewGeometry('exact'),
    life = new AbortController(),
    samples = [];
  g.attach(node, life.signal, (sample) => samples.push(sample));
  g.publish(1);
  g.commit(1);
  assert.deepEqual(
    [samples.at(-1).measurable, samples.at(-1).width, samples.at(-1).height],
    [true, 80, 20]
  );
  style = { display: 'none', boxSizing: 'border-box', width: '80px', height: '20px' };
  g.publish(2);
  g.commit(2);
  assert.deepEqual(
    [samples.at(-1).measurable, samples.at(-1).width, samples.at(-1).height],
    [false, 0, 0]
  );
  // Content-box adds padding and border to the specified size.
  style = {
    display: 'block',
    boxSizing: 'content-box',
    width: '60px',
    height: '10px',
    paddingLeft: '5px',
    paddingRight: '5px',
    paddingTop: '2px',
    paddingBottom: '2px',
    borderLeftWidth: '1px',
    borderRightWidth: '1px',
    borderTopWidth: '1px',
    borderBottomWidth: '1px',
  };
  g.publish(3);
  g.commit(3);
  assert.deepEqual([samples.at(-1).width, samples.at(-1).height], [72, 16]);
  life.abort();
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
test('回调重入的宿主提交排在当前批次之后，重复确认不重发，尺寸变化归属最新帧', (t) => {
  const { node, observers } = root(t);
  const g = new ViewGeometry('at-least');
  const life = new AbortController();
  const samples = [];
  const frames = [];
  g.attach(node, life.signal, (s) => {
    samples.push([s.requested, s.revision, s.width]);
    if (s.requested === 1) {
      node.width = 120;
      g.publish(3);
      assert.equal(g.current(), undefined);
      g.commit(3);
      assert.equal(g.current().revision, 3);
    }
  });
  g.listen(life.signal, (frame) => frames.push(frame.revision));
  g.publish(1);
  g.publish(2);
  g.commit(NaN);
  g.commit(1.5);
  g.commit(3);
  assert.equal(g.current(), undefined);
  assert.deepEqual(samples, []);
  g.commit(2);
  assert.deepEqual(frames, [3]);
  g.commit(2);
  g.commit(3);
  node.width = 144;
  observers.at(-1).fire();
  assert.deepEqual(samples, [
    [1, 2, 80],
    [2, 2, 80],
    [3, 3, 120],
    [3, 3, 144],
  ]);
  life.abort();
});

test('报告失败保留原始异常，重入提交和后续监听器仍取得真实帧', (t) => {
  const { node } = root(t);
  const g = new ViewGeometry();
  const life = new AbortController();
  const delivered = [];
  g.attach(node, life.signal, (sample) => {
    delivered.push(sample.requested);
    if (sample.requested === 1) {
      g.publish(2);
      g.commit(2);
      throw false;
    }
  });
  g.listen(life.signal, (frame) => delivered.push(`frame-${frame.revision}`));
  g.publish(1);
  assert.throws(
    () => g.commit(1),
    (error) => error === false
  );
  g.publish(3);
  g.commit(3);
  assert.deepEqual(delivered, [1, 2, 'frame-2', 3, 'frame-3']);
  life.abort();
});

test('测量期间替换视图，旧读数和观察者不能覆盖同版本的新根', (t) => {
  const { node, observers } = root(t);
  const g = new ViewGeometry('exact');
  const before = new AbortController();
  const after = new AbortController();
  const next = { ...node, width: 222 };
  const samples = [];
  g.attach(node, before.signal, () => assert.fail('retired view'));
  const stale = observers.at(-1);
  node.getBoundingClientRect = () => {
    before.abort();
    g.attach(next, after.signal, (s) => samples.push(s.width));
    g.publish(0);
    g.commit(0);
    return { width: 40, height: 20 };
  };
  g.publish(0);
  g.commit(0);
  stale.fire();
  assert.equal(g.current().root, next);
  assert.equal(g.current().bounds.width, 222);
  assert.deepEqual(samples, [222]);
  after.abort();
});

test('宿主读取失败后，未确认的请求可以在真实提交时重试', (t) => {
  const { node } = root(t);
  const g = new ViewGeometry('exact');
  const life = new AbortController();
  const samples = [];
  g.attach(node, life.signal, (s) => samples.push(s.requested));
  g.publish(1);
  const measure = node.getBoundingClientRect;
  node.getBoundingClientRect = () => {
    throw new Error('layout failed');
  };
  assert.throws(() => g.commit(1), /layout failed/);
  assert.equal(g.current(), undefined);
  node.getBoundingClientRect = measure;
  g.commit(1);
  assert.deepEqual(samples, [1]);
  life.abort();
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
const PRES_KINDS = new Set(['geometry', 'axis', 'scroll', 'window', 'presence']);
const presCaps = (u) => u.capabilities.filter((c) => PRES_KINDS.has(c.kind));
function authored(name) {
  const r = authoredSource(fixture, name, name);
  assert.equal(r.status, 'produced', JSON.stringify(r.diagnostics));
  return JSON.parse(JSON.stringify(r.component));
}
test('TypeScript 校验每个演示能力声明，GPUI 拒绝尚未降低的能力并保留源码位置', async (t) => {
  for (const name of ['Exact', 'Axis', 'Rows', 'Fade', 'Quiet'])
    await t.test(name, async () => {
      const unit = authored(name);
      validateComponent(unit);
      const list = presCaps(unit);
      if (name === 'Exact') {
        const rust = emitGpui(unit);
        assert.ok(rust.startsWith('#[allow(\n'));
        assert.match(
          rust,
          /p::view_geometry::ViewGeometry::new\(p::view_geometry::GeometryMode::Exact\)/
        );
        assert.match(rust, /p::view_geometry::view_geometry\(/);
      } else if (name === 'Axis') {
        assert.match(emitGpui(unit), /p::view_axis::view_axis\(/);
      } else if (name !== 'Rows') {
        assert.match(emitGpui(unit), /p::view_presence::view_presence\(/);
      } else {
        const unsupported =
          list.find((c) => c.kind === 'window') ??
          list.find((c) => c.kind !== 'geometry') ??
          list[0];
        assert.throws(
          () => emitGpui(unit),
          (e) => {
            assert.equal(e.code, 'host-lowering', e.message);
            assert.deepEqual(e.source, unsupported.source);
            assert.ok(e.bindings.includes(unit.id));
            return true;
          }
        );
      }
      function reject(mutate) {
        const copy = structuredClone(unit),
          at = mutate(copy);
        assert.throws(
          () => validateComponent(copy),
          (e) => {
            assert.deepEqual(e.source, at, e.message);
            return true;
          }
        );
      }
      for (let index = 0; index < list.length; index++) {
        const op = (u) => presCaps(u)[index];
        reject((u) => {
          const b = op(u);
          b.kind = 'unknown';
          return b.source;
        });
        reject((u) => {
          const b = op(u);
          u.capabilities.push(b);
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
            u.capabilities = [o];
            u.domains = u.observers = [];
            const used = [o.callback, ...o.inputs.map(({ fn }) => fn)];
            u.behaviors = u.behaviors.filter(({ binding }) => used.includes(binding.id));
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
        return presCaps(u)[0].source;
      });
    });
});
