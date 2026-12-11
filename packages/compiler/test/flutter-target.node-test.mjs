import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCompileCli } from '../src/compile-cli.mjs';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitFlutter } from '../src/targets/flutter.ts';
import {
  authoredContextSource,
  authoredControlledSwitchSource,
  authoredCreatedSource,
  authoredFlutterCompositeSource,
  authoredKeyedTaskSource,
  authoredSource,
  authoredSyncRetirementSource,
  authoredTaskPolicySource,
} from './fixtures/authoring-source.mjs';

const { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } = fsPromises;
const span = { file: 'packages/compiler/test/flutter-target.node-test.mjs', start: 0, end: 0 };

const bind = (id, type, name = id) => ({ id, name, type, source: span });
const litText = (value) => ({ kind: 'lit', value: { kind: 'text', value } });
const litBool = (value) => ({ kind: 'lit', value: { kind: 'bool', value } });
const litNum = (bits) => ({ kind: 'lit', value: { kind: 'number', bits } });
const litTokens = (...values) => ({ kind: 'lit', value: { kind: 'tokens', values } });
const beh = (id, type, phase, dependencies, body, params = []) => ({
  binding: bind(id, type),
  phase,
  params,
  body,
  dependencies,
});
const ret = (value) =>
  value ? { kind: 'return', value, source: span } : { kind: 'return', source: span };
const set = (target, value) => ({ kind: 'set', target, value, source: span });
const emitSig = (target, value) => ({ kind: 'emit', target, value, source: span });
const readBeh = (id, type, deps, value, phase = 'pure') => beh(id, type, phase, deps, [ret(value)]);

const ZERO = litNum('0000000000000000');
const ONE = litNum('3ff0000000000000');
const TWO = litNum('4000000000000000');

const withFlutterTarget = (ir) => ({
  ...ir,
  externs: ir.externs.map((ext) =>
    ext.intrinsic || ext.targets.includes('flutter')
      ? ext
      : { ...ext, targets: [...ext.targets, 'flutter'] }
  ),
});

const testBindings = {
  'fixture.load-keyed-item': { import: 'test_externs.dart', name: 'loadKeyedItem' },
  'authoring.load-tab': { import: 'test_externs.dart', name: 'loadTab' },
};

const badge = () => authoredSource('readonly-badge.proto.ts.txt', 'TransportBadge').component;
const controlledSwitch = () => authoredControlledSwitchSource().component;
const controlledToggle = () =>
  authoredSource('controlled-toggle.proto.ts.txt', 'ControlledToggle').component;
const compositeProbe = () => authoredFlutterCompositeSource().component;
const nestedTaggedProbe = () =>
  produceFixture(
    './fixtures/authoring-flutter-composite/nested-tagged.proto.ts.txt',
    'NestedTaggedProbe'
  );
const levelOwner = () => authoredContextSource().component;
const syncTree = () => authoredSyncRetirementSource().component;
const synchronousCreated = () => authoredCreatedSource().component;
const policyReader = () => withFlutterTarget(authoredTaskPolicySource().component);
const keyedTaskOwner = () => withFlutterTarget(authoredKeyedTaskSource().component);
const asyncTabsOwner = () =>
  withFlutterTarget(
    authoredSource('context-owned-async-tabs.proto.ts.txt', 'AsyncTabsOwner').component
  );

