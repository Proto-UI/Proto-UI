import { withRequests } from './fixtures/authoring-anatomy/requests.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitters } from './fixtures/input-consumer.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';
import { authoredParts } from './fixtures/authoring-source.mjs';
import { emitGpui, emitGpuiDeclaration } from '@proto.ui/compiler/targets/gpui';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { PartParticipant, requestPart } from '@proto.ui/compiler/support/anatomy';
import { ActionFailure, DisposedInstanceError } from '@proto.ui/compiler/support/actions';

const fixture = new URL('./fixtures/authoring-anatomy/selector.proto.ts.txt', import.meta.url);
const file = fileURLToPath(fixture);
const project = fileURLToPath(new URL('tsconfig.json', fixture));
const original = readFileSync(file, 'utf8');
function produce(text = original, exportName = 'default') {
  const program = createProtoProgram({
    rootNames: [file],
    project,
    ...(text !== original && { sourceOverrides: { [file]: text } }),
  });
  return produceComponentIR(program, { fileName: file, publicName: 'Selector', exportName });
}
function checked(text, name) {
  const result = produce(text, name);
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return structuredClone(result.component);
}
const group = (unit) => unit.components.find((c) => c.name === 'Group');
const choice = (unit) => unit.components.find((c) => c.name === 'Choice');
const claims = (body) => body.capabilities.filter((c) => c.kind === 'anatomy');
const claim = (body) => claims(body)[0];
const walkExprs = (v, visit) => {
  if (!v || typeof v !== 'object') return;
  visit(v);
  for (const val of Object.values(v)) walkExprs(val, visit);
};
const edge = (body, op) => {
  let hit;
  walkExprs(body.behaviors, (x) => {
    if (
      !hit &&
      ((x.kind === 'capOp' && x.cap === 'anatomy' && x.op === op) ||
        (x.kind === 'call' && x.cap === 'anatomy' && x.op === op))
    )
      hit = x;
  });
  return hit;
};

test('family identity follows each allocation, including repeated calls of the same factory and its default, read where it runs', () => {
  const text = `import {createAnatomyFamily,definePrototype} from '@proto.ui/core/authoring';
  function fresh(role = 'member') { return createAnatomyFamily('same', { roles: {root:{},[role]:{}} }); }
  function make(family = fresh()) { return family; }
  const first = make(); const second = make(); const alias = first;
  export default definePrototype({name:'foreign',setup(def){
    def.anatomy.claim(alias,{role:'root'}); def.anatomy.claim(second,{role:'member'});
    return view=>view.el('div');
  }});`;
  const unit = checked(text);
  assert.deepEqual(
    unit.families.map((f) => f.debugName),
    ['same', 'same']
  );
  assert.notEqual(unit.families[0].id, unit.families[1].id);
  assert.deepEqual(
    claims(unit).map((c) => c.meta.family),
    unit.families.map((f) => f.id)
  );
  const ir = checked();
  validateComponent(ir);
  assert.deepEqual(
    ir.families[0].roles.map((r) => r.name),
    ['root', 'choice', 'indicator']
  );
  assert.equal(claim(group(ir)).meta.subscriptions.length, 1);
  const fn = group(ir).behaviors.find(
    (f) => f.binding.id === claim(group(ir)).meta.subscriptions[0].fn
  );
  const data = ir.types[Number(fn.params[0].type.slice(5))];
  assert.deepEqual([data.kind, data.family, data.role], ['parts', ir.families[0].id, 'choice']);
  assert.ok(choice(ir).view.tabIndex);
  for (const op of ['partsOf', 'at', 'get', 'where', 'indexOfState', 'length', 'call', 'focusSelf'])
    assert.ok(edge(group(ir), op), op);
  const ios = edge(choice(ir), 'indexOfSelf');
  assert.equal(ios.args[0].value.value, ir.families[0].id);
});

