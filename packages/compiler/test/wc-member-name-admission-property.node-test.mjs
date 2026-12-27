import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';

import { emitWebComponents } from '../src/targets/web-components.ts';
import { ComponentIRDiagnostic } from '../src/targets/validate.ts';
import { localCounter, readonlyBadge } from './fixtures/backend-programs.ts';
import { createParts, loadCompiled, mount, openDom } from './fixtures/web-hosts.mjs';

function domMemberNames() {
  const options = {
    lib: ['lib.dom.d.ts', 'lib.es2022.d.ts'],
    types: [],
    noEmit: true,
  };
  const host = ts.createCompilerHost(options);
  const probe = '__pui_member_probe__.ts';
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (name, ...rest) =>
    name === probe
      ? ts.createSourceFile(probe, 'declare const el: HTMLElement;', ts.ScriptTarget.ES2022)
      : original(name, ...rest);
  const program = ts.createProgram([probe], options, host);
  const checker = program.getTypeChecker();
  const declaration = program.getSourceFile(probe).statements[0].declarationList.declarations[0];
  return new Set([
    'constructor',
    'connectedCallback',
    'disconnectedCallback',
    'connectedMoveCallback',
    'adoptedCallback',
    'attributeChangedCallback',
    ...checker
      .getPropertiesOfType(checker.getTypeAtLocation(declaration.name))
      .map((symbol) => symbol.name),
  ]);
}

const roles = [
  {
    name: 'prop',
    make: (member) => {
      const ir = structuredClone(readonlyBadge());
      ir.props[0].name = member;
      return ir;
    },
  },
  {
    name: 'projection',
    make: (member) => {
      const ir = structuredClone(readonlyBadge());
      ir.projections[0].name = member;
      return ir;
    },
  },
  {
    name: 'action',
    make: (member) => {
      const ir = structuredClone(localCounter());
      ir.actions[0].name = member;
      return ir;
    },
  },
  {
    name: 'reset',
    make: (member) => {
      const ir = structuredClone(readonlyBadge());
      ir.capabilities = [
        { kind: 'file-picker', inputs: [], source: ir.source, meta: { reset: member } },
      ];
      ir.rootSurface = {
        resolution: { kind: 'declared', tag: 'input' },
        layout: { kind: 'explicit', targets: {} },
        source: ir.source,
      };
      ir.view = { kind: 'empty', source: ir.source };
      return ir;
    },
  },
];

function assertHostName(ir, member, role) {
  assert.throws(
    () => emitWebComponents(ir),
    (error) =>
      error instanceof ComponentIRDiagnostic &&
      error.code === 'host-name' &&
      error.message.includes(`"${member}"`),
    `${role} must reject ${member}`
  );
}

test('Web Components reject every HTMLElement member and styleProjection across surface roles', () => {
  const members = [...domMemberNames(), 'styleProjection']
    .filter((name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name))
    .sort();
  assert.ok(members.length > 100);
  for (const member of members) {
    for (const role of roles) assertHostName(role.make(member), member, role.name);
  }
});

test('Web Components accept authored appearance prop even when projections are present', () => {
  const ir = structuredClone(readonlyBadge());
  ir.props[0].name = 'appearance';
  const output = emitWebComponents(ir);
  assert.match(output, /get appearance\(/);
  assert.match(output, /get styleProjection\(/);
});

test('Web Components retain safe case variants and ordinary surfaces', () => {
  assert.doesNotThrow(() => emitWebComponents(readonlyBadge()));
  const safeAction = structuredClone(localCounter());
  safeAction.actions[0].name = 'Constructor';
  const output = emitWebComponents(safeAction);
  assert.match(output, /Constructor\(\): ActionDispatch/);
  assert.doesNotMatch(output, /#constructor\b/);
});

test('Every component of one module has the public method setProps', async (t) => {
  const { window } = openDom();
  t.after(() => window.happyDOM.close());
  const part = (name) => `
  export const ${name} = definePrototype({
    rootSurface: {resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, name: 'named-${name}',
    setup(def) {
      const props = def.props.define({ ariaLabel: { type: 'string', default: '' } });
      asAccessible().name(props.ariaLabel);
      return () => null;
    },
  });`;
  const component = createParts([], {
    'base/set-props': `
  import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
  ${part('First')}
  ${part('Second')}
  export default definePrototype({
    rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'named-shell',
    setup: () => (r) => r.el('div', {}, [
      r.child(First, { key: 'first', props: { ariaLabel: 'nested' } }),
      r.child(Second, { key: 'second', props: {} }),
    ]),
  });`,
  });
  const ir = component('base/set-props');
  const parts = loadCompiled('web-components', ir);
  for (const use of [parts.First, parts.Second]) {
    const mounted = await mount('web-components', {
      name: 'Part',
      use,
      props: { ariaLabel: 'one' },
    });
    assert.ok(mounted.host.querySelector('[aria-label="one"]'));
    await mounted.setProps({ ariaLabel: 'two' });
    assert.ok(mounted.host.querySelector('[aria-label="two"]'));
    await mounted.dispose();
  }
  const shell = await mount('web-components', { name: 'Shell', use: parts.Part });
  assert.ok(shell.host.querySelector('[aria-label="nested"]'));
  await shell.dispose();
});

test('a reflected input exception never admits an unrelated projection', () => {
  for (const name of ['dir', 'ariaLabel', 'draggable', 'hidden']) {
    const ir = structuredClone(readonlyBadge());
    ir.capabilities = [
      { kind: 'accessible', inputs: [], meta: { role: 'group' }, source: ir.source },
    ];
    ir.projections = [{ fn: 'badgeLabel', name }];
    assertHostName(ir, name, 'text projection');
  }
});
