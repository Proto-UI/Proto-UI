// Native GPUI Rust lowering: local and global pointer connections and local key connections
// bind GPUI listeners with PointerFacts payloads, response deadlines, and disabled re-reads,
// while invalid hover response connections fail closed at admission.
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeComponent } from '../src/middle.ts';
import { supportsRustModule } from '../src/emit/rust-local.ts';
import { emitGpui } from '../src/targets/gpui.ts';

const source = { file: 'gpui-native-pointer.proto.ts', start: 0, end: 1 };
const bind = (id, type, name = id) => ({ id, name, type, source });
const text = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const prop = (id) => ({ kind: 'prop', id });
const state = (id) => ({ kind: 'state', id });
const ref = (id) => ({ kind: 'ref', id });
const field = (value, name) => ({ kind: 'field', value, field: name });
const behavior = (id, type, phase, dependencies, body, params = []) => ({
  binding: bind(id, type),
  phase,
  dependencies,
  body,
  params,
});
const set = (target, value) => ({ kind: 'set', target, value, source });

function pointerPanel() {
  const last = bind('last', 'text');
  const facts = bind('facts', 'data:0');
  const action = (id, label, params = []) =>
    behavior(id, 'unit', 'action', [last.id], [set(last.id, text(label))], params);
  return {
    rootSurface: {
      resolution: { kind: 'host' },
      layout: {
        kind: 'explicit',
        targets: {
          react: 'block',
          vue3: 'block',
          vue2: 'block',
          'web-components': 'block',
          gpui: 'box',
          flutter: 'box',
        },
      },
      source,
    },
    version: 6,
    id: 'pointer-panel',
    name: 'PointerPanel',
    source,
    props: [
      {
        ...bind('blocked', 'bool'),
        default: { kind: 'bool', value: false },
      },
    ],
    consumes: [],
    provides: [],
    fields: [{ kind: 'state', binding: last, init: 'initLast' }],
    signals: [],
    actions: [],
    connections: [
      { event: 'pointer.down', payload: 'data:0', fn: 'down', source },
      {
        event: 'pointer.move',
        payload: 'data:0',
        fn: 'track',
        response: { kind: 'prevent-default', when: 'releaseEligible' },
        source,
      },
      { event: 'pointer.move', payload: 'data:0', fn: 'secondMove', source },
      { event: 'pointer.up', fn: 'up', source },
      { event: 'pointer.enter', payload: 'data:0', fn: 'enter', source },
      { event: 'pointer.leave', payload: 'data:0', fn: 'leave', source },
    ],
    types: [
      {
        kind: 'record',
        fields: [
          { name: 'pointerButtons', type: 'text', source },
          { name: 'pointerType', type: 'text', source },
        ],
        source,
      },
    ],
    capabilities: [
      { kind: 'accessible', inputs: [{ name: 'disabled', fn: 'locked', source }], source },
    ],
    tasks: [],
    created: [],
    externs: [],
    keys: [],
    components: [],
    behaviors: [
      behavior('initLast', 'text', 'init', [], [{ kind: 'return', value: text('idle'), source }]),
      behavior(
        'label',
        'text',
        'pure',
        [last.id],
        [{ kind: 'return', value: state(last.id), source }]
      ),
      behavior(
        'locked',
        'bool',
        'pure',
        ['blocked'],
        [{ kind: 'return', value: prop('blocked'), source }]
      ),
      behavior(
        'releaseEligible',
        'bool',
        'pure',
        ['blocked'],
        [
          {
            kind: 'return',
            value: {
              kind: 'bin',
              op: 'and',
              left: { kind: 'unary', op: 'not', value: prop('blocked') },
              right: {
                kind: 'bin',
                op: 'eq',
                operandType: 'text',
                left: field(ref(facts.id), 'pointerButtons'),
                right: text('none'),
              },
            },
            source,
          },
        ],
        [facts]
      ),
      action('down', 'down', [facts]),
      action('track', 'move', [facts]),
      action('secondMove', 'second', [facts]),
      action('up', 'up'),
      action('enter', 'enter', [facts]),
      action('leave', 'leave', [facts]),
    ],
    projections: [],
    view: {
      kind: 'element',
      tag: 'div',
      source,
      disabled: 'locked',
      children: [{ kind: 'text', value: 'label', source }],
    },
  };
}

