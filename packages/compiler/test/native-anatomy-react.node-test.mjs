import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire, registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { analyzeComponent } from '../src/middle.ts';
import { CodeWriter } from '../src/emit/code-writer.ts';
import { printFile } from '../src/emit/typescript-ast.ts';
import { lowerLocalModule, supportsLocalModule } from '../src/emit/typescript-local.ts';
import { reactLocalBinding } from '../src/hosts/react.ts';

const legacyReactUrl = new URL('../src/emit/react.ts', import.meta.url).href;
const targetReactUrl = new URL('../src/targets/react.ts', import.meta.url).href;
let wiredLegacyTrap = false;
const legacyReactShim =
  'data:text/javascript,' +
  encodeURIComponent(`
    export let calls = 0;
    export function supportsEarlierReact(minimum) {
      if (minimum === undefined) return true;
      const match = /^(\\d+)\\.(\\d+)$/.exec(minimum);
      if (!match) throw new TypeError('Invalid minimumReact: ' + JSON.stringify(minimum));
      const major = Number(match[1]);
      const minor = Number(match[2]);
      if (major < 18 || (major === 18 && minor < 3)) {
        throw new RangeError('minimumReact ' + minimum + ' is before React 18.3.');
      }
      return major < 19 || (major === 19 && minor < 2);
    }
    export function emitReactModule() {
      calls++;
      throw new Error('unexpected legacy react emission');
    }
  `);

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    if (result.url === legacyReactUrl) {
      if (context.parentURL === targetReactUrl) wiredLegacyTrap = true;
      return { url: legacyReactShim, shortCircuit: true };
    }
    return result;
  },
});

const reactTrap = await import(legacyReactUrl);
const { emitReact } = await import('@proto.ui/compiler/targets/react');
hooks.deregister();

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));

