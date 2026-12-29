import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitFlutter } from '../src/targets/flutter.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

function produce(source, publicName) {
  const entry = path.join(import.meta.dirname, `__cprhandle_${publicName}.proto.ts`);
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  return produceComponentIR(program, {
    fileName: entry,
    publicName,
    exportName: 'default',
  });
}

const HANDLE_SOURCE = `
import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'presence-handle-subject',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => false });
    const presence = def.view.presence({
      present: open,
      mode: 'transition',
      duration: 120,
      interrupt: 'reverse',
    });
    const apply = def.action('apply', () => {
      presence.setPresent(true);
      presence.configure({
        duration: 40,
        enterDuration: 30,
        leaveDuration: 20,
        interrupt: 'wait',
      });
      presence.interrupt('immediate');
      presence.controls.enter();
      presence.controls.leave();
      presence.controls.complete();
    });
    def.expose.action('apply', apply);
    return (v) => v.el('div', {}, [v.slot()]);
  },
});
`;

const NATIVE_HANDLE_SOURCE = `
import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'presence-handle-native',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => false });
    const presence = def.view.presence({ present: open, mode: 'immediate' });
    const apply = def.action('apply', () => {
      presence.setPresent(true);
      presence.configure({ duration: 40 });
      presence.interrupt('immediate');
      presence.controls.enter();
      presence.controls.leave();
      presence.controls.complete();
    });
    def.expose.action('apply', apply);
    return (v) => v.el('div', {}, [v.slot()]);
  },
});
`;

