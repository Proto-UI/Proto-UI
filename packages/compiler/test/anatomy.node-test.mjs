import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { emitGpui } from '@proto.ui/compiler/targets/gpui';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { PartParticipant } from '@proto.ui/compiler/support/anatomy';
import { DisposedInstanceError } from '@proto.ui/compiler/support/actions';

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
const edge = (body, op) => body.anatomy.edges.find((e) => e.op === op);
const claim = (body) => body.anatomy.claims[0];

test('family identity follows each allocation, including repeated calls of the same factory', () => {
  const text = `import {createAnatomyFamily,definePrototype} from '@proto.ui/core/authoring';
  function make() { return createAnatomyFamily('same', { roles: {root:{},member:{}} }); }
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
    unit.anatomy.claims.map((c) => c.family),
    unit.families.map((f) => f.id)
  );
  const ir = checked();
  validateComponent(ir);
  assert.deepEqual(
    ir.families[0].roles.map((r) => r.name),
    ['root', 'choice', 'indicator']
  );
  assert.equal(group(ir).anatomy.subscriptions.length, 1);
  const fn = group(ir).behaviors.find(
    (f) => f.binding.id === group(ir).anatomy.subscriptions[0].fn
  );
  const data = ir.types[Number(fn.params[0].type.slice(5))];
  assert.deepEqual([data.kind, data.family, data.role], ['parts', ir.families[0].id, 'choice']);
  assert.ok(choice(ir).view.tabIndex);
  for (const op of ['partsOf', 'at', 'get', 'where', 'indexOfState', 'length', 'call', 'focusSelf'])
    assert.ok(edge(group(ir), op), op);
  assert.equal(edge(choice(ir), 'indexOfSelf').role, 'choice');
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
      u.anatomy = { claims: [], subscriptions: [], edges: [] };
      return u.source;
    },
  ],
  [
    'invalid receiver constructor',
    (u) => {
      const b = group(u),
        e = edge(b, 'focusSelf');
      const op = b.behaviors
        .flatMap((f) => f.blocks.flatMap((block) => block.instructions))
        .find((i) => i.edge === e.id);
      op.args[0] = { kind: 'record', type: e.params[0], fields: [] };
      return op.source;
    },
  ],
  [
    'duplicate claim',
    (u) => {
      const c = claim(choice(u));
      choice(u).anatomy.claims.push(c);
      return c.source;
    },
  ],
  [
    'missing role',
    (u) => {
      const c = claim(choice(u));
      c.role = 'absent';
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
      e.family = f.id;
      return e.source;
    },
  ],
  [
    'foreign role receiver',
    (u) => {
      const b = group(u);
      const e = edge(b, 'get');
      e.params[0] = b.anatomy.edges.find((x) => x.op === 'at' && x.role === 'root').result;
      return e.source;
    },
  ],
  [
    'undeclared member',
    (u) => {
      const e = edge(group(u), 'get');
      e.member = 'internal';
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
        sub = b.anatomy.subscriptions[0];
      sub.fn = b.actions.find((a) => a.name === 'navigate').fn;
      return sub.source;
    },
  ],
  [
    'wrong part operand count',
    (u) => {
      const b = group(u);
      const e = edge(b, 'focusSelf');
      const op = b.behaviors
        .flatMap((f) => f.blocks.flatMap((block) => block.instructions))
        .find((i) => i.edge === e.id);
      op.args.pop();
      return op.source;
    },
  ],
  [
    'escaped public input',
    (u) => {
      const b = group(u),
        p = b.props[0];
      p.type = edge(b, 'at').result;
      delete p.default;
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

test('Rust independently decodes and validates anatomy and locates missing native lowering', async () => {
  const unit = checked();
  const b = group(unit),
    c = claim(b);
  await assert.rejects(
    emitGpui(unit, { generator: process.env.PROTO_UI_GPUI_GENERATOR }),
    (err) => {
      assert.equal(err.code, 'host-lowering', err.message);
      assert.deepEqual(err.source, c.source);
      assert.deepEqual(err.bindings, [b.id, c.family]);
      assert.match(err.message, /Group.*anatomy role claim/);
      return true;
    }
  );
  const wire = JSON.parse(await emitGpui(unit, { generator: '/usr/bin/tee' }));
  const manifest = fileURLToPath(new URL('../targets/gpui/Cargo.toml', import.meta.url));
  const generate = (payload) =>
    spawnSync(
      process.env.PROTO_UI_GPUI_GENERATOR ?? 'cargo',
      process.env.PROTO_UI_GPUI_GENERATOR
        ? []
        : ['run', '--quiet', '--locked', '--manifest-path', manifest],
      { input: JSON.stringify(payload), encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
    );
  for (const [label, mutate] of [
    ...invalid,
    [
      'unknown wire field',
      (u) => {
        const e = edge(choice(u), 'indexOfSelf');
        e.extra = true;
        return e.source;
      },
    ],
    [
      'missing declaration field',
      (u) => {
        const f = u.families[0];
        delete f.roles[1].actions;
        return f.roles[1].source;
      },
    ],
    [
      'nonobject role',
      (u) => {
        const f = u.families[0];
        f.roles[1] = [];
        return f.source;
      },
    ],
  ]) {
    const copy = structuredClone(wire);
    const at = mutate(copy.ir);
    const { status, stderr, stdout } = generate(copy);
    assert.equal(status, 1, label);
    assert.equal(stdout, '', label);
    assert.match(stderr, /invalid-ir/, label);
    assert.ok(stderr.includes(`${at.file}:${at.start}-${at.end}`), `${label}: ${stderr}`);
  }
});