const selectorSource = `import {
  createAnatomyFamily,
  createContextKey,
  definePrototype,
  type KeyFacts,
} from '@proto.ui/core/authoring';

const family = createAnatomyFamily('Selector', {
  roles: {
    root: { actions: { reconcile: [], select: ['string'] } },
    choice: {
      states: { label: 'string', disabled: 'boolean' },
      actions: { mark: [] },
    },
    indicator: {},
  },
});
const selection = createContextKey<string>('current choice');

export const Group = definePrototype({
  name: 'selection-owner',
  setup(def) {
    def.anatomy.claim(family, { role: 'root' });
    const props = def.props.define({ wrap: { type: 'boolean', default: true } });
    const active = def.state.define<string>('active', { initialize: () => '' });
    const changes = def.state.define<number>('orderChanges', { initialize: () => 0 });
    const reconcile = def.action('reconcile', (run) => {
      const choices = run.anatomy.order.partsOf(family, 'choice').where('disabled', false);
      if (choices.length === 0) {
        run.set(active, '');
        return;
      }
      if (choices.indexOfState('label', run.get(active)) === -1)
        run.set(active, choices.at(0).get('label'));
    });
    const unsubscribe = def.anatomy.subscribeParts(family, 'choice', (run) =>
      run.set(changes, -1000)
    );
    unsubscribe();
    def.anatomy.subscribeParts(family, 'choice', (run, parts) => {
      run.set(changes, run.get(changes) + 1);
      if (parts.length === 0) run.set(active, '');
      else run.anatomy.order.partsOf(family, 'root').at(0).call('reconcile');
    });
    def.lifecycle.onCreated(reconcile);
    const select = def.action('select', (run, key: string) => {
      const choices = run.anatomy.order.partsOf(family, 'choice').where('disabled', false);
      if (choices.length === 0) return;
      const last = choices.length + -1;
      const current = choices.indexOfState('label', run.get(active));
      const index =
        key === 'Home'
          ? 0
          : key === 'End'
            ? last
            : key === 'ArrowRight'
              ? current === last
                ? run.get(props.wrap)
                  ? 0
                  : last
                : current + 1
              : current === 0
                ? run.get(props.wrap)
                  ? last
                  : 0
                : current + -1;
      const target = choices.at(index);
      run.set(active, target.get('label'));
      target.call('mark');
    });
    const discard = def.action('discard', (run) => {
      const target = run.anatomy.order.partsOf(family, 'choice').at(2);
      run.set(active, target.get('label'));
      target.call('mark');
    });
    def.expose.action('discard', discard);
    def.expose.action('select', select);
    def.expose.action('reconcile', reconcile);
    def.expose.state('active', active);
    def.expose.state('orderChanges', changes);
    def.context.provide(selection, (read) => read.get(active));
    return (view) => view.el('section', {}, [view.slot()]);
  },
});

export const Choice = definePrototype({
  name: 'selectable-row',
  setup(def) {
    def.anatomy.claim(family, { role: 'choice' });
    const props = def.props.define({
      label: { type: 'string', default: '' },
      disabled: { type: 'boolean', default: false },
    });
    const active = def.context.consume(selection);
    const marks = def.state.define<number>('marks', { initialize: () => 0 });
    const index = def.state.define<number>('index', { initialize: () => -1 });
    const reindex = def.action('reindex', (run) =>
      run.set(index, run.anatomy.order.indexOfSelf(family))
    );
    def.anatomy.subscribeParts(family, 'choice', reindex);
    def.lifecycle.onCreated(reindex);
    const mark = def.action('mark', (run) => run.set(marks, run.get(marks) + 1));
    const notify = def.action('notify', (run) => {
      run.anatomy.order.partsOf(family, 'root').at(0).call('reconcile');
    });
    def.expose.action('mark', mark);
    def.expose.action('notify', notify);
    def.expose.state('marks', marks);
    def.expose.state('index', index);
    def.expose.state('label', props.label);
    def.expose.state('disabled', props.disabled);
    const keydown = def.action('keydown', (run, event: KeyFacts) => {
      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight' ||
        event.key === 'Home' ||
        event.key === 'End'
      )
        run.anatomy.order.partsOf(family, 'root').at(0).call('select', event.key);
    });
    def.event.on('key.down', keydown);
    return (view) =>
      view.el(
        'button',
        {
          tabIndex: view.get(active) === view.get(props.label) ? 0 : -1,
          disabled: view.get(props.disabled),
        },
        [view.get(props.label)]
      );
  },
});

export const Indicator = definePrototype({
  name: 'current-indicator',
  setup(def) {
    def.anatomy.claim(family, { role: 'indicator' });
    const active = def.context.consume(selection);
    return (view) => view.el('span', {}, [view.get(active)]);
  },
});

export default definePrototype({
  name: 'selector-shell',
  setup() {
    return (view) =>
      view.el('div', {}, [
        view.child(Group, { key: 'owner', props: {} }),
        view.child(Choice, { key: 'choice', props: {} }),
        view.child(Indicator, { key: 'indicator', props: {} }),
      ]);
  },
});
`;