test('local pointer connections lower natively with payloads, deadlines and disabled guards', () => {
  const ir = pointerPanel();
  assert.equal(supportsRustModule(analyzeComponent(ir, 'gpui')), true);
  const rust = emitGpui(ir);
  assert.ok(rust.startsWith('#[allow(\n'), 'the pointer program prints natively');
  for (const method of ['on_any_mouse_down', 'on_mouse_move', 'on_any_mouse_up'])
    assert.ok(rust.includes(method), `missing ${method}`);
  assert.match(rust, /\.interactivity\(\)\s*\.on_any_mouse_up/);
  assert.ok(rust.includes('p::input_boundary::pointer_boundary('));
  assert.ok(rust.includes('if !disabled'));
  assert.ok(
    rust.includes('if view.props.blocked'),
    'each pointer listener re-reads the disabled value from its delivered view'
  );

  // A disabled template child cannot disable the separate Root pointer listeners.
  const childOnly = structuredClone(ir);
  childOnly.capabilities = [];
  assert.doesNotMatch(emitGpui(childOnly), /if view\.props\.blocked/);

  // Payload fields are mapped by name, not declaration order: the record declares
  // pointerButtons before pointerType.
  assert.match(rust, /pointerButtons:\s*String::from\("active"\)/);
  assert.match(rust, /pointerType:\s*String::from\("mouse"\)/);
  assert.match(rust, /pointerButtons:\s*String::from\(\s*if ev\.pressed_button\.is_some\(\)/);
  assert.match(rust, /pointerButtons:\s*String::from\(ev\.buttons\)/);
  assert.match(rust, /pointerType:\s*String::from\("unknown"\)/);
  assert.ok(rust.includes('ev.entered'));

  const moveStart = rust.indexOf('on_mouse_move');
  const upStart = rust.indexOf('on_any_mouse_up', moveStart);
  assert.ok(moveStart >= 0 && upStart > moveStart);
  const move = rust.slice(moveStart, upStart);
  const input = move.indexOf('let input_0');
  const deadline = move.indexOf('window.prevent_default()');
  const dispatch = move.indexOf('p::dispatch_action');
  assert.ok(
    input >= 0 && deadline > input && dispatch > deadline,
    'move payload is sampled, then the predicate deadline is decided, then actions run'
  );
  assert.ok(move.includes('&input_0'), 'the response predicate receives the sampled payload');
  assert.ok(move.indexOf('input_0', dispatch) > dispatch);
  assert.ok(move.indexOf('let input_1') > input && move.indexOf('let input_1') < dispatch);
  assert.ok(move.indexOf('input_1', dispatch) > dispatch);
  assert.equal(move.match(/p::dispatch_action/g)?.length, 2);
});

test('global pointer and local key connections lower natively while invalid hover responses fail closed', () => {
  const global = pointerPanel();
  global.connections[0] = { ...global.connections[0], scope: 'global' };
  assert.equal(supportsRustModule(analyzeComponent(global, 'gpui')), true);
  const globalRust = emitGpui(global);
  assert.ok(globalRust.startsWith('#[allow(\n'), 'global pointer input lowers natively');
  assert.ok(globalRust.includes('global_pointer_input'));

  const keyed = pointerPanel();
  keyed.connections[0] = { event: 'key.down', fn: 'up', source };
  assert.equal(supportsRustModule(analyzeComponent(keyed, 'gpui')), true);
  const keyedRust = emitGpui(keyed);
  assert.ok(keyedRust.startsWith('#[allow(\n'), 'key.down lowers natively');
  assert.ok(keyedRust.includes('on_key_down'));

  const hover = pointerPanel();
  hover.connections[4] = {
    ...hover.connections[4],
    response: { kind: 'prevent-default', when: 'releaseEligible' },
  };
  assert.throws(
    () => emitGpui(hover),
    (error) => error?.code === 'host-lowering' && /hover transitions/.test(error.message)
  );
});