test('a top-level helper creating a family inside setup() cannot be hoisted to module identity', () => {
  const source = (
    callInSetup
  ) => `import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
  function makeFamily() {
    return createAnatomyFamily('dyn', { roles: { root: {} } });
  }
  ${callInSetup ? '' : 'const family = makeFamily();'}
  export default definePrototype({
    name: 'dyn-root',
    setup(def) {
      def.anatomy.claim(${callInSetup ? 'makeFamily()' : 'family'}, { role: 'root' });
      return (view) => view.el('div');
    },
  });`;
  const dynamic = produce(source(true));
  assert.equal(dynamic.status, 'unavailable', JSON.stringify(dynamic.diagnostics));
  assert.ok(
    dynamic.diagnostics.some(
      (diagnostic) => diagnostic.capabilityKey === 'producer/anatomy-family-lifetime'
    ),
    JSON.stringify(dynamic.diagnostics)
  );
  const shared = produce(source(false));
  assert.equal(shared.status, 'produced', JSON.stringify(shared.diagnostics));
});

test('unknown roles, wrong public members, duplicate claims, scope and cancellation report the authored line', () => {
  const prefix =
    "import {createAnatomyFamily,definePrototype} from '@proto.ui/core/authoring';\nconst make = () => createAnatomyFamily('duplicate',{roles:{root:{},member:{}}});\nconst family = make(); const other = make();\nexport default definePrototype({name:'test',setup(def){\n";
  const end = "\nreturn view=>view.el('div'); }});";
  for (const [text, expectedLine] of [
    [prefix + "def.anatomy.claim(family,{role:'wrong'});" + end, "role:'wrong'"],
    [
      prefix +
        "def.anatomy.claim(family,{role:'root'});\ndef.anatomy.claim(family,{role:'member'});" +
        end,
      "role:'member'",
    ],
    [
      prefix +
        "def.anatomy.claim(family,{role:'root'});\ndef.anatomy.subscribeParts(family,'member',run=>{run.anatomy.order.partsOf(other,'root');});" +
        end,
      'partsOf(other',
    ],
    [
      prefix +
        "def.anatomy.claim(family,{role:'root'});\nconst stop=def.anatomy.subscribeParts(family,'member',()=>{});\ndef.expose.action('late',def.action('late',()=>stop()));" +
        end,
      '()=>stop()',
    ],
    [
      original.replace(
        "def.expose.state('label', props.label)",
        "def.expose.state('label', props.disabled)"
      ),
      "role: 'choice'",
    ],
    [
      original.replace("def.expose.action('mark', mark)", "def.expose.action('wrong', mark)"),
      "role: 'choice'",
    ],
    [
      original.replace(
        "def.expose.method('focusSelf', focus.focusSelf)",
        "def.expose.method('focusElsewhere', focus.focusSelf)"
      ),
      "role: 'choice'",
    ],
    [
      original.replace("target.call('mark')", "target.call('mark',true)"),
      "target.call('mark',true)",
    ],
  ]) {
    const result = produce(text);
    assert.equal(result.status, 'unavailable');
    const located = result.diagnostics.find(
      (d) =>
        d.location?.file === file &&
        (!expectedLine || text.split('\n')[d.location.line - 1]?.includes(expectedLine))
    );
    assert.ok(located, JSON.stringify(result.diagnostics));
    assert.equal(located.category, 'source-invalid', located.message);
  }
});

test('part delivery generations distinguish unbound, cleanup, and every replacement view', () => {
  const part = new PartParticipant('choice', false);
  const initial = part.viewGeneration;
  const old = new AbortController();
  const next = new AbortController();
  part.attach({}, old.signal, {});
  const first = part.viewGeneration;
  assert.notEqual(first, initial);
  part.attach({}, next.signal, {});
  const current = part.viewGeneration;
  assert.notEqual(current, first);
  old.abort();
  assert.equal(part.viewGeneration, current);
  next.abort();
  const cleanup = part.viewGeneration;
  assert.notEqual(cleanup, initial);
  assert.notEqual(cleanup, current);
  part.attach({}, AbortSignal.abort(), {});
  assert.equal(part.viewGeneration, cleanup);
  const last = new AbortController();
  part.attach({}, last.signal, {});
  assert.notEqual(part.viewGeneration, cleanup);
  last.abort();
});