const deckSource = `import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';

const deckFamily = createAnatomyFamily('Deck', {
  roles: {
    root: {},
    card: {
      states: { label: 'string' },
      actions: { ping: [] },
    },
  },
});

export const Card = definePrototype({
  name: 'deck-card',
  setup(def) {
    def.anatomy.claim(deckFamily, { role: 'card' });
    const props = def.props.define({
      label: { type: 'string' },
      tone: { type: 'enum', options: ['warm', 'cool'], default: 'warm' },
    });
    const pings = def.state.define<number>('pings', { initialize: () => 0 });
    const index = def.state.define<number>('index', { initialize: () => -1 });
    const ping = def.action('ping', (run) => run.set(pings, run.get(pings) + 1));
    const reindex = def.action('reindex', (run) =>
      run.set(index, run.anatomy.order.indexOfSelf(deckFamily))
    );
    def.anatomy.subscribeParts(deckFamily, 'card', reindex);
    def.lifecycle.onCreated(reindex);
    def.expose.action('ping', ping);
    def.expose.state('label', props.label);
    def.expose.state('pings', pings);
    def.expose.state('index', index);
    return (view) =>
      view.el('span', {}, [
        view.get(props.label),
        ':',
        view.get(props.tone),
        ':',
        view.get(index) === 0 ? '0' : view.get(index) === 1 ? '1' : 'x',
        ':',
        view.get(pings) === 0 ? '0' : view.get(pings) === 1 ? '1' : '2',
      ]);
  },
});

export default definePrototype({
  name: 'deck-root',
  setup(def) {
    def.anatomy.claim(deckFamily, { role: 'root' });
    const props = def.props.define({
      firstKey: { type: 'string', default: 'a' },
      secondKey: { type: 'string', default: 'b' },
      firstLabel: { type: 'string', default: 'First' },
      secondLabel: { type: 'string', default: 'Second' },
      warmFirst: { type: 'boolean', default: true },
    });
    const lastPinged = def.state.define<string>('lastPinged', { initialize: () => '' });
    const pingLabel = def.action('pingLabel', (run, label: string) => {
      const matches = run.anatomy.order.partsOf(deckFamily, 'card').where('label', label);
      if (matches.length === 0) return;
      const card = matches.at(0);
      run.set(lastPinged, card.get('label'));
      card.call('ping');
    });
    def.expose.action('pingLabel', pingLabel);
    def.expose.state('lastPinged', lastPinged);
    return (view) =>
      view.el('div', {}, [
        view.child(Card, {
          key: view.get(props.firstKey),
          props: {
            label: view.get(props.firstLabel),
            tone: view.get(props.warmFirst) ? 'warm' : 'cool',
          },
        }),
        view.child(Card, {
          key: view.get(props.secondKey),
          props: {
            label: view.get(props.secondLabel),
            tone: 'cool',
          },
        }),
      ]);
  },
});
`;

