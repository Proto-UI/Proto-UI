// GPUI G3 binding separation: verifies that storage/outcome addressing is bound through
// RustHost rather than hardcoded in rust-local.ts, that all six GPUI capabilities and element
// activation lower natively through the Rust AST without reaching emit/gpui.ts or CodeWriter,
// that GPUI SDK trait requirements (Stateful<Div> for StatefulInteractiveElement) hold, and
// that unadmitted features preserve their legacy fallback without weakening diagnostics.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyzeComponent } from '@proto.ui/compiler/middle';
import { printItems } from '../src/emit/rust-ast.ts';
import { rCall, rField, rMethod, rPath, rType } from '../src/emit/rust-data.ts';
import { lowerRustModule, supportsRustModule } from '../src/emit/rust-local.ts';
import {
  latchedVersion,
  localCounter,
  mixedLedger,
  readonlyBadge,
} from './fixtures/gpui-v6-programs.ts';

const pureLit = (id, type, lit, source) => ({
  binding: { id, name: id, type, source },
  phase: 'pure',
  params: [],
  dependencies: [],
  body: [{ kind: 'return', value: { kind: 'lit', value: lit }, source }],
});

const pureProp = (id, type, propId, source) => ({
  binding: { id, name: id, type, source },
  phase: 'pure',
  params: [],
  dependencies: [propId],
  body: [{ kind: 'return', value: { kind: 'prop', id: propId }, source }],
});

test('rust-local delegates storage layout and outcomes to RustHost', () => {
  const ir = localCounter();
  const unit = analyzeComponent(ir, 'gpui');
  const explicitOutcomeUnit = analyzeComponent(latchedVersion(), 'gpui');
  assert.equal(supportsRustModule(unit), true);
  assert.equal(supportsRustModule(explicitOutcomeUnit), true);

  // A custom host with distinct storage paths and outcome types proves rust-local.ts carries
  // no hardcoded GPUI storage (`self.props.*`, `self.field_*`) or `ActionOutcome::Committed`.
  const customHost = {
    storage: {
      prop: (name, at) =>
        rField(at === 'new' ? rPath('incoming') : rField(rPath(at), 'inputs'), name),
      field: (index, at) =>
        at === 'new' ? rPath(`slot_${index}`) : rField(rField(rPath(at), 'slots'), `s${index}`),
      writeField: (index, value) => ({
        kind: 'binary',
        op: '=',
        left: rField(rField(rPath('self'), 'slots'), `s${index}`),
        right: value,
      }),
    },
    repaint: () => ({ kind: 'expr', expr: rMethod(rPath('host'), 'mark_dirty') }),
    committed: () => rPath('HostOutcome::Ok'),
    failed: (reason) => rCall('HostOutcome::Err', [reason]),
    failure: (reason) => rCall('HostOutcome::Err', [reason]),
    component: (b) => [
      {
        kind: 'impl',
        self: rType(b.name),
        items: [
          {
            kind: 'fn',
            name: 'sync_props',
            params: [
              { kind: 'self', ref: true, mut: true },
              { kind: 'param', pat: { kind: 'ident', name: 'incoming' }, type: rType('Inputs') },
              { kind: 'param', pat: { kind: 'ident', name: 'host' }, type: rType('Host') },
            ],
            body: {
              stmts: [
                ...(b.propsChanged()
                  ? [
                      {
                        kind: 'let',
                        pat: { kind: 'ident', name: 'dirty' },
                        init: b.propsChanged(),
                      },
                    ]
                  : []),
                ...b.fieldInits(),
              ],
            },
          },
          ...b.entries.map((e) => ({
            kind: 'fn',
            name: `entry_${e.index}`,
            params: [
              { kind: 'self', ref: true, mut: true },
              { kind: 'param', pat: { kind: 'ident', name: 'host' }, type: rType('Host') },
              ...e.params,
            ],
            ret: rType('HostOutcome'),
            body: e.body,
          })),
          ...b.helpers(),
        ],
      },
    ],
    module: (_name, items) => items,
  };

  const printed = printItems(lowerRustModule(unit, customHost));
  const explicitOutcomePrinted = printItems(lowerRustModule(explicitOutcomeUnit, customHost));
  assert.match(printed, /self\.slots\.s0 = self\.slots\.s0 \+ 1\.0;/);
  assert.match(printed, /host\.mark_dirty\(\);/);
  assert.match(printed, /HostOutcome::Ok/);
  assert.match(printed, /let field_0 = incoming\.initial;/);
  assert.doesNotMatch(printed, /self\.props\./);
  assert.doesNotMatch(printed, /self\.field_/);
  assert.doesNotMatch(printed, /ActionOutcome::Committed/);
  assert.doesNotMatch(printed, /cx\.notify\(\)/);
  assert.match(explicitOutcomePrinted, /HostOutcome::Ok/);
  assert.match(explicitOutcomePrinted, /HostOutcome::Err/);
  assert.doesNotMatch(explicitOutcomePrinted, /ActionOutcome::Committed|ActionOutcome::Failed/);
});