test('scoped anatomy queries type-check on Web and reject a foreign ancestor or malformed IR', () => {
  const query = `run.anatomy.order.descendantsOf(family, parent, 'choice')`;
  const source = original.replace(
    "const choices = run.anatomy.order.partsOf(family, 'choice')",
    `const parent = run.anatomy.order.partsOf(family, 'root').at(0);
     const choices = ${query}`
  );
  const ir = checked(source);
  validateComponent(ir);
  for (const [target, emit] of Object.entries(emitters)) typecheckNativeModule(emit(ir), target);
  const op = edge(group(ir), 'descendantsOf');
  op.args[2] = op.args[1];
  assert.throws(() => validateComponent(ir), /ancestor part/);
  for (const bad of [
    source.replace(query, query.replace("'choice'", "'missing'")),
    source
      .replace(
        'const selection =',
        `const foreign = createAnatomyFamily('Selector', {roles:{root:{}}});
      const selection =`
      )
      .replace(
        "def.anatomy.claim(family, { role: 'root' });",
        `def.anatomy.claim(family, { role: 'root' });
      def.anatomy.claim(foreign, { role: 'root' });`
      )
      .replace("partsOf(family, 'root').at(0);", "partsOf(foreign, 'root').at(0);"),
  ]) {
    const result = produce(bad);
    assert.equal(result.status, 'unavailable');
    assert.ok(
      result.diagnostics.some((d) => d.category === 'source-invalid' && d.location?.file === file)
    );
  }
});

test('a retained part handle expires on reparent and removal', () => {
  const first = new PartParticipant('root', true);
  const second = new PartParticipant('root', true);
  const part = new PartParticipant('choice', false);
  const view = new AbortController();
  const node = {
    isConnected: true,
    getRootNode() {
      return this;
    },
  };
  part.bind(first.domain);
  part.attach(node, view.signal, { label: () => 'A' });
  const [old] = first.partsOf('choice');
  assert.equal(old().label(), 'A');
  part.bind(second.domain);
  assert.throws(old, DisposedInstanceError);
  assert.deepEqual(first.partsOf('choice'), []);
  const [current] = second.partsOf('choice');
  assert.equal(current().label(), 'A');
  view.abort();
  assert.throws(current, DisposedInstanceError);
  assert.deepEqual(second.partsOf('choice'), []);
});

// Each mutation returns the original declaration or operand span that must diagnose it.
const invalid = [
  [
    'empty anatomy',
    (u) => {
      const c = claim(group(u));
      delete c.meta.role;
      return c.source;
    },
  ],
  [
    'invalid receiver constructor',
    (u) => {
      const b = group(u),
        op = edge(b, 'focusSelf');
      const recIdx = u.types.findIndex((t) => t.kind === 'record');
      op.args[0] = { kind: 'record', type: `data:${recIdx}`, fields: [] };
      return op.source;
    },
  ],
  [
    'duplicate claim',
    (u) => {
      const c = structuredClone(claim(choice(u)));
      choice(u).capabilities.push(c);
      return c.source;
    },
  ],
  [
    'missing role',
    (u) => {
      const c = claim(choice(u));
      c.meta.role = 'absent';
      return c.source;
    },
  ],
  [
    'unexposed state',
    (u) => {
      const c = choice(u);
      c.projections = c.projections.filter((p) => p.name !== 'disabled');
      return claim(c).source;
    },
  ],
  [
    'unexposed action signature',
    (u) => {
      const b = choice(u);
      b.actions.find((a) => a.name === 'mark').fn = b.connections[0].fn;
      return claim(b).source;
    },
  ],
  [
    'foreign family',
    (u) => {
      const f = structuredClone(u.families[0]);
      f.id = 'other-family';
      u.families.push(f);
      const e = edge(group(u), 'partsOf');
      e.args[0].value.value = f.id;
      return e.source;
    },
  ],
  [
    'foreign role receiver',
    (u) => {
      const b = group(u),
        op = edge(b, 'get');
      op.args[0] = structuredClone(edge(b, 'call').args[0]);
      return op.source;
    },
  ],
  [
    'undeclared member',
    (u) => {
      const e = edge(group(u), 'get');
      e.args[1].value.value = 'internal';
      return e.source;
    },
  ],
  [
    'focus capability',
    (u) => {
      const e = edge(group(u), 'focusSelf');
      u.families[0].roles[1].focusSelf = false;
      return e.source;
    },
  ],
  [
    'wrong subscriber',
    (u) => {
      const b = group(u),
        sub = claim(b).meta.subscriptions[0];
      sub.fn = b.actions.find((a) => a.name === 'navigate').fn;
      return sub.source;
    },
  ],
  [
    'wrong part operand count',
    (u) => {
      const b = group(u),
        op = edge(b, 'call');
      op.args.pop();
      return op.source;
    },
  ],
  [
    'escaped public input',
    (u) => {
      const b = group(u),
        p = b.props[0];
      const pi = u.types.findIndex((t) => t.kind === 'part');
      p.type = `data:${pi}`;
      p.default = { kind: 'text', value: 'bad' };
      return p.source;
    },
  ],
];
test('the shared receiver rejects malformed declarations, foreign operands and public part escape', () => {
  const unit = checked();
  for (const [label, mutate] of invalid) {
    const copy = structuredClone(unit);
    const at = mutate(copy);
    assert.throws(
      () => validateComponent(copy),
      (e) => {
        assert.deepEqual(e.source, at, label);
        return true;
      },
      label
    );
  }
});

