import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitFlutter } from '../src/targets/flutter.ts';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const span = { file: 'flutter-rejections.proto.ts', start: 0, end: 1 };

function produce(t, code) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-flutter-rejections-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'node_modules/@proto.ui'), { recursive: true });
  symlinkSync(
    path.join(repository, 'packages/core'),
    path.join(dir, 'node_modules/@proto.ui/core'),
    'dir'
  );
  const file = path.join(dir, 'sample.proto.ts');
  writeFileSync(file, code);
  const program = createProtoProgram({ rootNames: [file], currentDirectory: dir });
  const produced = produceComponentIR(program, { fileName: file, exportName: 'default' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

const SIMPLE_PROTO = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'simple',
  setup(def) {
    const props = def.props.define({ label: { type: 'string', default: 'hi' } });
    return (view) => view.el('div', {}, [view.get(props.label)]);
  },
});
`;

const ANATOMY_PROTO = `import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';

const FAMILY = createAnatomyFamily('wave9-probe-family', {
  roles: { root: {} },
});

export default definePrototype({
  name: 'anatomy-box',
  setup(def) {
    def.anatomy.claim(FAMILY, { role: 'root' });
    return (view) => view.el('div', {}, ['ok']);
  },
});
`;

const TABINDEX_PROTO = `import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'tabindex-box',
  setup() {
    return (view) => view.el('div', { tabIndex: 0 }, ['ok']);
  },
});
`;

test('Flutter target refuses unsupported capabilities and tabIndex instead of silently dropping them', (t) => {
  for (const [label, ir] of [
    ['anatomy', produce(t, ANATOMY_PROTO)],
    ['view.tabIndex', produce(t, TABINDEX_PROTO)],
  ]) {
    assert.throws(
      () => emitFlutter(ir),
      (err) => err?.code === 'host-lowering',
      `emitFlutter should refuse ${label}`
    );
  }
});

test('Flutter target refuses unsupported capability operations and calls', (t) => {
  const capOp = produce(t, SIMPLE_PROTO);
  capOp.behaviors[0].phase = 'action';
  capOp.behaviors[0].body = [
    {
      kind: 'return',
      value: { kind: 'capOp', cap: 'anatomy', op: 'length', args: [], source: span },
    },
  ];
  assert.throws(
    () => emitFlutter(capOp),
    (err) => err?.code === 'host-lowering'
  );

  const capCall = produce(t, SIMPLE_PROTO);
  capCall.behaviors[0].phase = 'action';
  capCall.behaviors[0].body = [
    {
      kind: 'call',
      effect: 'cap',
      cap: 'clock',
      op: 'now',
      fn: 'now',
      args: [],
      source: span,
    },
  ];
  assert.throws(
    () => emitFlutter(capCall),
    (err) => err?.code === 'host-lowering'
  );
});