test('GPUI native capability and activation bindings avoid legacy emitter and CodeWriter', async (t) => {
  const legacy = new URL('../src/emit/gpui.ts', import.meta.url).href;
  const writer = new URL('../src/emit/code-writer.ts', import.meta.url).href;
  const target = new URL('../src/targets/gpui.ts', import.meta.url).href;
  let targetWired = false;
  const trap = (name, body) =>
    'data:text/javascript,' +
    encodeURIComponent(
      `export let calls = 0;\n${body.replace('TRAP', `calls++; throw new Error('unexpected ${name}');`)}`
    );
  const shims = new Map([
    [legacy, trap('legacy GPUI emission', 'export function emitGpuiModule() { TRAP }')],
    [
      writer,
      trap(
        'CodeWriter',
        `export * from ${JSON.stringify(`${writer}?real`)};\nexport class CodeWriter { constructor() { TRAP } }`
      ),
    ],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      const shim = shims.get(result.url);
      if (shim && ![...shims.values()].includes(context.parentURL)) {
        if (context.parentURL === target) targetWired = true;
        return { url: shim, shortCircuit: true };
      }
      if (result.url === `${writer}?real`) return { ...result, url: writer, shortCircuit: true };
      return result;
    },
  });
  t.after(() => hooks.deregister());
  const old = await import(legacy);
  const { emitGpui } = await import('@proto.ui/compiler/targets/gpui');
  assert.ok(targetWired, 'the guard must intercept the GPUI target import');

  const generated = [];
  const emitNative = (label, ir) => {
    const before = old.calls;
    const rust = emitGpui(ir);
    assert.equal(old.calls, before, `${label} reached the legacy GPUI emitter`);
    assert.ok(rust.startsWith('#[allow(\n'), `${label} must print via rust-ast`);
    generated.push([label, rust]);
    return rust;
  };

  // 1. GPUI SDK contract: StatefulInteractiveElement::aria_label requires Stateful<Div>, so a
  //    non-button div with only `accessible.name` must still call `.id(...)` without acquiring
  //    `g::Role::Button`.
  {
    const ir = readonlyBadge();
    ir.view = {
      kind: 'element',
      tag: 'div',
      source: ir.source,
      children: [{ kind: 'text', value: 'badgeLabel', source: ir.source }],
    };
    ir.capabilities = [
      {
        kind: 'accessible',
        inputs: [{ name: 'name', fn: 'badgeLabel', source: ir.source }],
        source: ir.source,
      },
    ];
    const rust = emitNative('accessible-name-div', ir);
    assert.match(rust, /g::div\(\)\.id\(\("DeliveryBadge", cx\.entity_id\(\)\)\)/);
    assert.match(rust, /node = node\.aria_label\(Str::from\(/);
    assert.doesNotMatch(rust, /g::Role::Button/);
  }

  // 2. `accessible` (`disabled`, `pressed`, `name` override) + `press.commit`: confers button
  //    role, emits `aria_toggled`, overrides text label with explicit `aria_label`, guards
  //    clicks on `disabled`, and wraps with `p::button_availability`.
  {
    const ir = localCounter();
    const src = ir.source;
    ir.props.push(
      { id: 'locked', name: 'locked', type: 'bool', source: src },
      { id: 'toggled', name: 'toggled', type: 'bool', source: src },
      { id: 'label', name: 'label', type: 'text', source: src }
    );
    ir.behaviors.push(
      pureProp('isLocked', 'bool', 'locked', src),
      pureProp('isToggled', 'bool', 'toggled', src),
      pureProp('accName', 'text', 'label', src),
      pureLit('bodyText', 'text', { kind: 'text', value: 'Inner' }, src)
    );
    ir.connections = [{ event: 'press.commit', fn: 'increment', source: src }];
    ir.capabilities = [
      {
        kind: 'accessible',
        inputs: [
          { name: 'disabled', fn: 'isLocked', source: src },
          { name: 'pressed', fn: 'isToggled', source: src },
          { name: 'name', fn: 'accName', source: src },
        ],
        source: src,
      },
    ];
    ir.view = {
      kind: 'element',
      tag: 'div',
      source: src,
      children: [{ kind: 'text', value: 'bodyText', source: src }],
    };
    const rust = emitNative('accessible-button', ir);
    assert.match(rust, /\.role\(g::Role::Button\)/);
    assert.match(rust, /node = node\.aria_toggled\(/);
    assert.match(rust, /g::Toggled::True/);
    assert.match(rust, /g::Toggled::False/);
    assert.match(rust, /node = node\.aria_label\(Str::from\(self\.props\.label\.as_str\(\)\)\);/);
    assert.match(rust, /if view\.props\.locked \{\s*return;\s*\}/);
    assert.match(rust, /p::button_availability\(node, disabled\)/);
  }

  // 3. `style-rule` without any element `style`: wires `resolve_token` into struct and `new`,
  //    and applies multiple rules in declaration order before host `appearance`.
  {
    const ir = readonlyBadge();
    const src = ir.source;
    ir.behaviors.push(
      pureLit('ruleStyleA', 'tokens', { kind: 'tokens', values: ['rule-a'] }, src),
      pureLit('ruleStyleB', 'tokens', { kind: 'tokens', values: ['rule-b'] }, src)
    );
    ir.capabilities = [
      {
        kind: 'style-rule',
        inputs: [
          { name: 'when', fn: 'availableValue', source: src },
          { name: 'style', fn: 'ruleStyleA', source: src },
        ],
        source: src,
      },
      {
        kind: 'style-rule',
        inputs: [
          { name: 'when', fn: 'availableValue', source: src },
          { name: 'style', fn: 'ruleStyleB', source: src },
        ],
        source: src,
      },
    ];
    const rust = emitNative('style-rules-only', ir);
    assert.match(rust, /resolve_token: Box<dyn Fn\(&str, &mut Sty\)>/);
    assert.match(rust, /pub fn new\(\s*props: DeliveryBadgeProps,\s*resolve_token:/);
    const idxA = rust.indexOf('"rule-a"');
    const idxB = rust.indexOf('"rule-b"');
    const idxApp = rust.indexOf('if let Some(a) = &self.appearance');
    assert.ok(idxA > 0 && idxB > idxA && idxApp > idxB, 'style rules precede host appearance');
  }

  // 4. `overlay` (`open` + `portal`) + `disabled`: `invisible()` runs after children, and
  //    `g::deferred` wraps `p::button_availability` with `.into_any_element()` on both arms.
  {
    const ir = readonlyBadge();
    const src = ir.source;
    ir.props.push(
      { id: 'open', name: 'open', type: 'bool', source: src },
      { id: 'portal', name: 'portal', type: 'bool', source: src },
      { id: 'disabled', name: 'disabled', type: 'bool', source: src }
    );
    ir.behaviors.push(
      pureProp('isOpen', 'bool', 'open', src),
      pureProp('usePortal', 'bool', 'portal', src),
      pureProp('isDisabled', 'bool', 'disabled', src)
    );
    ir.view.disabled = 'isDisabled';
    ir.capabilities = [
      {
        kind: 'overlay',
        inputs: [
          { name: 'open', fn: 'isOpen', source: src },
          { name: 'portal', fn: 'usePortal', source: src },
        ],
        source: src,
      },
    ];
    const rust = emitNative('overlay-portal-disabled', ir);
    assert.match(rust, /if !self\.props\.open \{\s*node = node\.invisible\(\);\s*\}/);
    assert.match(
      rust,
      /g::deferred\(p::button_availability\(node, disabled\)\)\.into_any_element\(\)/
    );
    assert.match(rust, /p::button_availability\(node, disabled\)\.into_any_element\(\)/);
  }

  // 5. `boundary` (`closeOnEscape` + failing nullary callback) + all 6 capabilities combined:
  //    wires `on_key_down`, `ev.keystroke.key == "escape"`, `EventEmitter<p::SegmentFailure>`,
  //    and `set_props -> ActionOutcome` even when no public action is declared.
  {
    const ir = readonlyBadge();
    const src = ir.source;
    ir.behaviors.push(
      pureLit('openFn', 'bool', { kind: 'bool', value: true }, src),
      pureLit('posCoord', 'number', { kind: 'number', bits: '4024000000000000' }, src),
      pureLit('ruleTokens', 'tokens', { kind: 'tokens', values: ['surface'] }, src),
      {
        binding: { id: 'onDismiss', name: 'onDismiss', type: 'unit', source: src },
        phase: 'action',
        params: [],
        dependencies: ['connected'],
        body: [
          {
            kind: 'if',
            test: { kind: 'prop', id: 'connected' },
            source: src,
            then: [{ kind: 'return', source: src }],
            else: [{ kind: 'fail', reason: 'dismiss-blocked', source: src }],
          },
        ],
      }
    );
    ir.capabilities = [
      { kind: 'focus', inputs: [], source: src },
      {
        kind: 'accessible',
        inputs: [{ name: 'name', fn: 'badgeLabel', source: src }],
        source: src,
      },
      {
        kind: 'style-rule',
        inputs: [
          { name: 'when', fn: 'openFn', source: src },
          { name: 'style', fn: 'ruleTokens', source: src },
        ],
        source: src,
      },
      {
        kind: 'positioning',
        inputs: [
          { name: 'x', fn: 'posCoord', source: src },
          { name: 'y', fn: 'posCoord', source: src },
        ],
        source: src,
      },
      {
        kind: 'overlay',
        inputs: [
          { name: 'open', fn: 'openFn', source: src },
          { name: 'portal', fn: 'openFn', source: src },
        ],
        source: src,
      },
      {
        kind: 'boundary',
        inputs: [{ name: 'closeOnEscape', fn: 'openFn', source: src }],
        callback: 'onDismiss',
        source: src,
      },
    ];
    const rust = emitNative('all-six-capabilities-failing-boundary', ir);
    assert.match(rust, /impl g::EventEmitter<p::SegmentFailure> for DeliveryBadge \{\}/);
    assert.match(rust, /pub fn set_props\([^)]*\) -> ActionOutcome/);
    assert.match(rust, /node = node\.on_key_down\(cx\.listener\(/);
    assert.match(rust, /ev: &g::KeyDownEvent/);
    assert.match(rust, /true && ev\.keystroke\.key == "escape"/);
    assert.match(rust, /if let ActionOutcome::Failed\(f\) = p::dispatch_action\(/);
    assert.match(rust, /cx\.emit\(f\);/);
  }

  // 6. Element `activate` (on a nested button) + value-returning `boundary` callback.
  {
    const ir = localCounter();
    const src = ir.source;
    ir.behaviors.push({
      binding: { id: 'dismissCode', name: 'dismissCode', type: 'number', source: src },
      phase: 'action',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'return',
          value: { kind: 'lit', value: { kind: 'number', bits: '3ff0000000000000' } },
          source: src,
        },
      ],
    });
    ir.capabilities = [{ kind: 'boundary', inputs: [], callback: 'dismissCode', source: src }];
    ir.view = {
      kind: 'element',
      tag: 'div',
      source: src,
      children: [
        {
          kind: 'element',
          tag: 'button',
          activate: 'increment',
          source: src,
          children: [],
        },
      ],
    };
    const rust = emitNative('nested-activate-and-value-boundary', ir);
    assert.match(rust, /\.role\(g::Role::Button\)/);
    assert.match(rust, /node = node\.on_click\(/);
    assert.match(rust, /if ev\.keystroke\.key == "escape"/);
    assert.match(rust, /p::ValueCompletion::Failed\(f\)/);
  }

  // Negative controls: unadmitted programs must still route to legacy fallback (never broken),
  // and invalid capability shapes must still be rejected before entering either printer.
  {
    const badPressed = readonlyBadge();
    badPressed.capabilities = [
      {
        kind: 'accessible',
        inputs: [{ name: 'pressed', fn: 'availableValue', source: badPressed.source }],
        source: badPressed.source,
      },
    ];
    const beforeReject = old.calls;
    assert.throws(
      () => emitGpui(badPressed),
      (err) => err?.code === 'host-lowering' && /pressed.*button role/.test(err.message)
    );
    assert.equal(old.calls, beforeReject, 'admission rejection must precede all printers');

    const keyed = readonlyBadge();
    keyed.keys = [
      {
        binding: { id: 'k0', name: 'K', type: 'text', source: keyed.source },
        debugName: 'K',
      },
    ];
    const keyDown = localCounter();
    keyDown.connections = [{ event: 'key.down', fn: 'increment', source: keyDown.source }];
    const fixed = localCounter();
    fixed.types = [{ kind: 'presence', value: 'number' }];
    fixed.props = [
      {
        id: 'initial',
        name: 'initial',
        type: 'data:0',
        controlMode: 'fixed-instance',
        source: fixed.source,
      },
    ];
    fixed.behaviors[0] = {
      binding: { id: 'initialCount', name: 'initialCount', type: 'number', source: fixed.source },
      phase: 'init',
      params: [],
      dependencies: [],
      body: [
        {
          kind: 'return',
          value: { kind: 'lit', value: { kind: 'number', bits: '0000000000000000' } },
          source: fixed.source,
        },
      ],
    };

    // #2745 lowers staged writes, effects, re-entry and fixed-instance inputs natively, so
    // mixedLedger, the fixed-instance counter and (since #2782 lowers GPUI context natively,
    // 00e1ab85f6) a component exporting a context key are native GPUI programs, not fallbacks.
    for (const [label, nativeIr] of [
      ['mixedLedger', mixedLedger()],
      ['fixed-instance', fixed],
      ['context-key', keyed],
    ]) {
      const before = old.calls;
      assert.match(emitGpui(nativeIr), /pub struct \w+ \{/, label);
      assert.equal(old.calls, before, `${label} must lower natively`);
    }
    for (const [label, fallbackIr] of [['key.down', keyDown]]) {
      const before = old.calls;
      assert.throws(() => emitGpui(fallbackIr), /unexpected legacy GPUI emission/, label);
      assert.equal(old.calls, before + 1, `${label} must retain legacy fallback`);
    }
  }

  // Optional rustfmt check: when rustfmt is installed, every newly emitted native GPUI module
  // must already be rustfmt-2021 clean.
  const rustfmt = spawnSync('rustfmt', ['--version']).status === 0 ? 'rustfmt' : undefined;
  if (rustfmt) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'gpui-binding-sep-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    generated.forEach(([label, rust], i) => {
      const file = path.join(dir, `m${i}.rs`);
      writeFileSync(file, rust);
      const r = spawnSync(rustfmt, ['--edition', '2021', '--check', file], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${label}\n${r.stdout}${r.stderr}`);
    });
  }
});