function produceFixture(relPath, exportName) {
  const abs = path.resolve(new URL(relPath, import.meta.url).pathname);
  const program = createProtoProgram({ rootNames: [abs], currentDirectory: process.cwd() });
  const result = produceComponentIR(program, { fileName: abs, exportName, publicName: exportName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function settledLedgerV6() {
  const counted = set('count', {
    kind: 'bin',
    op: 'add',
    left: { kind: 'call', fn: 'currentCount', args: [] },
    right: ONE,
  });
  return {
    version: 6,
    id: 'settled-ledger',
    name: 'Ledger',
    source: span,
    types: [],
    keys: [],
    externs: [],
    components: [],
    consumes: [],
    provides: [],
    capabilities: [],
    tasks: [],
    created: [],
    props: [
      bind('allowed', 'text'),
      bind('next', 'text'),
      bind('locked', 'bool'),
      bind('initial', 'text'),
    ],
    fields: [
      { kind: 'state', binding: bind('value', 'text'), init: 'initialValue' },
      { kind: 'state', binding: bind('count', 'number'), init: 'zero' },
      { kind: 'state', binding: bind('shadow', 'text'), init: 'emptyShadow' },
      { kind: 'state', binding: bind('tone', 'tokens'), init: 'idleTone' },
    ],
    signals: [bind('changed', 'text')],
    projections: [
      { name: 'value', fn: 'currentValue' },
      { name: 'count', fn: 'currentCount' },
    ],
    actions: [
      { name: 'apply', fn: 'apply' },
      { name: 'bump', fn: 'bump' },
      { name: 'guarded', fn: 'guarded' },
    ],
    behaviors: [
      readBeh('initialValue', 'text', ['initial'], { kind: 'prop', id: 'initial' }, 'init'),
      readBeh('zero', 'number', [], ZERO, 'init'),
      readBeh('emptyShadow', 'text', [], litText(''), 'init'),
      readBeh('idleTone', 'tokens', [], litTokens('ledger', 'ledger-idle'), 'init'),
      readBeh('currentValue', 'text', ['value'], { kind: 'state', id: 'value' }),
      readBeh('currentCount', 'number', ['count'], { kind: 'state', id: 'count' }),
      readBeh('currentTone', 'tokens', ['tone'], { kind: 'state', id: 'tone' }),
      readBeh('isLocked', 'bool', ['locked'], { kind: 'prop', id: 'locked' }),
      beh(
        'apply',
        'unit',
        'action',
        ['next', 'allowed', 'value', 'count'],
        [
          set('value', { kind: 'prop', id: 'next' }),
          counted,
          {
            kind: 'if',
            test: {
              kind: 'bin',
              op: 'eq',
              left: { kind: 'prop', id: 'next' },
              right: { kind: 'prop', id: 'allowed' },
              operandType: 'text',
            },
            then: [emitSig('changed', { kind: 'call', fn: 'currentValue', args: [] })],
            else: [{ kind: 'fail', reason: 'not-allowed', source: span }],
            source: span,
          },
        ]
      ),
      beh(
        'note',
        'unit',
        'action',
        ['count'],
        [set('shadow', { kind: 'ref', id: 'noted' }), counted],
        [bind('noted', 'text')]
      ),
      beh(
        'bump',
        'unit',
        'action',
        ['next', 'count', 'shadow'],
        [
          {
            kind: 'call',
            fn: 'note',
            effect: 'invoke',
            args: [{ kind: 'prop', id: 'next' }],
            source: span,
          },
          emitSig('changed', { kind: 'state', id: 'shadow' }),
        ]
      ),
      beh(
        'guarded',
        'unit',
        'action',
        ['locked', 'next'],
        [
          {
            kind: 'if',
            test: { kind: 'call', fn: 'isLocked', args: [] },
            then: [ret()],
            else: [
              set('value', { kind: 'prop', id: 'next' }),
              emitSig('changed', { kind: 'prop', id: 'next' }),
            ],
            source: span,
          },
        ]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'button',
      style: 'currentTone',
      disabled: 'isLocked',
      activate: 'guarded',
      children: [{ kind: 'text', value: 'currentValue', source: span }],
      source: span,
    },
  };
}

function statelessRecordSummaryV6() {
  return {
    version: 6,
    id: 'stateless-record-summary',
    name: 'StatelessRecordSummary',
    source: span,
    types: [
      { kind: 'record', fields: [{ name: 'label', type: 'text', source: span }], source: span },
      { kind: 'presence', value: 'data:0', source: span },
    ],
    keys: [],
    externs: [],
    components: [],
    props: [bind('entry', 'data:1')],
    consumes: [],
    provides: [],
    fields: [],
    signals: [],
    capabilities: [],
    tasks: [],
    created: [],
    projections: [{ name: 'entry', fn: 'readEntry' }],
    actions: [],
    behaviors: [
      readBeh('readEntry', 'data:1', ['entry'], { kind: 'prop', id: 'entry' }),
      beh(
        'renderLabel',
        'text',
        'pure',
        ['entry'],
        [
          {
            kind: 'match',
            mode: 'presence',
            value: { kind: 'prop', id: 'entry' },
            cases: [
              {
                tag: 'present',
                binding: bind('payload', 'data:0'),
                body: [
                  ret({ kind: 'field', value: { kind: 'ref', id: 'payload' }, field: 'label' }),
                ],
              },
              { tag: 'omitted', body: [ret(litText('none'))] },
            ],
            source: span,
          },
        ]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'renderLabel', source: span }],
      source: span,
    },
  };
}

function remainderProbe() {
  return {
    ...statelessRecordSummaryV6(),
    id: 'remainder-probe',
    name: 'RemainderProbe',
    types: [],
    props: [bind('left', 'number'), bind('right', 'number')],
    projections: [{ name: 'value', fn: 'readValue' }],
    behaviors: [
      readBeh('readValue', 'number', ['left', 'right'], {
        kind: 'bin',
        op: 'mod',
        left: { kind: 'prop', id: 'left' },
        right: { kind: 'prop', id: 'right' },
      }),
    ],
    view: { kind: 'element', tag: 'span', children: [], source: span },
  };
}

function resumedFailureV6({ externType = 'text', targets = ['flutter'] } = {}) {
  return {
    version: 6,
    id: 'failure-reader',
    name: 'FailureReader',
    source: span,
    types: [],
    keys: [
      {
        binding: bind('expectedKey', 'text'),
        debugName: 'expected-doc',
        exportName: 'EXPECTED_DOCUMENT',
      },
    ],
    externs: [
      {
        binding: bind('loadItem', externType),
        name: 'fixture.load-keyed-item',
        params: [bind('req', 'text')],
        effect: 'after-state-commit',
        lifetime: 'task',
        async: true,
        targets,
      },
    ],
    components: [],
    props: [],
    consumes: [{ key: 'expectedKey', binding: bind('expectedDoc', 'text') }],
    provides: [],
    fields: [{ kind: 'state', binding: bind('stage', 'text'), init: 'initStage' }],
    signals: [],
    capabilities: [],
    tasks: [{ fn: 'runLoad', policy: 'serial', source: span }],
    created: [],
    unmounted: ['cleanup'],
    projections: [{ name: 'stage', fn: 'readStage' }],
    actions: [{ name: 'begin', fn: 'beginLoad' }],
    behaviors: [
      readBeh('initStage', 'text', [], litText('idle'), 'init'),
      readBeh('readStage', 'text', ['stage'], { kind: 'state', id: 'stage' }),
      beh('cleanup', 'unit', 'action', [], [set('stage', litText('closed'))]),
      beh(
        'beginLoad',
        'unit',
        'action',
        [],
        [
          {
            kind: 'call',
            fn: 'runLoad',
            effect: 'start',
            args: [{ kind: 'ref', id: 'id' }],
            source: span,
          },
        ],
        [bind('id', 'text')]
      ),
      beh(
        'runLoad',
        'unit',
        'task',
        ['expectedDoc'],
        [
          set('stage', {
            kind: 'bin',
            op: 'concat',
            left: litText('checking@'),
            right: { kind: 'context', id: 'expectedDoc' },
          }),
          {
            kind: 'await',
            extern: 'loadItem',
            args: [{ kind: 'ref', id: 'reqId' }],
            ...(externType === 'unit' ? {} : { binding: bind('loaded', externType) }),
            source: span,
          },
          ...(externType === 'unit'
            ? [set('stage', litText('done'))]
            : [
                {
                  kind: 'if',
                  test: {
                    kind: 'bin',
                    op: 'eq',
                    left: { kind: 'ref', id: 'loaded' },
                    right: { kind: 'context', id: 'expectedDoc' },
                    operandType: 'text',
                  },
                  then: [set('stage', { kind: 'ref', id: 'loaded' })],
                  else: [{ kind: 'fail', reason: 'document-changed', source: span }],
                  source: span,
                },
              ]),
        ],
        [bind('reqId', 'text')]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'readStage', source: span }],
      source: span,
    },
  };
}

function capabilityMatrixV6() {
  return {
    version: 6,
    id: 'capability-matrix',
    name: 'CapabilityMatrix',
    source: span,
    types: [
      { kind: 'presence', value: 'text', source: span },
      {
        kind: 'record',
        fields: [
          { name: 'type', type: 'text', source: span },
          { name: 'value', type: 'text', source: span },
          { name: 'composing', type: 'bool', source: span },
          { name: 'data', type: 'data:0', source: span },
          { name: 'inputType', type: 'data:0', source: span },
        ],
        source: span,
      },
      {
        kind: 'record',
        fields: [
          { name: 'pointerType', type: 'text', source: span },
          { name: 'pointerButtons', type: 'text', source: span },
        ],
        source: span,
      },
      {
        kind: 'record',
        fields: [
          { name: 'key', type: 'text', source: span },
          { name: 'code', type: 'text', source: span },
          { name: 'repeat', type: 'bool', source: span },
          { name: 'altKey', type: 'bool', source: span },
          { name: 'ctrlKey', type: 'bool', source: span },
          { name: 'metaKey', type: 'bool', source: span },
          { name: 'shiftKey', type: 'bool', source: span },
        ],
        source: span,
      },
    ],
    keys: [],
    externs: [],
    components: [],
    props: [bind('open', 'bool'), bind('disabled', 'bool'), bind('textValue', 'data:0')],
    consumes: [],
    provides: [],
    fields: [{ kind: 'state', binding: bind('lastKey', 'text'), init: 'initKey' }],
    signals: [bind('edited', 'text')],
    controlled: [{ prop: 'textValue', signal: 'edited', local: 'lastKey' }],
    capabilities: [
      { kind: 'overlay', inputs: [{ name: 'open', fn: 'isOpen' }], source: span },
      {
        kind: 'positioning',
        inputs: [
          { name: 'x', fn: 'posX' },
          { name: 'y', fn: 'posY' },
        ],
        source: span,
      },
      {
        kind: 'boundary',
        inputs: [{ name: 'closeOnOutsidePress', fn: 'isOpen' }],
        callback: 'onDismiss',
        source: span,
      },
      { kind: 'focusScope', inputs: [], source: span },
      { kind: 'focus', inputs: [{ name: 'disabled', fn: 'isDisabled' }], source: span },
      {
        kind: 'accessible',
        meta: { role: 'button' },
        inputs: [
          { name: 'name', fn: 'ariaName' },
          { name: 'disabled', fn: 'isDisabled' },
        ],
        callback: 'onActivate',
        source: span,
      },
      { kind: 'geometry', inputs: [{ name: 'revision', fn: 'posX' }], source: span },
      { kind: 'axis', mode: 'horizontal', callback: 'onDismiss', inputs: [], source: span },
      { kind: 'scroll', mode: 'horizontal', inputs: [], source: span },
      {
        kind: 'window',
        inputs: [
          { name: 'keys', fn: 'winKeys' },
          { name: 'itemExtent', fn: 'posX' },
        ],
        source: span,
      },
      {
        kind: 'presence',
        inputs: [
          { name: 'present', fn: 'isOpen' },
          { name: 'duration', fn: 'posY' },
        ],
        source: span,
      },
      { kind: 'material', inputs: [], source: span },
      { kind: 'preferences', inputs: [], source: span },
      {
        kind: 'text-control',
        mode: 'single',
        inputs: [
          { name: 'value', fn: 'getTextVal' },
          { name: 'defaultValue', fn: 'ariaName' },
          { name: 'placeholder', fn: 'ariaName' },
          { name: 'disabled', fn: 'isDisabled' },
          { name: 'maxLength', fn: 'posX' },
        ],
        callback: 'onEdit',
        source: span,
      },
    ],
    connections: [
      { event: 'pointer.down', fn: 'onPointer', payload: 'data:2', source: span },
      { event: 'pointer.enter', fn: 'onPointer', payload: 'data:2', source: span },
      { event: 'key.down', fn: 'onKey', payload: 'data:3', source: span },
    ],
    tasks: [],
    created: [],
    projections: [
      { name: 'reducedMotion', fn: 'readMotion' },
      { name: 'isFocused', fn: 'readFocus' },
      { name: 'lastKey', fn: 'readLastKey' },
    ],
    actions: [],
    behaviors: [
      readBeh('initKey', 'text', [], litText(''), 'init'),
      readBeh('readLastKey', 'text', ['lastKey'], { kind: 'state', id: 'lastKey' }),
      readBeh('isOpen', 'bool', ['open'], { kind: 'prop', id: 'open' }),
      readBeh('isDisabled', 'bool', ['disabled'], { kind: 'prop', id: 'disabled' }),
      readBeh('getTextVal', 'data:0', ['textValue'], { kind: 'prop', id: 'textValue' }),
      readBeh('ariaName', 'text', [], litText('Search')),
      readBeh('posX', 'number', [], TWO),
      readBeh('posY', 'number', [], ONE),
      readBeh('winKeys', 'tokens', [], litTokens('a', 'b')),
      readBeh('readMotion', 'text', [], {
        kind: 'capOp',
        cap: 'preferences',
        op: 'preference.reducedMotion',
        args: [],
        source: span,
      }),
      readBeh('readFocus', 'bool', [], {
        kind: 'capOp',
        cap: 'focus',
        op: 'focused',
        args: [],
        source: span,
      }),
      beh(
        'onDismiss',
        'unit',
        'action',
        [],
        [set('lastKey', { kind: 'ref', id: 'reason' })],
        [bind('reason', 'text')]
      ),
      beh('onActivate', 'unit', 'action', [], [set('lastKey', litText('activated'))]),
      beh(
        'onEdit',
        'unit',
        'action',
        [],
        [emitSig('edited', { kind: 'field', value: { kind: 'ref', id: 'facts' }, field: 'value' })],
        [bind('facts', 'data:1')]
      ),
      beh(
        'onPointer',
        'unit',
        'action',
        [],
        [set('lastKey', { kind: 'field', value: { kind: 'ref', id: 'ev' }, field: 'pointerType' })],
        [bind('ev', 'data:2')]
      ),
      beh(
        'onKey',
        'unit',
        'action',
        [],
        [set('lastKey', { kind: 'field', value: { kind: 'ref', id: 'ev' }, field: 'key' })],
        [bind('ev', 'data:3')]
      ),
    ],
    view: {
      kind: 'element',
      tag: 'div',
      children: [
        { kind: 'element', tag: 'native-control', children: [], source: span },
        { kind: 'slot', source: span },
      ],
      source: span,
    },
  };
}

test('emitFlutter lowers authored widgets, composite data, nominal Context, ChildView, created hooks, and owned tasks', () => {
  // Structured HIR v6 Ledger: batched setState for rendered writes, direct write for non-rendered `_shadow`.
  const ledger = emitFlutter(settledLedgerV6());
  assert.match(ledger, /class Ledger extends StatefulWidget \{/);
  assert.match(ledger, /late final LedgerHandle handle = LedgerHandle\._\(this\);/);
  assert.match(ledger, /class LedgerHandle \{/);
  assert.match(
    ledger,
    /void apply\(\) \{ if \(!_state\.mounted\) throw StateError\('Disposed\.'\); _state\._apply\(\); \}/
  );
  assert.match(
    ledger,
    /setState\(\(\) \{\n\s+_value = widget\.next;\n\s+_count = \(_currentCount\(\) \+ 1\.0\);\n\s+\}\);/
  );
  assert.match(
    ledger,
    /void _bump\(\) \{\n\s+_shadow = widget\.next;\n\s+_count = \(_currentCount\(\) \+ 1\.0\);\n\s+widget\.onChanged\?\.call\(_shadow\);\n\s+\}/
  );
  assert.match(ledger, /throw const ProtoActionFailure\('not-allowed'\);/);
  assert.doesNotMatch(ledger, /ActionDispatch|_pending/);

  // TransportBadge: style function and TokenStyle widget.
  const printedBadge = emitFlutter(badge());
  assert.match(
    printedBadge,
    /List<String> _badgeStyle\(String tone\) \{\n\s+if \(\(tone == 'online'\)\) \{/
  );
  assert.match(
    printedBadge,
    /TokenStyle\(tokens: _style_3\(\), child: Row\(mainAxisSize: MainAxisSize\.min, children: \[TokenStyle\(tokens: _style_2\(\), child: const SizedBox\.shrink\(\)\), Text\(_text\(\)\)\]\)\)/
  );

  // ControlledSwitch and ControlledToggle: fixed-instance guard, press.commit wiring, promoted non-null presence.
  const printedSwitch = emitFlutter(controlledSwitch());
  assert.match(printedSwitch, /final bool\? active;/);
  assert.match(printedSwitch, /final ValueChanged<bool>\? onActiveChange;/);
  assert.match(
    printedSwitch,
    /void initState\(\) \{\n\s+super\.initState\(\);\n\s+_inputs = widget;/
  );
  assert.match(printedSwitch, /void didUpdateWidget\(covariant ControlledSwitch oldWidget\)/);
  assert.match(printedSwitch, /GestureDetector\(behavior: HitTestBehavior\.opaque, onTap:/);
  assert.match(printedSwitch, /Semantics\(button: true/);

  const printedToggle = emitFlutter(controlledToggle());
  assert.match(
    printedToggle,
    /final class ControlledToggleData1 \{\n\s+const ControlledToggleData1\(\{required this\.active\}\);/
  );
  assert.match(printedToggle, /final ValueChanged<ControlledToggleData1>\? onActiveChange;/);
  assert.match(
    printedToggle,
    /_inputs\.onActiveChange\?\.call\(ControlledToggleData1\(active: next\)\);/
  );
  assert.match(printedToggle, /\(\(input != null\) \? input : _localActive\)/);

  // CompositeProbe: unmodifiable tokens, sameTokens, -0.0 hash normalization, sealed classes, exhaustive switches.
  const printedComposite = emitFlutter(compositeProbe());
  assert.match(printedComposite, /: tokens = List<String>\.unmodifiable\(tokens\);/);
  assert.match(printedComposite, /sameTokens\(tokens, other\.tokens\)/);
  assert.match(printedComposite, /\(score == 0\.0 \? 0\.0 : score\)/);
  assert.match(
    printedComposite,
    /sealed class CompositeProbeData\d+ \{ const CompositeProbeData\d+\(\); String get status; \}/
  );
  assert.doesNotMatch(printedComposite, /\bdefault:/);
  const printedNested = emitFlutter(nestedTaggedProbe());
  assert.match(printedNested, /snapshot\.outcome as NestedTaggedProbeData\d+_ok/);
  assert.match(printedNested, /current as NestedTaggedProbeData\d+_err/);
  assert.match(printedNested, /current as NestedTaggedProbeData\d+_ok/);
  assert.match(printedNested, /current\.kind == 'missing'/);

  // Stateless Presence<Record> omits proto_support.dart completely.
  const stateless = emitFlutter(statelessRecordSummaryV6());
  assert.doesNotMatch(stateless, /proto_support\.dart/);
  assert.match(stateless, /final StatelessRecordSummaryData0\? entry;/);
  assert.match(stateless, /if \(matched != null\) \{/);

  // Nominal Context + ChildView (`LevelOwner` + `LevelReader` and multi-level `SyncTree`).
  const printedContext = emitFlutter(levelOwner());
  assert.match(
    printedContext,
    /const OTHER = ProtoContextKey<LevelOwnerContext0, String>\('level', sameValue\);/
  );
  assert.match(
    printedContext,
    /const LEVEL = ProtoContextKey<LevelOwnerContext1, String>\('level', sameValue\);/
  );
  assert.match(printedContext, /LevelReader\(key: ValueKey<String>\(_child_key\(\)\)\)/);
  assert.match(printedContext, /LEVEL\.readOnce\(context,/);
  assert.match(printedContext, /LEVEL\.depend\(context,/);
  assert.match(
    printedContext,
    /provideValue\(sourceToken: this, value: p0, read: \(\) => mounted \?/
  );

  const printedSyncTree = emitFlutter(syncTree());
  assert.match(printedSyncTree, /class SyncTree extends StatefulWidget \{/);
  assert.match(printedSyncTree, /class SyncBranch extends StatefulWidget \{/);
  assert.match(printedSyncTree, /class SyncLeaf extends StatefulWidget \{/);
  assert.match(
    printedSyncTree,
    /SyncBranch\(key: ValueKey<String>\(_child_key\(\)\), id: _cp_id\(\)\)/
  );

  // SynchronousCreated runs one-shot guard in didChangeDependencies().
  const printedCreated = emitFlutter(synchronousCreated());
  assert.match(printedCreated, /if \(!_created\) \{ _created = true; _boot\(\); _settle\(\); \}/);

  // Owned async tasks: PolicyReader (serial + parallel), KeyedTaskOwner, AsyncTabsOwner (latest + Context).
  const printedPolicy = emitFlutter(policyReader(), { bindings: testBindings });
  assert.match(printedPolicy, /OwnedTaskGroup\(this, TaskPolicy\.serial\)/);
  assert.match(printedPolicy, /OwnedTaskGroup\(this, TaskPolicy\.parallel\)/);
  assert.match(printedPolicy, /import 'test_externs\.dart' as \$ext0;/);
  assert.match(printedPolicy, /Future\.sync\(\(\) => \$ext0\.loadKeyedItem\(/);

  const printedKeyed = emitFlutter(keyedTaskOwner(), { bindings: testBindings });
  assert.match(printedKeyed, /class KeyedTaskItem extends StatefulWidget \{/);
  assert.match(printedKeyed, /KeyedTaskItem\(key: ValueKey<String>\(/);
  assert.match(printedKeyed, /if \(!_task_\w+\.isLive\(gen\)\) return;/);

  const printedTabs = emitFlutter(asyncTabsOwner(), { bindings: testBindings });
  assert.match(
    printedTabs,
    /const TAB_SELECTION = ProtoContextKey<AsyncTabsOwnerContext0, AsyncTabsOwnerData0>/
  );
  assert.match(printedTabs, /OwnedTaskGroup\(this, TaskPolicy\.latest\)/);
  assert.match(printedTabs, /AsyncTabPanel\(key: ValueKey<String>\(_child_key\(\)\)\)/);
  assert.match(printedTabs, /Future\.sync\(\(\) => \$ext0\.loadTab\(requested\)\)/);
  assert.doesNotMatch(printedTabs, /\bdefault:/);
});

test('emitFlutter enforces Flutter extern bindings and works end-to-end through CLI --target flutter', async (t) => {
  // Missing bindings, missing flutter target, and invalid Dart identifier all throw extern-unbound.
  assert.throws(
    () => emitFlutter(resumedFailureV6()),
    (err) =>
      err.code === 'extern-unbound' &&
      err.category === 'extern-unbound' &&
      /fixture\.load-keyed-item/.test(err.message)
  );
  assert.throws(
    () => emitFlutter(resumedFailureV6({ targets: ['react'] }), { bindings: testBindings }),
    (err) => err.code === 'extern-unbound' && err.category === 'extern-unbound'
  );
  assert.throws(
    () =>
      emitFlutter(resumedFailureV6(), {
        bindings: { 'fixture.load-keyed-item': { import: 'a.dart', name: 'class' } },
      }),
    (err) => err.code === 'extern-unbound' && /Invalid Dart extern/.test(err.message)
  );

  // Bound returning extern and void (`unit`) extern.
  const printedFailure = emitFlutter(resumedFailureV6(), { bindings: testBindings });
  assert.match(printedFailure, /import 'test_externs\.dart' as \$ext0;/);
  assert.match(
    printedFailure,
    /final loaded = await Future\.sync\(\(\) => \$ext0\.loadKeyedItem\(reqId\)\);/
  );
  assert.match(printedFailure, /if \(!_task_runLoad\.isLive\(gen\)\) return;/);
  assert.match(printedFailure, /throw const ProtoActionFailure\('document-changed'\);/);
  assert.match(
    printedFailure,
    /_task_runLoad\.dispose\(\);\n\s+_cleanup\(\);\n\s+super\.dispose\(\);/
  );

  const printedVoid = emitFlutter(resumedFailureV6({ externType: 'unit' }), {
    bindings: testBindings,
  });
  assert.match(printedVoid, /await Future\.sync\(\(\) => \$ext0\.loadKeyedItem\(reqId\)\);/);
  assert.doesNotMatch(printedVoid, /final loaded =/);

  // End-to-end CLI compile --target flutter --bindings.
  const workDir = await mkdtemp(path.join(tmpdir(), 'proto-flutter-cli-'));
  t.after(() => rm(workDir, { recursive: true, force: true }));
  const srcPath = path.join(workDir, 'loader.proto.ts');
  const bindPath = path.join(workDir, 'bindings.json');
  const outPath = path.join(workDir, 'loader.dart');
  await writeFile(
    srcPath,
    `import { declareExtern, definePrototype } from '@proto.ui/core/authoring';
const fetchTitle = declareExtern<[id: string], string>({
  name: 'demo.fetch-title', effect: 'after-state-commit', lifetime: 'task', async: true, targets: ['flutter'],
});
export const Loader = definePrototype({
  name: 'loader',
  setup(def) {
    const title = def.state.define<string>('title', { initialize: () => 'idle' });
    const load = def.task('load', { policy: 'latest' }, async (task, id: string) => {
      const next = await task.await(fetchTitle, id);
      task.set(title, next);
    });
    const start = def.action('start', (run, id: string) => run.start(load, id));
    def.expose.state('title', title);
    def.expose.action('start', start);
    return (r) => r.el('span', {}, [r.get(title)]);
  },
});
`
  );
  await writeFile(
    path.join(workDir, 'tsconfig.json'),
    JSON.stringify({ files: ['loader.proto.ts'] })
  );
  await writeFile(
    bindPath,
    JSON.stringify({
      flutter: { 'demo.fetch-title': { import: 'package:app/api.dart', name: 'fetchTitle' } },
    })
  );

  const capture = () => {
    let stdout = '';
    let stderr = '';
    return {
      io: { stdout: { write: (s) => (stdout += s) }, stderr: { write: (s) => (stderr += s) } },
      read: () => ({ stdout, stderr }),
    };
  };

  const missingCap = capture();
  const missingCode = await runCompileCli(
    [srcPath, '--export', 'Loader', '--target', 'flutter'],
    missingCap.io
  );
  assert.equal(missingCode, 2);
  assert.match(missingCap.read().stderr, /extern-unbound/);

  const okCap = capture();
  const okCode = await runCompileCli(
    [
      srcPath,
      '--export',
      'Loader',
      '--target',
      'flutter',
      '--bindings',
      bindPath,
      '--out',
      outPath,
    ],
    okCap.io
  );
  assert.equal(okCode, 0, okCap.read().stderr);
  const emitted = await readFile(outPath, 'utf8');
  assert.match(emitted, /import 'package:app\/api\.dart' as \$ext0;/);
  assert.match(emitted, /OwnedTaskGroup\(this, TaskPolicy\.latest\)/);
  assert.match(emitted, /Future\.sync\(\(\) => \$ext0\.fetchTitle\(id\)\)/);
});

test('emitFlutter lowers Flutter capability bindings, observers, native controls, and event listeners', () => {
  // Authored native controls & capabilities: Picture, Search, Countdown, Anchored, Quiet.
  const picture = emitFlutter(
    produceFixture('./fixtures/authoring-native-controls/controls.proto.ts.txt', 'Picture')
  );
  assert.match(picture, /Image\.network\(/);
  assert.match(picture, /fit: protoBoxFit\(/);
  assert.match(picture, /excludeFromSemantics:/);

  const search = emitFlutter(
    produceFixture('./fixtures/authoring-overlay/overlay.proto.ts.txt', 'Search')
  );
  assert.match(search, /TokenStyle\(tokens: <String>\[if \(/);
  assert.match(search, /\.toLowerCase\(\)/);
  assert.match(search, /\.contains\(/);

  const countdown = emitFlutter(
    produceFixture('./fixtures/authoring-native-controls/controls.proto.ts.txt', 'Countdown')
  );
  assert.match(countdown, /await protoDelay\(duration\);/);
  assert.match(countdown, /DateTime\.now\(\)\.microsecondsSinceEpoch \/ 1000\.0/);
  assert.match(countdown, /void _syncObservers\(\) \{/);
  assert.match(countdown, /widget\.onElapsed\?\.call\(_fired\);/);

  const anchored = emitFlutter(
    produceFixture('./fixtures/authoring-presentation/presentation.proto.ts.txt', 'Anchored')
  );
  assert.match(anchored, /SingleChildScrollView\(scrollDirection: Axis\.vertical/);

  const quiet = emitFlutter(
    produceFixture('./fixtures/authoring-presentation/presentation.proto.ts.txt', 'Quiet')
  );
  assert.match(quiet, /AnimatedSwitcher\(duration: Duration\(milliseconds:/);

  // Full HIR v6 capability & event matrix.
  const matrix = emitFlutter(capabilityMatrixV6());
  assert.match(matrix, /import 'dart:ui';/);
  assert.match(matrix, /import 'package:flutter\/material\.dart';/);
  assert.match(matrix, /import 'package:flutter\/services\.dart';/);
  assert.match(matrix, /OverlayPortal\(controller: _overlay, overlayChildBuilder:/);
  assert.match(matrix, /syncOverlayPortal\(this, _overlay,/);
  assert.match(matrix, /CompositedTransformFollower\(link: _layer, offset: Offset\(/);
  assert.match(matrix, /TapRegion\(onTapOutside:/);
  assert.match(matrix, /'outside\.press'/);
  assert.match(matrix, /FocusScope\(child:/);
  assert.match(
    matrix,
    /Focus\(canRequestFocus: !\(_isDisabled\(\)\), onFocusChange: \(v\) => setState\(\(\) => _focused = v\), onKeyEvent:/
  );
  assert.match(matrix, /e is KeyDownEvent/);
  assert.match(matrix, /HardwareKeyboard\.instance\.isShiftPressed/);
  assert.match(
    matrix,
    /Semantics\(button: true, label: _ariaName\(\), enabled: !\(_isDisabled\(\)\), onTap: \(\) => _onActivate\(\)/
  );
  assert.match(matrix, /LayoutBuilder\(builder:/);
  assert.match(matrix, /onHorizontalDragUpdate:/);
  assert.match(matrix, /SingleChildScrollView\(scrollDirection: Axis\.horizontal/);
  assert.match(matrix, /ListView\.builder\(itemCount:/);
  assert.match(matrix, /AnimatedSwitcher\(duration:/);
  assert.match(matrix, /BackdropFilter\(filter: ImageFilter\.blur\(sigmaX: 8, sigmaY: 8\)/);
  assert.match(matrix, /TextField\(controller: _textCtrl, maxLines: 1/);
  assert.match(matrix, /InputDecoration\(hintText:/);
  assert.match(matrix, /_textCtrl\.dispose\(\);/);
  assert.match(matrix, /Listener\(onPointerDown:/);
  assert.match(matrix, /MouseRegion\(onEnter:/);
  assert.match(
    matrix,
    /protoPointerType\(e\.kind\), pointerButtons: e\.buttons == 0 \? 'none' : 'active'/
  );
  assert.match(matrix, /protoPreference\(context, 'preference\.reducedMotion'\)/);
  assert.match(matrix, /widget\.child \?\? const SizedBox\.shrink\(\)/);
  assert.match(matrix, /final Widget\? child;/);
});

test('emitFlutter rejects invalid Dart names, split child topology, nested presence, and inline SVG', async () => {
  // Keyed ChildView spanning distinct parent elements.
  const treeIr = syncTree();
  const splitParentTree = {
    ...treeIr,
    view: {
      ...treeIr.view,
      children: [
        { kind: 'element', tag: 'div', children: [treeIr.view.children[0]], source: span },
        { kind: 'element', tag: 'div', children: [treeIr.view.children[1]], source: span },
      ],
    },
  };
  assert.throws(
    () => emitFlutter(splitParentTree),
    (err) => err.code === 'child-parent-topology' && err.category === 'backend-missing'
  );

  // Order-independent top-level Widget/State/Handle collisions.
  for (const names of [
    ['FooState', 'Foo', 'Other'],
    ['Foo', 'FooState', 'Other'],
  ]) {
    const collision = syncTree();
    collision.name = names[0];
    collision.components[0].name = names[1];
    collision.components[1].name = names[2];
    assert.throws(
      () => emitFlutter(collision),
      (err) =>
        err.code === 'host-name' && /already uses this top-level Dart name/.test(err.message),
      `Expected collision for ${names.join(', ')}`
    );
  }

  // Dart Object member on Handle (`hashCode`) and invalid record field names.
  const ledgerIr = settledLedgerV6();
  assert.throws(
    () =>
      emitFlutter({
        ...ledgerIr,
        projections: [{ ...ledgerIr.projections[0], name: 'hashCode' }, ledgerIr.projections[1]],
      }),
    (err) => err.code === 'host-name' && /cannot expose "hashCode"/.test(err.message)
  );

  for (const badField of ['_private', 'class', 'toString']) {
    const badRecord = statelessRecordSummaryV6();
    badRecord.types = [
      { kind: 'record', fields: [{ name: badField, type: 'text', source: span }], source: span },
      { kind: 'presence', value: 'data:0', source: span },
    ];
    badRecord.behaviors = [badRecord.behaviors[0]];
    badRecord.view = { kind: 'element', tag: 'span', children: [], source: span };
    assert.throws(
      () => emitFlutter(badRecord),
      (err) => err.code === 'host-name',
      `Expected host-name for ${badField}`
    );
  }

  // Nested Presence<Presence<T>> and inline SVG view nodes.
  const nestedPresence = statelessRecordSummaryV6();
  nestedPresence.types = [
    { kind: 'presence', value: 'bool', source: span },
    { kind: 'presence', value: 'data:0', source: span },
  ];
  nestedPresence.behaviors = [nestedPresence.behaviors[0]];
  nestedPresence.view = { kind: 'element', tag: 'span', children: [], source: span };
  assert.throws(
    () => emitFlutter(nestedPresence),
    (err) =>
      err.code === 'host-lowering' &&
      err.category === 'backend-missing' &&
      /Nested presence/.test(err.message)
  );

  const svgComponent = {
    ...statelessRecordSummaryV6(),
    view: { kind: 'svg', tag: 'svg', attributes: [], children: [], source: span },
  };
  assert.throws(
    () => emitFlutter(svgComponent),
    (err) =>
      err.code === 'host-lowering' &&
      err.category === 'backend-missing' &&
      /Inline SVG/.test(err.message)
  );

  // Slim proto_support.dart verification: zero global _pending / ActionDispatch queue.
  const supportDart = await readFile(
    new URL('../support/flutter/proto_support.dart', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(supportDart, /\b_pending\b|\bActionDispatch\b|\bActionCommitted\b/);
  assert.match(supportDart, /final class ProtoContextKey<K, T>/);
  assert.match(supportDart, /final class MissingProviderError extends Error/);
  assert.match(supportDart, /final class OwnedTaskGroup/);
  assert.match(supportDart, /bool sameTokens\(/);
  assert.match(supportDart, /bool sameNumber\(/);
  assert.match(supportDart, /void syncOverlayPortal\(/);
});

test('emitted Flutter libraries pass SDK analysis and numeric widget behavior when PUI_FLUTTER is set', async (t) => {
  const flutter = process.env.PUI_FLUTTER;
  if (!flutter) {
    t.skip('Set PUI_FLUTTER to a flutter executable to run Dart SDK verification.');
    return;
  }
  const dart = path.join(path.dirname(flutter), 'dart');
  const retainedRoot = process.env.PROTO_UI_FLUTTER_CONSUMER_DIR;
  if (retainedRoot) await mkdir(retainedRoot, { recursive: true });
  const directory = await mkdtemp(path.join(retainedRoot || tmpdir(), 'proto-flutter-target-'));
  if (!retainedRoot) t.after(() => rm(directory, { force: true, recursive: true }));
  t.diagnostic(`Generated Flutter consumer: ${directory}`);
  const run = (command, ...args) => {
    const result = spawnSync(command, args, { cwd: directory, encoding: 'utf8' });
    assert.equal(
      result.status,
      0,
      `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`
    );
    return result.stdout;
  };
  await mkdir(path.join(directory, 'lib'));
  const emittedFiles = [
    ['lib/ledger.dart', emitFlutter(settledLedgerV6())],
    ['lib/badge.dart', emitFlutter(badge())],
    ['lib/controlled_switch.dart', emitFlutter(controlledSwitch())],
    ['lib/controlled_toggle.dart', emitFlutter(controlledToggle())],
    ['lib/composite_probe.dart', emitFlutter(compositeProbe())],
    ['lib/nested_tagged_probe.dart', emitFlutter(nestedTaggedProbe())],
    ['lib/stateless_record_summary.dart', emitFlutter(statelessRecordSummaryV6())],
    ['lib/remainder_probe.dart', emitFlutter(remainderProbe())],
    ['lib/level_owner.dart', emitFlutter(levelOwner())],
    ['lib/sync_tree.dart', emitFlutter(syncTree())],
    ['lib/synchronous_created.dart', emitFlutter(synchronousCreated())],
    ['lib/policy_reader.dart', emitFlutter(policyReader(), { bindings: testBindings })],
    ['lib/keyed_task_owner.dart', emitFlutter(keyedTaskOwner(), { bindings: testBindings })],
    ['lib/failure_reader.dart', emitFlutter(resumedFailureV6(), { bindings: testBindings })],
    ['lib/async_tabs_owner.dart', emitFlutter(asyncTabsOwner(), { bindings: testBindings })],
    ['lib/capability_matrix.dart', emitFlutter(capabilityMatrixV6())],
    [
      'lib/countdown.dart',
      emitFlutter(
        produceFixture('./fixtures/authoring-native-controls/controls.proto.ts.txt', 'Countdown')
      ),
    ],
  ];
  for (const [file, code] of emittedFiles) {
    await writeFile(path.join(directory, file), code);
  }
  const asset = (name) => new URL(name, import.meta.url);
  await copyFile(
    asset('../support/flutter/proto_support.dart'),
    path.join(directory, 'lib/proto_support.dart')
  );
  await copyFile(
    asset('./consumers/flutter/test_externs.dart.in'),
    path.join(directory, 'lib/test_externs.dart')
  );
  await copyFile(asset('./consumers/flutter/pubspec.yaml'), path.join(directory, 'pubspec.yaml'));
  await mkdir(path.join(directory, 'test'));
  await copyFile(
    asset('./consumers/flutter/values_test.dart.in'),
    path.join(directory, 'test/values_test.dart')
  );

  run(dart, 'format', 'lib', 'test');
  run(dart, 'format', '--output=none', '--set-exit-if-changed', 'lib', 'test');
  const offline = spawnSync(flutter, ['pub', 'get', '--offline'], {
    cwd: directory,
    encoding: 'utf8',
  });
  if (offline.status !== 0) run(flutter, 'pub', 'get');
  t.diagnostic(run(flutter, 'test', '--reporter', 'expanded', 'test/values_test.dart'));
  run(dart, 'analyze', '--fatal-infos');
});
