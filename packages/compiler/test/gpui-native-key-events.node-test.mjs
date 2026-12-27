// Native GPUI Rust lowering (F1 performance-key): local key.down / key.up connections with
// KeyFacts payloads, repeat and modifier fields, preventDefault response deadlines, boundary
// and scoped lifecycle composition, and fail-closed admission diagnostics for unsupported shapes.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { analyzeComponent } from '../src/middle.ts';
import { supportsRustModule } from '../src/emit/rust-local.ts';
import { emitGpui } from '../src/targets/gpui.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const rustfmt = spawnSync('rustfmt', ['--version']).status === 0 ? 'rustfmt' : undefined;

function produce(name, source) {
  const entry = fileURLToPath(new URL(`./__gpui_f1_${name}.proto.ts`, import.meta.url));
  const program = createProtoProgram({
    rootNames: [entry],
    currentDirectory: repoRoot,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [entry]: source },
  });
  const produced = produceComponentIR(program, {
    fileName: entry,
    publicName: name,
    exportName: 'default',
  });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  return produced.component;
}

function checkRustfmt(t, label, rust, strict = true) {
  if (!rustfmt) return;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gpui-key-events-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, `${label}.rs`);
  writeFileSync(file, rust);
  const args = strict
    ? ['--edition', '2021', '--check', file]
    : ['--edition', '2021', '--emit', 'stdout', file];
  const fmt = spawnSync(rustfmt, args, { encoding: 'utf8' });
  assert.equal(fmt.status, 0, `${label} rustfmt failed:\n${fmt.stdout}${fmt.stderr}`);
}