test('presence handle methods lower to presence capability calls and emit provider calls', () => {
  const result = produce(HANDLE_SOURCE, 'PresenceHandleSubject');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  const presence = ir.capabilities.find((cap) => cap.kind === 'presence');
  assert.ok(presence);
  const apply = ir.behaviors.find((behavior) => behavior.binding.name === 'apply');
  assert.ok(apply);
  const calls = apply.body.filter(
    (stmt) => stmt.kind === 'call' && stmt.effect === 'cap' && stmt.cap === 'presence'
  );
  assert.deepEqual(
    calls.map((call) => call.op),
    ['setPresent', 'configure', 'interrupt', 'enter', 'leave', 'complete']
  );
  const react = emitReact(ir);
  assert.match(react, /\$presence\.setPresent\(true\)/);
  assert.match(react, /\$presence\.configure\(/);
  assert.match(react, /\$presence\.interrupt\("immediate"\)/);
  assert.match(react, /\$presence\.enter\(\)/);
  assert.match(react, /\$presence\.leave\(\)/);
  assert.match(react, /\$presence\.complete\(\)/);
});

test('GPUI and Flutter reject presence handle operations with explicit diagnostics', () => {
  const result = produce(NATIVE_HANDLE_SOURCE, 'PresenceHandleNative');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.throws(
    () => emitGpui(result.component),
    (error) =>
      /GPUI does not implement presence\.(setPresent|configure|interrupt|enter|leave|complete)/.test(
        error.message
      )
  );
  assert.throws(
    () => emitFlutter(result.component),
    (error) => /presence\.(setPresent|configure|interrupt|enter|leave|complete)/.test(error.message)
  );
});

test('presence owner calls are rejected as non-portable source', () => {
  for (const [name, body] of [
    ['PresenceOwnerStmt', 'presence.owner();'],
    [
      'PresenceOwnerExpr',
      `const owner = presence.owner();
       owner.settle('finished');`,
    ],
    [
      'PresenceOwnerPublish',
      `const owner = presence.owner();
       owner.publish({ revision: 1, phase: 'entering', attempt: { ownerEpoch: 1, phaseAttempt: 1 }, completion: 'timer', durationMs: 10, timeoutMs: null });`,
    ],
  ]) {
    const result = produce(
      `import { definePrototype } from '@proto.ui/core/authoring';
       export default definePrototype({
         name: 'presence-owner-subject',
         setup(def) {
           const open = def.state.define<boolean>('open', { initialize: () => false });
           const presence = def.view.presence({ present: open, mode: 'immediate' });
           const apply = def.action('apply', () => { ${body} });
           def.expose.action('apply', apply);
           return (r) => r.slot();
         },
       });`,
      name
    );
    assert.equal(result.status, 'unavailable', JSON.stringify(result.diagnostics));
    assert.ok(result.diagnostics.some((diagnostic) => /presence\.owner/.test(diagnostic.message)));
  }
});

test('presence style options are rejected with explicit diagnostics instead of silently dropped', () => {
  for (const [name, body] of [
    [
      'PresenceStyleDeclaration',
      `def.view.presence({ present: open, mode: 'transition', easing: [0.2, 0, 0, 1], closed: { opacity: 0 }, entered: { opacity: 1 } });`,
    ],
    [
      'PresenceStyleConfigure',
      `const presence = def.view.presence({ present: open, mode: 'transition' });
       const apply = def.action('apply', () => {
         presence.configure({ easing: [0.2, 0, 0, 1], closed: { opacity: 0 }, entered: { opacity: 1 } });
       });
       def.expose.action('apply', apply);`,
    ],
  ]) {
    const result = produce(
      `import { definePrototype } from '@proto.ui/core/authoring';
       export default definePrototype({
         name: 'presence-style-subject',
         setup(def) {
           const open = def.state.define<boolean>('open', { initialize: () => false });
           ${body}
           return (r) => r.el('div', {}, [r.slot()]);
         },
       });`,
      name
    );
    assert.equal(result.status, 'unavailable', JSON.stringify(result.diagnostics));
    assert.ok(
      result.diagnostics.some(
        (diagnostic) =>
          diagnostic.code === 'PUI_UNKNOWN_OPTION' ||
          /Invalid presence\.configure option/.test(diagnostic.message)
      ),
      JSON.stringify(result.diagnostics)
    );
  }
});

test('presence handle calls during setup are rejected with source-bound diagnostics', () => {
  const cases = [
    ['SetupConfigureDuration', `presence.configure({ duration: 30 });`, 'presence.configure'],
    ['SetupConfigureInterrupt', `presence.configure({ interrupt: 'wait' });`, 'presence.configure'],
    ['SetupInterrupt', `presence.interrupt('immediate');`, 'presence.interrupt'],
    ['SetupSetPresent', `presence.setPresent(true);`, 'presence.setPresent'],
    ['SetupControlsEnter', `presence.controls.enter();`, 'presence.controls.enter'],
    ['SetupControlsLeave', `presence.controls.leave();`, 'presence.controls.leave'],
    ['SetupControlsComplete', `presence.controls.complete();`, 'presence.controls.complete'],
    [
      'SetupOwnerOnCompletionRequest',
      `const owner = presence.owner();\nowner.onCompletionRequest(() => undefined);`,
      'owner.onCompletionRequest',
    ],
    [
      'SetupOwnerPublish',
      `const owner = presence.owner();\nowner.publish({ revision: 1, phase: 'entering', attempt: { ownerEpoch: 1, phaseAttempt: 1 }, completion: 'timer', durationMs: 10, timeoutMs: null });`,
      'owner.publish',
    ],
    [
      'SetupOwnerSettle',
      `const owner = presence.owner();\nowner.settle('finished');`,
      'owner.settle',
    ],
    [
      'SetupOwnerIsCurrent',
      `const owner = presence.owner();\nowner.isCurrent({ outcome: 'finished' });`,
      'owner.isCurrent',
    ],
  ];
  for (const [name, call, label] of cases) {
    const source = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'presence-setup-subject',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => false });
    const presence = def.view.presence({ present: open, mode: 'transition', duration: 120 });
    ${call}
    return (r) => r.el('div', {}, [r.slot()]);
  },
});`;
    const result = produce(source, name);
    assert.equal(result.status, 'unavailable', JSON.stringify(result.diagnostics));
    const diagnostic = result.diagnostics.find(
      (item) =>
        item.code === 'PUI_CAPABILITY_INPUT' &&
        item.message.includes(label) &&
        item.message.includes('during setup')
    );
    assert.ok(diagnostic, JSON.stringify(result.diagnostics));
    assert.ok(diagnostic.location, JSON.stringify(diagnostic));
    assert.equal(
      diagnostic.location.file,
      path.join(import.meta.dirname, `__cprhandle_${name}.proto.ts`)
    );
    assert.match(
      source.split('\n')[diagnostic.location.line - 1],
      new RegExp(label.replace('.', '\\.'))
    );
    assert.ok(diagnostic.location.column > 0 && diagnostic.location.length > 0);
  }
});

test('setup presence.configure rejects unsupported options with property locations', () => {
  for (const [name, option] of [
    ['SetupConfigureEasing', 'easing: [0.2, 0, 0, 1]'],
    ['SetupConfigureClosed', 'closed: { opacity: 0 }'],
    ['SetupConfigureEntered', 'entered: { opacity: 1 }'],
  ]) {
    const source = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'presence-setup-style-subject',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => false });
    const presence = def.view.presence({ present: open, mode: 'transition' });
    presence.configure({ duration: 30, ${option} });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});`;
    const result = produce(source, name);
    assert.equal(result.status, 'unavailable', JSON.stringify(result.diagnostics));
    const key = option.split(':')[0];
    const diagnostic = result.diagnostics.find(
      (item) =>
        item.code === 'PUI_UNKNOWN_OPTION' &&
        new RegExp(`Invalid presence\\.configure option ${key}`).test(item.message)
    );
    assert.ok(diagnostic, JSON.stringify(result.diagnostics));
    assert.ok(diagnostic.location, JSON.stringify(diagnostic));
    assert.match(source.split('\n')[diagnostic.location.line - 1], new RegExp(key));
  }
});

test('expose.value is rejected on component targets and ignored for hook-local values', () => {
  const portable = produce(
    `import { definePrototype } from '@proto.ui/core/authoring';
     export default definePrototype({
       name: 'expose-portable',
       setup(def) {
         def.expose.value('version', { major: 1, label: 'ok' });
         return (r) => r.slot();
       },
     });`,
    'ExposePortable'
  );
  assert.equal(portable.status, 'unavailable');
  assert.ok(
    portable.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === 'PUI_EXPOSE_HANDLE' &&
        /expose\.value "version" is not supported on component targets/.test(diagnostic.message) &&
        diagnostic.location
    ),
    JSON.stringify(portable.diagnostics)
  );

  const hook = produce(
    `import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
     const useThing = defineAsHook({
       name: 'expose-hook',
       setup(def) {
         def.expose.value('controls', { enter: () => undefined });
       },
     });
     export default definePrototype({
       name: 'expose-hook-subject',
       setup() {
         useThing();
         return (r) => r.slot();
       },
     });`,
    'ExposeHook'
  );
  assert.equal(hook.status, 'produced', JSON.stringify(hook.diagnostics));
});
