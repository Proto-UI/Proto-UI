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
  const entry = path.join(import.meta.dirname, `__viewhandle_${publicName}.proto.ts`);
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

test('a contact basis handle follows its input and cannot be silently dropped', () => {
  const source = `
    import { definePrototype, type AxisSample } from '@proto.ui/core/authoring';
    export default definePrototype({
      name: 'gesture',
      setup(def) {
        const props = def.props.define({
          basis: { type: 'enum', options: ['preserve-start', 'cancel-on-extent-change'], default: 'preserve-start' },
        });
        def.view.axis({ mode: 'horizontal', contactBasis: props.basis,
          onSample: def.action<[AxisSample], void>('drag', () => {}) });
        return view => view.el('div');
      },
    });`;
  const result = produce(source, 'Gesture');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  const axis = ir.capabilities.find((cap) => cap.kind === 'axis');
  assert.ok(axis.inputs.some((input) => input.name === 'contactBasis'));
  assert.match(emitReact(ir), /contactBasis:/);
  assert.match(emitGpui(ir), /contact_basis: Some\(p::view_axis::AxisContactBasis::named\(/);
  assert.throws(() => emitFlutter(ir), /contactBasis/);
  axis.policies = { contactBasis: 'preserve-start' };
  assert.throws(() => emitReact(ir), /both static and dynamic contactBasis/);
});

const VIEW_HANDLES_SOURCE = `
import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';

const family = createAnatomyFamily('view-handles', {
  roles: { root: {}, trigger: {}, panel: {} },
});

export default definePrototype({
  name: 'view-handles-subject',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => false });
    def.anatomy.claim(family, { role: 'root' });
    const overlay = def.view.overlay({
      open,
      portal: true,
      family,
      trigger: 'trigger',
      anchor: 'trigger',
    });
    const scope = def.view.focusScope({
      entry: 'first',
      restore: 'trigger',
      trap: true,
      loop: true,
      reason: 'keyboard',
    });
    const apply = def.action('apply', () => {
      overlay.openOverlay('programmatic');
      overlay.close('escape');
      overlay.toggle('trigger.press');
      const isOpen = overlay.isOpen();
      scope.activate({ reason: 'keyboard', preventScroll: true, entry: 'configured' });
      scope.deactivate({ reason: 'pointer' });
      const isActive = scope.isActive();
      scope.configure({
        trap: false,
        loop: true,
        entry: 'manual',
        restore: 'none',
        reason: 'programmatic',
      });
      scope.focusFirst();
      scope.focusLast();
      scope.focusNext();
      scope.focusPrev();
      scope.focusSelected();
      if (isOpen && isActive) return;
    });
    def.expose.action('apply', apply);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`;

const OVERLAY_ONLY_SOURCE = `
import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'overlay-handle-native',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => false });
    const overlay = def.view.overlay({ open });
    const apply = def.action('apply', () => {
      overlay.openOverlay('programmatic');
      overlay.toggle('trigger.press');
      const isOpen = overlay.isOpen();
      if (isOpen) overlay.close('escape');
    });
    def.expose.action('apply', apply);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`;

const TASK_HANDLES_SOURCE = `
import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'task-view-handles',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => true });
    const overlay = def.view.overlay({ open });
    const scope = def.view.focusScope({ entry: 'first', trap: true, loop: true });
    const work = def.task('work', { policy: 'latest' }, async () => {
      overlay.close('task');
      scope.deactivate({ reason: 'programmatic' });
    });
    const run = def.action('run', (run) => run.start(work));
    def.expose.action('run', run);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`;

const FOCUS_SCOPE_ONLY_SOURCE = `
import { definePrototype } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'focus-scope-only',
  setup(def) {
    const scope = def.view.focusScope({
      entry: 'first',
      restore: 'previous',
      trap: true,
      loop: true,
      reason: 'keyboard',
    });
    const apply = def.action('apply', () => {
      scope.activate({ entry: 'configured', reason: 'keyboard' });
      const active = scope.isActive();
      scope.focusNext();
      if (active) scope.deactivate({ reason: 'pointer' });
    });
    def.expose.action('apply', apply);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
`;

function collectBehavior(ir, name) {
  return ir.behaviors.find(
    (behavior) => behavior.phase === 'action' && behavior.binding.name === name
  );
}

function collectOps(body, out = { calls: [], capOps: [] }) {
  const visitExpr = (expr) => {
    if (!expr || typeof expr !== 'object') return;
    if (expr.kind === 'capOp') out.capOps.push(`${expr.cap}.${expr.op}`);
    if (expr.kind === 'call') out.calls.push(expr);
    for (const value of Object.values(expr)) {
      if (Array.isArray(value)) value.forEach(visitExpr);
      else if (value && typeof value === 'object') visitExpr(value);
    }
  };
  for (const stmt of body) {
    if (stmt.kind === 'call') out.calls.push(stmt);
    for (const value of Object.values(stmt)) {
      if (Array.isArray(value)) value.forEach(visitExpr);
      else if (value && typeof value === 'object') visitExpr(value);
    }
  }
  return out;
}

test('overlay and focusScope handles lower to capability calls and emit OverlaySurface methods', () => {
  const result = produce(VIEW_HANDLES_SOURCE, 'ViewHandlesSubject');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  assert.ok(ir.capabilities.some((cap) => cap.kind === 'overlay'));
  assert.ok(ir.capabilities.some((cap) => cap.kind === 'focusScope'));
  const apply = collectBehavior(ir, 'apply');
  assert.ok(apply);
  const { calls, capOps } = collectOps(apply.body);
  assert.deepEqual(
    calls.filter((call) => call.effect === 'cap').map((call) => call.fn),
    [
      'overlay.openOverlay',
      'overlay.close',
      'overlay.toggle',
      'focusScope.activate',
      'focusScope.deactivate',
      'focusScope.configure',
      'focusScope.focusFirst',
      'focusScope.focusLast',
      'focusScope.focusNext',
      'focusScope.focusPrev',
      'focusScope.focusSelected',
    ]
  );
  assert.deepEqual(new Set(capOps), new Set(['overlay.isOpen', 'focusScope.isActive']));

  const react = emitReact(ir);
  assert.match(react, /\$overlay\.openOverlay\("programmatic"\)/);
  assert.match(react, /\$overlay\.closeOverlay\("escape"\)/);
  assert.match(react, /\$overlay\.toggleOverlay\("trigger\.press"\)/);
  assert.match(react, /\$overlay\.isOpen\(\)/);
  assert.match(react, /\$overlay\.activateScope\(/);
  assert.match(react, /\$overlay\.deactivateScope\(/);
  assert.match(react, /\$overlay\.configureScope\(/);
  assert.match(react, /\$overlay\.focusScopeFirst\(\)/);
  assert.match(react, /\$overlay\.focusScopeLast\(\)/);
  assert.match(react, /\$overlay\.focusScopeNext\(\)/);
  assert.match(react, /\$overlay\.focusScopePrev\(\)/);
  assert.match(react, /\$overlay\.focusScopeSelected\(\)/);
});

test('a standalone focusScope lowers to OverlaySurface without an overlay', () => {
  const result = produce(FOCUS_SCOPE_ONLY_SOURCE, 'FocusScopeOnly');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const ir = result.component;
  assert.ok(!ir.capabilities.some((cap) => cap.kind === 'overlay'));
  assert.ok(ir.capabilities.some((cap) => cap.kind === 'focusScope'));

  const react = emitReact(ir);
  assert.match(react, /new OverlaySurface\(\)/);
  assert.match(react, /\$overlay\.attachStandalone\(/);
  assert.match(react, /scopeOnly: true/);
  assert.match(react, /\$overlay\.activateScope\(/);
  assert.match(react, /\$overlay\.isScopeActive\(\)/);
  assert.match(react, /scopeActive: \$overlay\.isScopeActive\(\)/);
  assert.match(react, /\$overlay\.focusScopeNext\(\)/);
  assert.match(react, /\$overlay\.deactivateScope\(/);
});

test('tasks can call overlay and focusScope handles before the surface declaration', () => {
  const result = produce(TASK_HANDLES_SOURCE, 'TaskViewHandles');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const react = emitReact(result.component);
  assert.match(react, /\$overlay\.closeOverlay\("task"\)/);
  assert.match(react, /\$overlay\.deactivateScope\(/);
  assert.match(react, /\$refresh\(\)/);
});

test('GPUI and Flutter reject overlay handle operations with explicit diagnostics', () => {
  const result = produce(OVERLAY_ONLY_SOURCE, 'OverlayHandleNative');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.throws(
    () => emitGpui(result.component),
    (error) =>
      /GPUI does not (?:implement|support)[^\n]*overlay\.(openOverlay|toggle|isOpen|close)/.test(
        error.message
      )
  );
  assert.throws(
    () => emitFlutter(result.component),
    (error) =>
      /(?:Flutter does not (?:implement|support)|Unsupported Flutter)[^\n]*overlay\.(openOverlay|toggle|isOpen|close)/.test(
        error.message
      )
  );
});

test('overlay and focusScope handle calls during setup are rejected with source diagnostics', () => {
  for (const [name, body, label] of [
    ['OverlaySetupOpen', `overlay.openOverlay('programmatic');`, 'overlay.openOverlay'],
    ['OverlaySetupClose', `overlay.close('escape');`, 'overlay.close'],
    ['OverlaySetupToggle', `overlay.toggle();`, 'overlay.toggle'],
    ['OverlaySetupIsOpen', `overlay.isOpen();`, 'overlay.isOpen'],
    ['ScopeSetupActivate', `scope.activate();`, 'focusScope.activate'],
    ['ScopeSetupDeactivate', `scope.deactivate();`, 'focusScope.deactivate'],
    ['ScopeSetupIsActive', `scope.isActive();`, 'focusScope.isActive'],
    ['ScopeSetupConfigure', `scope.configure({ trap: true });`, 'focusScope.configure'],
    ['ScopeSetupFocusFirst', `scope.focusFirst();`, 'focusScope.focusFirst'],
    ['ScopeSetupFocusLast', `scope.focusLast();`, 'focusScope.focusLast'],
    ['ScopeSetupFocusNext', `scope.focusNext();`, 'focusScope.focusNext'],
    ['ScopeSetupFocusPrev', `scope.focusPrev();`, 'focusScope.focusPrev'],
    ['ScopeSetupFocusSelected', `scope.focusSelected();`, 'focusScope.focusSelected'],
  ]) {
    const source = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'view-handle-setup-subject',
  setup(def) {
    const open = def.state.define<boolean>('open', { initialize: () => false });
    const overlay = def.view.overlay({ open });
    const scope = def.view.focusScope({ entry: 'first', restore: 'trigger', trap: true, loop: true });
    ${body}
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
  }
});