test('F1 performance-key lowers local key.down, key.up, KeyFacts, repeat, modifiers, and preventDefault', (t) => {
  const ir = produce(
    'PerformanceKey',
    `
      import { asAccessible, asFocusable, definePrototype, type KeyFacts } from '@proto.ui/core/authoring';

      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
        name: 'performance-key',
        setup(def) {
          const props = def.props.define({
            note: { type: 'string', default: 'C4' },
            disabled: { type: 'boolean', default: false },
          });
          const focus = asFocusable();
          focus.configure({ disabled: props.disabled });
          def.expose.method('focusSelf', focus.focusSelf);

          const armed = def.state.define<boolean>('armed', { initialize: () => true });
          const active = def.state.define<boolean>('active', { initialize: () => false });
          const activations = def.state.define<number>('activations', { initialize: () => 0 });
          const log = def.expose.event<string>('log');

          const onKeyDown = def.action('onKeyDown', (run, facts: KeyFacts) => {
            const flags =
              (facts.repeat ? 'r' : '-') +
              (facts.shiftKey ? 's' : '-') +
              (facts.ctrlKey ? 'c' : '-') +
              (facts.altKey ? 'a' : '-') +
              (facts.metaKey ? 'm' : '-');
            run.emit(log, 'down:' + facts.key + ':' + flags);
            if (!facts.repeat && facts.key === 'a') {
              run.set(active, true);
              run.set(activations, run.get(activations) + 1);
            }
          });

          const onKeyDownSecond = def.action('onKeyDownSecond', (run, facts: KeyFacts) => {
            if (facts.key === 'a') {
              run.set(armed, false);
            }
          });

          const onKeyUp = def.action('onKeyUp', (run, facts: KeyFacts) => {
            const flags =
              (facts.repeat ? 'r' : '-') +
              (facts.shiftKey ? 's' : '-') +
              (facts.ctrlKey ? 'c' : '-') +
              (facts.altKey ? 'a' : '-') +
              (facts.metaKey ? 'm' : '-');
            run.emit(log, 'up:' + facts.key + ':' + flags);
            if (facts.key === 'a') {
              run.set(active, false);
            }
          });

          def.event.on('key.down', onKeyDown, {
            preventDefault: (read, facts) =>
              read.get(armed) && !facts.repeat && (facts.key === 'a' || facts.key === ' '),
          });
          def.event.on('key.down', onKeyDownSecond, {
            preventDefault: (read, facts) => !read.get(armed) && facts.key === ' ',
          });
          def.event.on('key.up', onKeyUp, {
            preventDefault: (_read, facts) => facts.key === 'a' || facts.key === ' ',
          });

          def.expose.state('active', active);
          def.expose.state('armed', armed);
          def.expose.state('activations', activations);

          asAccessible().state('disabled', props.disabled);
    return (view) =>
            view.get(props.note);
        },
      });
    `
  );

  assert.equal(supportsRustModule(analyzeComponent(ir, 'gpui')), true);
  const rust = emitGpui(ir);
  assert.ok(rust.startsWith('#[allow(\n'), 'PerformanceKey must print through native Rust AST');

  // Root focus handle and local key listeners.
  assert.match(rust, /focus_handle: g::FocusHandle/);
  assert.match(rust, /node = node\.track_focus\(&self\.focus_handle\);/);
  assert.match(rust, /node = node\.on_key_down\(cx\.listener\(/);
  assert.match(rust, /ev: &g::KeyDownEvent/);
  assert.match(rust, /node = node\.on_key_up\(cx\.listener\(/);
  assert.match(rust, /ev: &g::KeyUpEvent/);

  // Inspect key.down listener ordering: disabled guard -> input_0 & input_1 sampling ->
  // both preventDefault predicates -> both action dispatches.
  const downStart = rust.indexOf('on_key_down');
  const upStart = rust.indexOf('on_key_up', downStart);
  assert.ok(downStart >= 0 && upStart > downStart, 'on_key_down must precede on_key_up');
  const downSection = rust.slice(downStart, upStart);

  assert.match(downSection, /if view\.props\.disabled \{\s*return;\s*\}/);
  assert.match(downSection, /key: p::portable_key\(&ev\.keystroke\)/);
  assert.match(downSection, /repeat: ev\.is_held/);
  assert.match(downSection, /altKey: ev\.keystroke\.modifiers\.alt/);
  assert.match(downSection, /ctrlKey: ev\.keystroke\.modifiers\.control/);
  assert.match(downSection, /metaKey: ev\.keystroke\.modifiers\.platform/);
  assert.match(downSection, /shiftKey: ev\.keystroke\.modifiers\.shift/);

  const input0 = downSection.indexOf('let input_0');
  const input1 = downSection.indexOf('let input_1');
  const prevent0 = downSection.indexOf('window.prevent_default()');
  const prevent1 = downSection.indexOf('window.prevent_default()', prevent0 + 1);
  const dispatch0 = downSection.indexOf('p::dispatch_action');
  assert.ok(
    input0 >= 0 &&
      input1 > input0 &&
      prevent0 > input1 &&
      prevent1 > prevent0 &&
      dispatch0 > prevent1,
    'key.down must sample all payloads, evaluate all preventDefault deadlines on entry state, then dispatch actions'
  );
  assert.equal(downSection.match(/p::dispatch_action/g)?.length, 2);

  // Inspect key.up listener: repeat is always false on GPUI KeyUpEvent, portable_key and
  // preventDefault precede dispatch_action.
  const upSection = rust.slice(upStart);
  assert.match(upSection, /if view\.props\.disabled \{\s*return;\s*\}/);
  assert.match(upSection, /key: p::portable_key\(&ev\.keystroke\)/);
  assert.match(upSection, /repeat: false/);
  const upInput = upSection.indexOf('let input_0');
  const upPrevent = upSection.indexOf('window.prevent_default()');
  const upDispatch = upSection.indexOf('p::dispatch_action');
  assert.ok(
    upInput >= 0 && upPrevent > upInput && upDispatch > upPrevent,
    'key.up must sample KeyFacts, run preventDefault before dispatch, and map repeat to false'
  );

  checkRustfmt(t, 'performance_key', rust);
});

test('local key.down with preventDefault composes cleanly with boundary escape and scoped lifecycles', (t) => {
  const boundaryIr = produce(
    'KeyBoundary',
    `
      import { definePrototype, type KeyFacts } from '@proto.ui/core/authoring';

      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
        name: 'key-boundary',
        setup(def) {
          const props = def.props.define({
            closeOnEscape: { type: 'boolean', default: true },
          });
          const count = def.state.define<number>('count', { initialize: () => 0 });
          const closeFlag = def.derive('closeFlag', (read) => read.get(props.closeOnEscape));
          const dismiss = def.action('dismiss', (run) => {
            run.set(count, run.get(count) + 10);
          });
          def.event.on(
            'key.down',
            def.action('press', (run, facts: KeyFacts) => {
              if (!facts.repeat && facts.key === 'Escape') {
                run.set(count, run.get(count) + 1);
              }
            }),
            { preventDefault: (_read, facts) => facts.key === 'Escape' }
          );
          def.expose.state('count', count);
          def.expose.state('closeFlag', closeFlag);
          def.expose.action('dismiss', dismiss);
          return (view) => 'Boundary';
        },
      });
    `
  );
  const closeFlagFn = boundaryIr.projections.find((p) => p.name === 'closeFlag').fn;
  const dismissFn = boundaryIr.actions.find((a) => a.name === 'dismiss').fn;
  boundaryIr.capabilities.push({
    kind: 'boundary',
    inputs: [{ name: 'closeOnEscape', fn: closeFlagFn, source: boundaryIr.source }],
    callback: dismissFn,
    source: boundaryIr.source,
  });
  const boundaryRust = emitGpui(boundaryIr);
  const keyDown = boundaryRust.indexOf('on_key_down');
  const snap = boundaryRust.indexOf('let __pui_close_escape =', keyDown);
  const prevent = boundaryRust.indexOf('window.prevent_default()', keyDown);
  const dispatch = boundaryRust.indexOf('p::dispatch_action(', keyDown);
  const escapeCheck = boundaryRust.indexOf(
    'ev.keystroke.key == "escape" && __pui_close_escape',
    keyDown
  );
  assert.ok(
    keyDown >= 0 &&
      snap > keyDown &&
      prevent > snap &&
      dispatch > prevent &&
      escapeCheck > dispatch,
    'boundary closeOnEscape snapshot -> preventDefault -> key.down dispatch -> escape dismiss'
  );
  checkRustfmt(t, 'key_boundary', boundaryRust);

  const scopedIr = produce(
    'ScopedKey',
    `
      import { asAccessible, asFocusable, definePrototype, type KeyFacts } from '@proto.ui/core/authoring';

      export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
        name: 'scoped-key',
        setup(def) {
          const props = def.props.define({ disabled: { type: 'boolean', default: false } });
          const mounted = def.state.define<boolean>('mounted', { initialize: () => false });
          const held = def.state.define<boolean>('held', { initialize: () => false });
          const focus = asFocusable();
          focus.configure({ disabled: props.disabled });
          def.lifecycle.onCreated(def.action('onCreated', (run) => run.set(mounted, true)));
          def.lifecycle.onUnmounted(def.action('onUnmounted', (run) => run.set(mounted, false)));
          def.event.on(
            'key.down',
            def.action('down', (run, facts: KeyFacts) => {
              if (!facts.repeat && facts.shiftKey) run.set(held, true);
            }),
            { preventDefault: (_read, facts) => facts.shiftKey && !facts.repeat }
          );
          def.event.on(
            'key.up',
            def.action('up', (run, facts: KeyFacts) => {
              if (!facts.shiftKey) run.set(held, false);
            }),
            { preventDefault: (_read, facts) => !facts.shiftKey }
          );
          def.expose.state('mounted', mounted);
          def.expose.state('held', held);
          asAccessible().state('disabled', props.disabled);
    return (view) => 'Scoped';
        },
      });
    `
  );
  const scopedRust = emitGpui(scopedIr);
  assert.match(scopedRust, /if !disabled \{/);
  assert.match(scopedRust, /if view\.retired \|\| view\.ending \|\| view\.props\.disabled \{/);
  // No listener reads facts.key, so p::portable_key is not imported or called.
  assert.doesNotMatch(scopedRust, /portable_key/);
  assert.match(scopedRust, /key: String::new\(\)/);
  checkRustfmt(t, 'scoped_key', scopedRust, false);
});

test('GPUI admission fails closed for unsupported key and press response options', () => {
  const cases = [
    [
      'LocalKeyDownCodeInAction',
      `
        import { definePrototype, type KeyFacts } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
          name: 'local-down-code-action',
          setup(def) {
            const last = def.state.define<string>('last', { initialize: () => '' });
            def.event.on('key.down', def.action('down', (run, facts: KeyFacts) => {
              run.set(last, facts.code);
            }));
            def.expose.state('last', last);
            return (view) => view.get(last);
          },
        });
      `,
      /portable keyboard code fact/,
    ],
    [
      'LocalKeyDownCodeInPreventDefault',
      `
        import { definePrototype, type KeyFacts } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
          name: 'local-down-code-resp',
          setup(def) {
            const count = def.state.define<number>('count', { initialize: () => 0 });
            def.event.on(
              'key.down',
              def.action('down', (run) => run.set(count, run.get(count) + 1)),
              { preventDefault: (_read, facts) => facts.code === 'KeyA' }
            );
            def.expose.state('count', count);
            return (view) => 'A';
          },
        });
      `,
      /portable keyboard code fact/,
    ],
    [
      'LocalKeyUpCodeInAction',
      `
        import { definePrototype, type KeyFacts } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
          name: 'local-up-code-action',
          setup(def) {
            const last = def.state.define<string>('last', { initialize: () => '' });
            def.event.on('key.up', def.action('up', (run, facts: KeyFacts) => {
              run.set(last, facts.code);
            }));
            def.expose.state('last', last);
            return (view) => view.get(last);
          },
        });
      `,
      /portable keyboard code fact/,
    ],
    [
      'LocalKeyUpCodeInPreventDefault',
      `
        import { definePrototype, type KeyFacts } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
          name: 'local-up-code-resp',
          setup(def) {
            const count = def.state.define<number>('count', { initialize: () => 0 });
            def.event.on(
              'key.up',
              def.action('up', (run) => run.set(count, run.get(count) + 1)),
              { preventDefault: (_read, facts) => facts.code === 'Space' }
            );
            def.expose.state('count', count);
            return (view) => 'Space';
          },
        });
      `,
      /portable keyboard code fact/,
    ],
    [
      'LocalKeyDownWholeFactsEscape',
      `
        import { definePrototype, type KeyFacts } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
          name: 'local-down-whole-facts',
          setup(def) {
            const out = def.expose.event<KeyFacts>('out');
            def.event.on('key.down', def.action('down', (run, facts: KeyFacts) => {
              run.emit(out, facts);
            }));
            return (view) => 'Whole';
          },
        });
      `,
      /portable keyboard code fact/,
    ],
    [
      'GlobalKeyUpRejected',
      `
        import { definePrototype } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
          name: 'global-key-up',
          setup(def) {
            const count = def.state.define<number>('count', { initialize: () => 0 });
            def.event.onGlobal('key.up', def.action('up', (run) => run.set(count, run.get(count) + 1)));
            def.expose.state('count', count);
            return (view) => 'GlobalUp';
          },
        });
      `,
      /Window-global key\.up routing is not implemented/,
    ],
    [
      'GlobalKeyDownRepeatRejected',
      `
        import { definePrototype, type KeyFacts } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
          name: 'global-key-down-repeat',
          setup(def) {
            const count = def.state.define<number>('count', { initialize: () => 0 });
            def.event.onGlobal('key.down', def.action('down', (run, facts: KeyFacts) => {
              if (!facts.repeat) run.set(count, run.get(count) + 1);
            }));
            def.expose.state('count', count);
            return (view) => 'GlobalRepeat';
          },
        });
      `,
      /window-global listener that a key repeats/,
    ],
    [
      'PressCancelPreventDefaultRejected',
      `
        import { definePrototype } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } },
          name: 'press-cancel-prevent',
          setup(def) {
            const count = def.state.define<number>('count', { initialize: () => 0 });
            def.event.on(
              'press.cancel',
              def.action('cancel', (run) => run.set(count, run.get(count) + 1)),
              { preventDefault: () => true }
            );
            def.expose.state('count', count);
            return (view) => 'Press';
          },
        });
      `,
      /A press\.cancel has no default to prevent/,
    ],
  ];

  for (const [name, source, pattern] of cases) {
    const ir = produce(name, source);
    assert.throws(
      () => emitGpui(ir),
      (error) => {
        assert.equal(error.code, 'host-lowering', `${name}: expected host-lowering`);
        assert.equal(error.category, 'backend-missing', `${name}: expected backend-missing`);
        assert.ok(error.source?.file, `${name}: expected located diagnostic source`);
        assert.ok(
          Array.isArray(error.bindings) && error.bindings.length >= 1,
          `${name}: expected diagnostic bindings`
        );
        assert.match(error.message, pattern, `${name}: message mismatch`);
        return true;
      },
      name
    );
  }
});

test('GPUI click commits pass ClickEvent key and modifier facts in plain and scoped layouts', (t) => {
  for (const [label, created] of [
    ['plain', ''],
    ['scoped', "def.lifecycle.onCreated(def.action('created', (run) => run.set(last, '')));"],
  ]) {
    const ir = produce(
      `PressCommitFacts_${label}`,
      `
        import { definePrototype, type PressCommitFacts } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } },
          name: 'press-commit-facts-${label}',
          setup(def) {
            const last = def.state.define<string>('last', { initialize: () => '' });
            ${created}
            def.event.on(
              'press.commit',
              def.action('commit', (run, facts: PressCommitFacts) =>
                run.set(
                  last,
                  facts.key +
                    (facts.altKey ? 'a' : '') +
                    (facts.ctrlKey ? 'c' : '') +
                    (facts.metaKey ? 'm' : '') +
                    (facts.shiftKey ? 's' : '')
                )
              )
            );
            def.expose.state('last', last);
            return (view) => 'Press';
          },
        });
      `
    );
    const rust = emitGpui(ir);
    assert.match(rust, /ev: &g::ClickEvent/);
    assert.match(rust, /p::press_commit_facts\(ev\)/);
    assert.match(rust, /key: __pui_press_0\.key/);
    for (const [fact, field] of [
      ['altKey', 'alt_key'],
      ['ctrlKey', 'ctrl_key'],
      ['metaKey', 'meta_key'],
      ['shiftKey', 'shift_key'],
    ])
      assert.match(rust, new RegExp(`${fact}: __pui_press_0\\.${field}`), fact);
    checkRustfmt(t, `press-commit-facts-${label}`, rust, false);
  }

  // A click listener that reads no press facts keeps a wildcard ClickEvent parameter.
  const bare = emitGpui(
    produce(
      'PressCommitNoFacts',
      `
        import { definePrototype } from '@proto.ui/core/authoring';
        export default definePrototype({ rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } },
          name: 'press-commit-no-facts',
          setup(def) {
            const commits = def.state.define<number>('commits', { initialize: () => 0 });
            def.event.on(
              'press.commit',
              def.action('commit', (run) => run.set(commits, run.get(commits) + 1))
            );
            def.expose.state('commits', commits);
            return (view) => 'Press';
          },
        });
      `
    )
  );
  assert.match(bare, /_: &g::ClickEvent/);
  assert.doesNotMatch(bare, /press_commit_facts/);
  checkRustfmt(t, 'press-commit-no-facts', bare, false);
});