test('GPUI prints no registration for a role its module never looks up', () => {
  const alone = checked(original, 'Indicator');
  assert.equal(claims(alone).length, 1);
  assert.equal(emitGpui(alone), emitGpui({ ...alone, capabilities: [] }));
});

test('GPUI rejects a lookup of parts that only another module can hold, unless the family is shared', () => {
  const lookup = {
    List: [(body) => claim(body).meta.subscriptions[0].source, 'row'],
    Row: [
      (body) =>
        body.behaviors.find(({ binding }) => binding.id === body.created[0]).body[0].value.source,
      'root',
    ],
  };
  for (const [name, [source, role]] of Object.entries(lookup)) {
    const { component } = authoredParts(name);
    assert.throws(
      () => emitGpui(component),
      (err) => {
        assert.equal(err.code, 'host-lowering', err.message);
        assert.deepEqual(err.source, source(component));
        assert.match(err.message, new RegExp(`no part in this module claims the role ${role}`));
        return true;
      }
    );
    const shared = new Map([[component.families[0].id, 'crate::family']]);
    assert.match(emitGpui(component, { shared }), /crate::family::RowPart/);
  }
  const named = (role, state) => {
    const { component } = authoredParts('List');
    const row = component.families[0].roles.find((entry) => entry.name === 'row');
    Object.assign(row.states[1], { name: state });
    row.name = role;
    return [component, row.states[1].source];
  };
  const [digit] = named('2nd row', 'type');
  assert.match(emitGpuiDeclaration(digit, digit.families[0].id), /pub struct Role2ndRowPart \{/);
  const [invalid, source] = named('row', 'is-open');
  assert.throws(
    () => emitGpuiDeclaration(invalid, invalid.families[0].id),
    (err) => err.code === 'host-name' && err.source === source
  );
  assert.doesNotMatch(emitGpui(authoredParts('default').component), /crate::/);
});

test('GPUI rejects what a part cannot do there, and names it cannot spell, at the source', () => {
  const probe = (
    body
  ) => `import {createAnatomyFamily,createContextKey,definePrototype,equals} from '@proto.ui/core/authoring';
    const KEY = createContextKey<{ label: string }>('key');
    const PAIR = createContextKey<{ label: string }>('pair');
    const OTHER = createAnatomyFamily('Other', { roles: { root: {} } });
    const ROWS = createAnatomyFamily('Rows', { roles: { root: {}, row: {
      states: { label: 'string' }, actions: { pick: [] }, focusSelf: true } } });
    export default definePrototype({ name: 'probe', setup(def) {
      def.anatomy.claim(ROWS, { role: 'root' });
      const seen = def.state.define<number>('seen', { initialize: () => 0 });
      const same = def.state.define<boolean>('same', { initialize: () => false });
      ${body}
      def.expose.state('seen', seen); def.expose.state('same', same);
      return view => view.el('div', {}, [view.slot()]);
    } });`;
  const emitted = (body, publicName = 'Probe') => {
    const source = probe(body);
    const unit = checked(source, 'default');
    unit.name = publicName;
    const shared = new Map(unit.families.map(({ id }) => [id, `crate::${id.replace(':', '_')}`]));
    return { unit, source, shared };
  };
  const act = (body) => `def.expose.action('go', def.action('go', (run) => { ${body} }));`;
  const rows = `run.anatomy.order.partsOf(ROWS, 'row')`;
  for (const [body, at] of [
    [act(`${rows}.at(0).call('pick');`), `${rows}.at(0).call('pick')`],
    [act(`${rows}.at(0).focusSelf();`), `${rows}.at(0).focusSelf()`],
    [act(`run.set(seen, ${rows}.step(0, 1));`), `${rows}.step(0, 1)`],
    [act(`run.set(seen, ${rows}.matchPrefix('label', 'a'));`), `${rows}.matchPrefix('label', 'a')`],
  ]) {
    const { unit, source, shared } = emitted(body);
    assert.throws(
      () => emitGpui(unit, { shared }),
      (err) => {
        assert.equal(err.code, 'host-lowering', at);
        assert.ok(source.slice(err.source.start, err.source.end).includes(at), `${at}: ${err}`);
        return true;
      },
      at
    );
  }
  const identity = emitted(act(`run.set(seen, ${rows}.indexOfId(${rows}.at(0).id()));`));
  assert.doesNotThrow(() => emitGpui(identity.unit, { shared: identity.shared }));
  // The shared validator refuses equality for every target.
  for (const pair of [`${rows}, ${rows}`, `${rows}.at(0), ${rows}.at(1)`]) {
    const { diagnostics } = produce(probe(act(`run.set(same, equals(${pair}));`)));
    assert.match(diagnostics[0].message, /Anatomy parts have no equality/);
    assert.equal(diagnostics[0].location.length, `run.set(same, equals(${pair}));`.length);
  }
  const go = act(`run.set(seen, ${rows}.length);`);
  const throwsAt = (emit, code, source) =>
    assert.throws(emit, (err) => {
      assert.deepEqual([err.code, err.source], [code, source], err.message);
      return true;
    });
  // A Rust module can declare one type once, so two keys cannot carry one record.
  const keyed = emitted(`def.context.provide(KEY, () => ({ label: 'a' }));
    def.context.provide(PAIR, () => ({ label: 'b' })); ${go}`);
  const [{ binding }, pair] = keyed.unit.keys;
  keyed.shared.set(binding.id, 'super::key');
  assert.match(emitGpui(keyed.unit, keyed), /pub use super::super::key::Key as __PuiContextKey0;/);
  assert.match(emitGpuiDeclaration(keyed.unit, binding.id), /pub label: String/);
  keyed.shared.set(pair.binding.id, 'super::pair');
  assert.throws(() => emitGpui(keyed.unit, keyed), /Two shared declarations carry this data type/);
  const two = emitted(`def.anatomy.claim(OTHER, { role: 'root' }); ${go}`);
  const one = new Map([...two.shared.keys()].map((id) => [id, 'crate::one']));
  throwsAt(() => emitGpui(two.unit, { shared: one }), 'host-lowering', two.unit.families[1].source);
  for (const name of ['an', '__PuiPart0_1']) {
    const { unit, shared } = emitted(go, name);
    assert.throws(
      () => emitGpui(unit, { shared }),
      (err) => err.code === 'host-name',
      name
    );
  }
});

const requesting = withRequests(original);

test('请求声明保留标量类型，四个 Web 宿主生成可检查的独立续体', async () => {
  const ir = checked(requesting);
  validateComponent(ir);
  const request = edge(group(ir), 'request');
  assert.ok(request);
  assert.equal(group(ir).behaviors.find((b) => b.binding.id === request.fn).phase, 'action');
  const { emitters } = await import('./fixtures/input-consumer.mjs');
  const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');
  for (const [host, emit] of Object.entries(emitters)) typecheckNativeModule(emit(ir), host);
  request.fn = 'missing';
  assert.throws(() => validateComponent(ir), /continuation/);
});

test('跨条件保留的部件仍可向同一目标发起类型化请求', async (t) => {
  const conditional = requesting.replace(
    "target.request('admit', reply, label);",
    "if (label !== '') target.request('admit', reply, label);"
  );
  assert.notEqual(conditional, requesting);
  const ir = checked(conditional);
  validateComponent(ir);
  const { emitters } = await import('./fixtures/input-consumer.mjs');
  const { typecheckNativeModule } = await import('./fixtures/typecheck-native.mjs');
  for (const [host, emit] of Object.entries(emitters))
    await t.test(host, () => typecheckNativeModule(emit(ir), host));
});

test('拒绝错误的请求签名、单向调用和伪造的 IR 返回类型', () => {
  for (const text of [
    requesting.replace(`result: 'boolean'`, `result: 'string'`),
    requesting.replace(`target.request('admit', reply, label)`, `target.call('admit','value')`),
    requesting.replace(
      `target.request('admit', reply, label)`,
      `target.request('admit', reply, 42)`
    ),
  ]) {
    assert.equal(produce(text).status, 'unavailable');
  }
  const ir = checked(requesting);
  const request = ir.families[0].roles
    .find((r) => r.name === 'choice')
    .actions.find((a) => a.name === 'admit');
  request.result = 'unit';
  assert.throws(() => validateComponent(ir), /scalar/);
  request.result = 'bool';
  for (const [params, diagnostic] of [
    ['text', /params must be an array/],
    [[false], /params\[0\] must be a string/],
    [new Array(1), /params\[0\] must be a string/],
    [['unit'], /scalar/],
  ]) {
    request.params = params;
    assert.throws(() => validateComponent(ir), diagnostic);
  }
});

test('过期目标、待处理结果与有效 false 不混淆，发起方换代后丢弃旧结果', async () => {
  const trace = [];
  const target = {};
  let attached = false,
    generation = 1;
  const read = () => {
    if (!attached) throw new DisposedInstanceError();
    return target;
  };
  const reply = (result) => {
    trace.push(result);
    return { status: 'committed' };
  };
  const send = (invoke) => requestPart(() => generation === 1, read, invoke, reply);
  send(() => assert.fail());
  await Promise.resolve();
  attached = true;
  send(() => ({ status: 'committed', value: false }));
  await Promise.resolve();
  const { promise, resolve } = Promise.withResolvers();
  send(() => ({ status: 'queued', completion: promise }));
  attached = false;
  resolve({ status: 'committed', value: true });
  await promise;
  attached = true;
  send(() => ({ status: 'committed', value: true }));
  generation++;
  await Promise.resolve();
  assert.deepEqual(trace, [
    { kind: 'invalid' },
    { kind: 'ok', value: false },
    { kind: 'cancelled' },
  ]);
});

test('即时与排队请求在换代后仍传播目标失败，不触发业务回执', async () => {
  const reason = new Error('target');
  const target = {};
  const tasks = [];
  const enqueue = globalThis.queueMicrotask;
  try {
    globalThis.queueMicrotask = (task) => tasks.push(task);
    for (const out of [
      { status: 'failed', reason: reason.message, source: { file, start: 0, end: 1 } },
      { status: 'effect-failed', value: false, errors: [reason] },
    ]) {
      for (const queued of [false, true]) {
        let current = true;
        requestPart(
          () => current,
          () => target,
          () => (queued ? { status: 'queued', completion: Promise.resolve(out) } : out),
          () => assert.fail('unexpected reply')
        );
        current = false;
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(tasks.length, 1);
        assert.throws(tasks.shift(), (error) =>
          out.status === 'failed'
            ? error instanceof ActionFailure &&
              error.reason === out.reason &&
              error.source === out.source
            : error instanceof AggregateError && error.errors[0] === reason
        );
      }
    }
    assert.throws(
      () =>
        requestPart(
          () => true,
          () => target,
          () => {
            throw reason;
          },
          assert.fail
        ),
      (error) => error === reason
    );
    assert.equal(tasks.length, 0);
  } finally {
    globalThis.queueMicrotask = enqueue;
  }
});

test('GPUI 与 Flutter 拒绝未实现的部件请求', async () => {
  const { emitFlutter } = await import('../src/targets/flutter.ts');
  const unit =
    checked(`import {createAnatomyFamily,definePrototype,type PartRequestResult} from '@proto.ui/core/authoring';
    const family=createAnatomyFamily('sample',{roles:{root:{},item:{requests:{check:{params:[],result:'boolean'}}}}});
    export default definePrototype({name:'root-probe',setup(def){
      def.anatomy.claim(family,{role:'root'});
      const seen=def.state.define<boolean>('seen',{initialize:()=>false});
      const result=def.action<[PartRequestResult<boolean>],void>('result',(run,value)=>{if(value.kind==='ok')run.set(seen,value.value);});
      def.expose.action('send',def.action('send',run=>{run.anatomy.order.partsOf(family,'item').at(0).request('check',result);}));
      return r=>r.el('div');
    }});`);
  const shared = new Map([[unit.families[0].id, 'crate::family']]);
  assert.throws(() => emitGpui(unit, { shared }), /anatomy.request/);
  assert.throws(
    () => emitFlutter(unit),
    (err) => err.code === 'host-lowering'
  );
});