async function authored(t, contents, publicName) {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-react-anatomy-src-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const fileName = path.join(directory, 'entry.ts');
  await writeFile(fileName, contents);
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: directory,
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  const result = produceComponentIR(program, { fileName, publicName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function assertSyntheticTree(file) {
  let statements = 0;
  const visit = (node) => {
    assert.equal(node.pos, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source position`);
    assert.equal(node.end, -1, `${ts.SyntaxKind[node.kind]} retained a parsed source end`);
    assert.ok(
      node.flags & ts.NodeFlags.Synthesized,
      `${ts.SyntaxKind[node.kind]} is not a synthetic target node`
    );
    if (ts.isStatement(node)) statements++;
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(statements > 15, 'Expected full synthetic anatomy component declarations.');
}

async function typecheckAndBundle(root, files, entryFile) {
  const links = [
    ['@proto.ui/compiler', compiler],
    ...['react', 'react-dom', '@types/react', '@types/react-dom'].map((name) => [
      name,
      path.dirname(require.resolve(`${name}/package.json`)),
    ]),
  ];
  for (const [name, source] of links) {
    const destination = path.join(root, 'node_modules', name);
    await mkdir(path.dirname(destination), { recursive: true });
    await symlink(source, destination, 'dir');
  }
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(root, name), content);
  }
  const app = path.join(root, entryFile);
  const diagnostics = ts.getPreEmitDiagnostics(
    ts.createProgram([app], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      types: [],
      allowImportingTsExtensions: true,
      strict: true,
      noEmit: true,
    })
  );
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => root,
      getNewLine: () => '\n',
    })
  );
  const bundle = await build({
    entryPoints: [app],
    bundle: true,
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  return bundle.outputFiles[0].text;
}

test('native React anatomy lowering produces synthetic TypeScript without legacy emitter or CodeWriter', async (t) => {
  assert.equal(wiredLegacyTrap, true);
  for (const method of ['line', 'raw', 'capture', 'toString']) {
    t.mock.method(CodeWriter.prototype, method, () => {
      throw new Error('CodeWriter was reached by native React anatomy lowering');
    });
  }
  const beforeCalls = reactTrap.calls;
  const selectorIr = await authored(t, selectorSource, 'Selector');
  const deckIr = await authored(t, deckSource, 'Deck');

  for (const [name, ir] of [
    ['Selector', selectorIr],
    ['Deck', deckIr],
  ]) {
    const unit = analyzeComponent(ir, 'react');
    assert.equal(
      supportsLocalModule(unit, true, true),
      true,
      `${name} should be natively admitted`
    );
    const file = lowerLocalModule(unit, reactLocalBinding, {
      identifierExports: true,
      keyedChildren: true,
      anatomy: true,
    });
    assert.ok(file, `${name} should lower to a native AST SourceFile`);
    assertSyntheticTree(file);
    const printed = printFile(file);
    assert.equal(emitReact(ir), printed);
    assert.doesNotMatch(
      printed,
      /^  [^ ]/m,
      `${name} should print with 4-space native AST indentation`
    );
    assert.match(printed, /PartParticipant/);
    assert.match(printed, /createContext<PartDomain</);
    assert.match(printed, /bindViewEpoch/);
  }
  assert.equal(
    reactTrap.calls,
    beforeCalls,
    'Legacy emitReactModule must not run for admitted anatomy'
  );
  // Verify the subscription `parts` alias uses valid parenthesized readonly function-array syntax.
  const selectorCode = emitReact(selectorIr);
  assert.match(selectorCode, /type Data\d+ = readonly \(\(\) => SelectorParts\["choice"\]\)\[\];/);
});

test('anatomy admission has no predicate weakening across targets and excluded capabilities', async (t) => {
  assert.equal(wiredLegacyTrap, true);
  const selectorIr = await authored(t, selectorSource, 'Selector');
  for (const target of ['vue3', 'vue2', 'web-components']) {
    assert.equal(
      supportsLocalModule(analyzeComponent(selectorIr, target)),
      false,
      `${target} must not admit anatomy without its own native anatomy host`
    );
  }

  const cases = [
    [
      'focusable role with asFocusable',
      `import { asFocusable, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
       const fam = createAnatomyFamily('FocusFam', { roles: { root: {}, item: { focusSelf: true } } });
       export const Item = definePrototype({ name: 'focus-item', setup(def) {
         def.anatomy.claim(fam, { role: 'item' });
         const focus = asFocusable();
         def.expose.method('focusSelf', focus.focusSelf);
         return (view) => view.el('button', {}, ['x']);
       } });
       export default definePrototype({ name: 'focus-root', setup(def) {
         def.anatomy.claim(fam, { role: 'root' });
         return (view) => view.el('div', {}, [view.child(Item, { key: 'a', props: {} })]);
       } });`,
    ],
    [
      'non-anatomy capability alongside anatomy',
      `import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
       const fam = createAnatomyFamily('TrigFam', { roles: { root: {} } });
       export default definePrototype({ name: 'trig-root', setup(def) {
         def.anatomy.claim(fam, { role: 'root' });
         def.view.positioning({ x: 1, y: 2 });
         return (view) => view.el('button', {}, ['x']);
       } });`,
    ],
  ];

  // #2653 lowers input observers natively on every TypeScript host, so an anatomy part that
  // observes an input is admitted.
  const observed = await authored(
    t,
    `import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
       const fam = createAnatomyFamily('ObsFam', { roles: { root: { actions: { ping: [] } }, item: {} } });
       export default definePrototype({ name: 'obs-item', setup(def) {
         def.anatomy.claim(fam, { role: 'item' });
         const props = def.props.define({ disabled: { type: 'boolean', default: false } });
         const sync = def.action('sync', (run) => {
           run.anatomy.order.partsOf(fam, 'root').at(0).call('ping');
         });
         def.observe(props.disabled, sync);
         return (view) => view.el('button', {}, ['x']);
       } });`,
    'Observed'
  );
  assert.equal(supportsLocalModule(analyzeComponent(observed, 'react'), true, true), true);
  const observedCalls = reactTrap.calls;
  const observedCode = emitReact(observed);
  assert.equal(reactTrap.calls, observedCalls, 'input observer on anatomy must lower natively');
  assert.match(observedCode, /useInputPublication\(/);
  assert.match(observedCode, /\.partsOf\("root"\)/);

  const triggerAnatomy = await authored(
    t,
    `import { asTrigger, createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
     const fam = createAnatomyFamily('TrigFam', { roles: { root: {} } });
     export default definePrototype({ name: 'trig-root', setup(def) {
       def.anatomy.claim(fam, { role: 'root' });
       asTrigger();
       return (view) => view.el('button', {}, ['x']);
     } });`,
    'TriggerAnatomy'
  );
  assert.equal(
    supportsLocalModule(analyzeComponent(triggerAnatomy, 'react'), true, true),
    true,
    'anatomy with a native trigger lowers natively'
  );
  const triggerCalls = reactTrap.calls;
  const triggerCode = emitReact(triggerAnatomy);
  assert.equal(reactTrap.calls, triggerCalls, 'anatomy trigger must not reach legacy');
  assert.match(triggerCode, /new TriggerRoute\(\)/);
  assert.match(triggerCode, /\.attach\([^;]*undefined, \(\) => \$triggerRoute\.surface\);/);

  const nestedAnatomy = await authored(
    t,
    `import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
     const fam = createAnatomyFamily('NestFam', { roles: { root: {}, mid: {}, leaf: {} } });
     const Leaf = definePrototype({ name: 'nest-leaf', setup(def) {
       def.anatomy.claim(fam, { role: 'leaf' });
       return (view) => view.el('span', {}, ['leaf']);
     } });
     const Mid = definePrototype({ name: 'nest-mid', setup(def) {
       def.anatomy.claim(fam, { role: 'mid' });
       return (view) => view.el('div', {}, [view.child(Leaf, { key: 'l', props: {} })]);
     } });
     export default definePrototype({ name: 'nest-top', setup(def) {
       def.anatomy.claim(fam, { role: 'root' });
       return (view) => view.el('section', {}, [view.child(Mid, { key: 'm', props: {} })]);
     } });`,
    'NestedAnatomy'
  );
  assert.equal(
    supportsLocalModule(analyzeComponent(nestedAnatomy, 'react'), true, true),
    true,
    'recursive anatomy children lower natively'
  );
  const nestedCalls = reactTrap.calls;
  const nestedCode = emitReact(nestedAnatomy);
  assert.equal(reactTrap.calls, nestedCalls, 'recursive anatomy must not reach legacy');
  assert.doesNotMatch(nestedCode, /\$bindInputs/);
  assert.equal((nestedCode.match(/new PartParticipant/g) ?? []).length, 3);

  for (const [label, source] of cases) {
    const ir = await authored(t, source, 'Rejected');
    const unit = analyzeComponent(ir, 'react');
    assert.equal(
      supportsLocalModule(unit, true, true),
      false,
      `${label} must stay out of native admission`
    );
    const before = reactTrap.calls;
    assert.throws(
      () => emitReact(ir),
      (error) =>
        error?.name === 'ComponentIRDiagnostic' &&
        error.code === 'host-lowering' &&
        error.category === 'backend-missing' &&
        /no legacy fallback/.test(error.message),
      `${label} must be rejected without a legacy fallback`
    );
    assert.equal(reactTrap.calls, before);
  }
  const focusCall = await authored(
    t,
    `import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
     const fam = createAnatomyFamily('FocusCall', { roles: { root: {}, item: { focusSelf: true } } });
     export default definePrototype({ name: 'focus-call-root', setup(def) {
       def.anatomy.claim(fam, { role: 'root' });
       const go = def.action('go', (run) => {
         const items = run.anatomy.order.partsOf(fam, 'item');
         if (items.length > 0) items.at(0).focusSelf();
       });
       def.expose.action('go', go);
       return (view) => view.el('div', {}, []);
     } });`,
    'FocusCallRoot'
  );
  assert.equal(
    supportsLocalModule(analyzeComponent(focusCall, 'react'), true, true),
    true,
    'anatomy.focusSelf role call lowers natively'
  );
  const beforeFocusCall = reactTrap.calls;
  assert.match(emitReact(focusCall), /\.focusSelf\(/);
  assert.equal(reactTrap.calls, beforeFocusCall);
});

test('native React anatomy preserves shared owners, part calls, rollback, portals, and keyed lifetime in Chromium', async (t) => {
  assert.equal(wiredLegacyTrap, true);
  const beforeCalls = reactTrap.calls;
  const selectorIr = await authored(t, selectorSource, 'Selector');
  // Force discard() to fail after staging active and queuing target.call('mark').
  const ownerBody = selectorIr.components.find((body) => body.name === 'Group');
  const discardFn = ownerBody.behaviors.find(
    (fn) => fn.binding.id === ownerBody.actions.find((action) => action.name === 'discard').fn
  );
  assert.ok(discardFn.body.length > 0);
  discardFn.body.push({ kind: 'fail', reason: 'discard', source: discardFn.binding.source });

  const deckIr = await authored(t, deckSource, 'Deck');
  const selectorTs = emitReact(selectorIr);
  const deckTs = emitReact(deckIr);
  assert.equal(
    reactTrap.calls,
    beforeCalls,
    'Runtime test modules must come from native React emission'
  );

  const clientTsx = `import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal, flushSync } from 'react-dom';
import {
  Choice,
  Group,
  Indicator,
  type ChoiceHandle,
  type GroupHandle,
} from './Selector.ts';
import { Deck, type DeckHandle } from './Deck.ts';

interface State {
  rows: string[];
  disabled: string[];
  wrap: boolean;
  nested: boolean;
  portal: boolean;
  deck: {
    firstKey: string;
    secondKey: string;
    firstLabel: string;
    secondLabel: string;
    warmFirst: boolean;
  };
}

declare global {
  interface Window {
    anatomy: {
      readonly handle: GroupHandle;
      readonly choiceA: ChoiceHandle;
      readonly deck: DeckHandle;
      update(patch: Partial<State>): void;
      dispose(): void;
    };
  }
}

const groupStyle = (p: { readonly orderChanges: number }) => ({ zIndex: p.orderChanges });
const choiceStyle = (p: { readonly marks: number; readonly index: number }) => ({
  order: p.marks,
  zIndex: p.index,
});

const root = createRoot(document.getElementById('app')!);
const outerRef = createRef<GroupHandle>();
const choiceARef = createRef<ChoiceHandle>();
const deckRef = createRef<DeckHandle>();

let state: State = {
  rows: ['A', 'B', 'C'],
  disabled: ['B'],
  wrap: true,
  nested: true,
  portal: false,
  deck: {
    firstKey: 'a',
    secondKey: 'b',
    firstLabel: 'First',
    secondLabel: 'Second',
    warmFirst: true,
  },
};

function renderGroup(name: string, rows: string[]) {
  return (
    <Group
      key={name}
      ref={name === 'outer' ? outerRef : null}
      wrap={state.wrap}
      appearance={groupStyle}
    >
      <div id={name + '-rows'}>
        {rows.map((label) => (
          <Choice
            key={label}
            ref={name === 'outer' && label === 'A' ? choiceARef : null}
            label={label}
            disabled={state.disabled.includes(label)}
            appearance={choiceStyle}
          />
        ))}
      </div>
      <div id={name + '-value'}>
        <Indicator />
      </div>
      {name === 'outer' &&
        state.portal &&
        createPortal(
          <Choice key="Z" label="Z" appearance={choiceStyle} />,
          document.getElementById('portal')!
        )}
      {name === 'outer' && state.nested && renderGroup('inner', ['X', 'Y'])}
    </Group>
  );
}

function render() {
  flushSync(() =>
    root.render(
      <>
        {renderGroup('outer', state.rows)}
        {renderGroup('sibling', ['P', 'Q'])}
        <div id="deck">
          <Deck
            ref={deckRef}
            firstKey={state.deck.firstKey}
            secondKey={state.deck.secondKey}
            firstLabel={state.deck.firstLabel}
            secondLabel={state.deck.secondLabel}
            warmFirst={state.deck.warmFirst}
          />
        </div>
      </>
    )
  );
}

render();
window.anatomy = {
  get handle() {
    return outerRef.current!;
  },
  get choiceA() {
    return choiceARef.current!;
  },
  get deck() {
    return deckRef.current!;
  },
  update(patch) {
    state = { ...state, ...patch };
    render();
  },
  dispose() {
    root.unmount();
  },
};
`;

  const dir = await mkdtemp(path.join(tmpdir(), 'proto-react-anatomy-run-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const content = await typecheckAndBundle(
    dir,
    { 'Selector.ts': selectorTs, 'Deck.ts': deckTs, 'client.tsx': clientTsx },
    'client.tsx'
  );

  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.setContent('<main id="app"></main><aside id="portal"></aside>');
    await page.addScriptTag({ content });
    assert.deepEqual(errors, []);

    const settle = () =>
      page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      );
    const chosen = (name) => page.locator(`#${name}-value`).innerText();
    const button = (label) => page.getByRole('button', { name: label, exact: true });
    const changes = () =>
      page.locator('#outer-rows').evaluate((el) => Number(el.closest('section').style.zIndex));
    const rows = () =>
      page
        .locator('#outer-rows button')
        .evaluateAll((nodes) =>
          nodes.map((n) => [n.textContent, Number(n.style.zIndex), n.tabIndex])
        );
    const update = async (patch) => {
      await page.evaluate((p) => window.anatomy.update(p), patch);
      await settle();
    };
    const deckCards = () =>
      page.locator('#deck span').evaluateAll((nodes) => nodes.map((n) => n.textContent));

    await settle();
    assert.deepEqual(await rows(), [
      ['A', 0, 0],
      ['B', 1, -1],
      ['C', 2, -1],
    ]);
    assert.deepEqual(await Promise.all(['outer', 'inner', 'sibling'].map(chosen)), ['A', 'X', 'P']);
    const initialChanges = await changes();
    assert.ok(initialChanges >= 0);

    // Failed transaction rolls back staged active state and skips part call('mark').
    assert.equal(await page.evaluate(() => window.anatomy.handle.discard().status), 'failed');
    await settle();
    assert.equal(await chosen('outer'), 'A');
    assert.equal(await button('C').evaluate((el) => el.style.order), '0');

    // Part queries, calls, wrap, and Choice -> Group keydown forwarding.
    await page.evaluate(() => window.anatomy.handle.select('ArrowRight'));
    await settle();
    assert.equal(await chosen('outer'), 'C');
    assert.equal(await button('C').evaluate((el) => el.style.order), '1');

    await page.evaluate(() => window.anatomy.handle.select('ArrowRight'));
    await settle();
    assert.equal(await chosen('outer'), 'A');
    assert.equal(await button('A').evaluate((el) => el.style.order), '1');

    await button('A').focus();
    await page.keyboard.press('ArrowLeft');
    await settle();
    assert.equal(await chosen('outer'), 'C');
    assert.equal(await button('C').evaluate((el) => el.style.order), '2');

    await update({ wrap: false });
    await page.evaluate(() => window.anatomy.handle.select('ArrowRight'));
    await settle();
    assert.equal(await chosen('outer'), 'C');
    await page.evaluate(() => window.anatomy.handle.select('Home'));
    await settle();
    assert.equal(await chosen('outer'), 'A');
    await page.evaluate(() => window.anatomy.handle.select('ArrowLeft'));
    await settle();
    assert.equal(await chosen('outer'), 'A');
    assert.equal(await changes(), initialChanges);

    // Keyed reorder preserves DOM node + accumulated marks while updating indexOfSelf & orderChanges.
    const retainedC = await button('C').elementHandle();
    await update({ rows: ['C', 'A', 'B'] });
    assert.deepEqual(await rows(), [
      ['C', 0, -1],
      ['A', 1, 0],
      ['B', 2, -1],
    ]);
    assert.ok(
      await retainedC.evaluate((el) => el === document.querySelector('#outer-rows button'))
    );
    assert.equal(await retainedC.evaluate((el) => el.style.order), '3');
    assert.ok((await changes()) > initialChanges);

    // Keyed removal disconnects DOM node and triggers subscription reconcile.
    await page.evaluate(() => window.anatomy.handle.select('Home'));
    await settle();
    assert.equal(await chosen('outer'), 'C');
    await update({ rows: ['D', 'A', 'B'] });
    assert.equal(await retainedC.evaluate((el) => el.isConnected), false);
    assert.equal(await chosen('outer'), 'D');

    // Child-to-root part call reconciles after disabling the current item.
    await update({ disabled: ['B', 'D'] });
    await page.evaluate(() => window.anatomy.choiceA.notify());
    await settle();
    assert.equal(await chosen('outer'), 'A');

    // Nested and sibling owners remain isolated.
    await button('X').focus();
    await page.keyboard.press('End');
    await settle();
    assert.equal(await chosen('inner'), 'Y');
    await button('P').focus();
    await page.keyboard.press('End');
    await settle();
    assert.equal(await chosen('sibling'), 'Q');
    await update({ nested: false });
    assert.equal(await chosen('outer'), 'A');
    assert.equal(await chosen('sibling'), 'Q');

    // Empty parts + fresh re-addition.
    await update({ rows: [] });
    assert.equal(await chosen('outer'), '');
    await update({ rows: ['C'] });
    assert.equal(await chosen('outer'), 'C');
    assert.equal(await button('C').evaluate((el) => el.style.order), '0');

    // React portal child participates in the logical PartDomain.
    const beforePortal = await changes();
    await update({ portal: true });
    assert.equal(await page.locator('#portal button').innerText(), 'Z');
    assert.ok((await changes()) > beforePortal);
    await page.evaluate(() => window.anatomy.handle.select('End'));
    await settle();
    assert.equal(await chosen('outer'), 'Z');
    assert.equal(await page.locator('#portal button').evaluate((el) => el.style.order), '1');
    await update({ portal: false });
    assert.equal(await chosen('outer'), 'C');

    // Direct composed keyed children retain state across dynamic key reorder and enum prop updates.
    assert.deepEqual(await deckCards(), ['First:warm:0:0', 'Second:cool:1:0']);
    await page.evaluate(() => window.anatomy.deck.pingLabel('First'));
    await settle();
    assert.equal(await page.evaluate(() => window.anatomy.deck.lastPinged), 'First');
    assert.deepEqual(await deckCards(), ['First:warm:0:1', 'Second:cool:1:0']);
    const retainedFirstCard = await page.locator('#deck span').first().elementHandle();
    await update({
      deck: {
        firstKey: 'b',
        secondKey: 'a',
        firstLabel: 'Second',
        secondLabel: 'First',
        warmFirst: false,
      },
    });
    assert.ok(
      await retainedFirstCard.evaluate((el) => el === document.querySelectorAll('#deck span')[1])
    );
    assert.deepEqual(await deckCards(), ['Second:cool:0:0', 'First:cool:1:1']);

    await page.evaluate(() => window.anatomy.dispose());
    await settle();
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
