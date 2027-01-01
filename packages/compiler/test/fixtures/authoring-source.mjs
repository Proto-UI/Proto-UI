import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { withRequests } from './authoring-anatomy/requests.mjs';

const examples = new URL('../../../../internal/compiler/examples/', import.meta.url);
const root = fileURLToPath(new URL('../../../../', import.meta.url));

function compileSource(entry, publicName, exportName, transform) {
  const file = fileURLToPath(entry);
  const config = fileURLToPath(new URL('tsconfig.json', entry));
  const program = createProtoProgram({
    rootNames: [file],
    currentDirectory: root,
    project: config,
    ...(transform && { sourceOverrides: { [file]: transform(readFileSync(file, 'utf8')) } }),
  });
  return {
    ...produceComponentIR(program, { fileName: file, publicName, exportName }),
    sourceProject: {
      file: config,
      sha256: createHash('sha256').update(readFileSync(config)).digest('hex'),
    },
  };
}

export function authoredSource(fileName, publicName, exportName = 'default', transform) {
  return compileSource(new URL(fileName, examples), publicName, exportName, transform);
}

export function authoredScrollSources() {
  const file = new URL('./authoring-presentation/presentation.proto.ts.txt', import.meta.url);
  const scrollBox = authoredSource(file, 'ScrollBox', 'ScrollBox');
  assert.equal(scrollBox.status, 'produced', JSON.stringify(scrollBox.diagnostics));
  const horizontalScroll = authoredSource(file, 'HorizontalScroll', 'HorizontalScroll');
  assert.equal(horizontalScroll.status, 'produced', JSON.stringify(horizontalScroll.diagnostics));
  const chatBox = authoredSource(file, 'ChatBox', 'ChatBox');
  assert.equal(chatBox.status, 'produced', JSON.stringify(chatBox.diagnostics));
  return { scrollBox, horizontalScroll, chatBox };
}

export function authoredContextSource(publicName = 'LevelOwner', exportName = 'default') {
  return compileSource(
    new URL('./authoring-context/owner.proto.ts.txt', import.meta.url),
    publicName,
    exportName
  );
}

export function authoredContextCommitSource() {
  return compileSource(
    new URL('./authoring-context-commit/owner.proto.ts.txt', import.meta.url),
    'SpanOwner',
    'default'
  );
}

export function authoredContextNoteSource() {
  return compileSource(
    new URL('./authoring-context-note/owner.proto.ts.txt', import.meta.url),
    'NoteOwner',
    'default'
  );
}

export function authoredKeyedTaskSource() {
  return compileSource(
    new URL('./authoring-keyed-tasks/owner.proto.ts.txt', import.meta.url),
    'KeyedTaskOwner',
    'default'
  );
}

export function authoredTaskPolicySource() {
  return compileSource(
    new URL('./authoring-task-policies/owner.proto.ts.txt', import.meta.url),
    'PolicyReader',
    'default'
  );
}

export function authoredVueTaskPolicySource() {
  return compileSource(
    new URL('./authoring-vue-task-policies/owner.proto.ts.txt', import.meta.url),
    'PropTaskPolicies',
    'default'
  );
}

export function authoredPairSource() {
  return compileSource(
    new URL('./authoring-pair/owner.proto.ts.txt', import.meta.url),
    'PairReader',
    'default'
  );
}

export function authoredSyncRetirementSource() {
  return compileSource(
    new URL('./authoring-sync-retirement/owner.proto.ts.txt', import.meta.url),
    'SyncTree',
    'default'
  );
}

export function authoredBadgeSource() {
  const result = authoredSource('readonly-badge.proto.ts.txt', 'AuthoringBadge');
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result;
}

export function authoredEqualsSource() {
  return compileSource(
    new URL('./authoring-equals/parity.proto.ts.txt', import.meta.url),
    'EqualsParity',
    'default'
  );
}

export function authoredUtf16OrderSource() {
  return compileSource(
    new URL('./authoring-utf16-order/order.proto.ts.txt', import.meta.url),
    'Utf16Order',
    'default'
  );
}

export function authoredBidiTextSource() {
  return compileSource(
    new URL('./authoring-bidi-text/text.proto.ts.txt', import.meta.url),
    'BidiText',
    'default'
  );
}

export function authoredTransitionSource() {
  return compileSource(
    new URL('./authoring-transition/transition.proto.ts.txt', import.meta.url),
    'AuthoringTransition',
    'default'
  );
}

export function authoredCreatedSource() {
  return compileSource(
    new URL('./authoring-created/created.proto.ts.txt', import.meta.url),
    'SynchronousCreated',
    'default'
  );
}

export function authoredControlledSwitchSource() {
  const result = compileSource(
    new URL('./authoring-controlled-switch/switch.proto.ts.txt', import.meta.url),
    'ControlledSwitch',
    'default'
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result;
}

export function authoredShelfSource() {
  const result = compileSource(
    new URL('./authoring-shelf/shelf.proto.ts.txt', import.meta.url),
    'Shelf',
    'default'
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result;
}

export function authoredFlutterCompositeSource() {
  const result = compileSource(
    new URL('./authoring-flutter-composite/composite.proto.ts.txt', import.meta.url),
    'CompositeProbe',
    'default'
  );
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result;
}

export function authoredContextRelaySource() {
  return compileSource(
    new URL('./authoring-context-relay/owner.proto.ts.txt', import.meta.url),
    'RelayOwner',
    'default'
  );
}

export function authoredContextTaskSource() {
  return compileSource(
    new URL('./authoring-context-task/owner.proto.ts.txt', import.meta.url),
    'LevelTaskOwner',
    'default'
  );
}

export function authoredHostBinding(name) {
  return compileSource(
    new URL('./authoring-host-bindings/bindings.proto.ts.txt', import.meta.url),
    name,
    name
  );
}

/** A roving list owner or member from the roving fixture. */
export function authoredRovingSource(name = 'RovingList', publicName = name) {
  return compileSource(
    new URL('./authoring-roving/roving.proto.ts.txt', import.meta.url),
    publicName,
    name
  );
}

/** The part of an official library, with the project that its package uses. */
export function officialPart(id, exportName) {
  const file = resolve(root, `packages/prototypes/${id.replace('/', '/src/')}.proto.ts`);
  const program = createProtoProgram({
    rootNames: [file],
    project: resolve(root, 'tsconfig.json'),
  });
  return produceComponentIR(program, { fileName: file, exportName, publicName: 'Part' });
}

/** The default export is the component that holds the list and a row in one module. */
export function authoredParts(name) {
  return compileSource(
    new URL('./authoring-parts/rows.proto.ts.txt', import.meta.url),
    name === 'default' ? 'Rows' : name,
    name
  );
}

export const authoredCaption = (name) =>
  compileSource(new URL('./authoring-parts/captions.proto.ts.txt', import.meta.url), name, name);

export const authoredBubble = (name) =>
  compileSource(new URL('./authoring-parts/bubble.proto.ts.txt', import.meta.url), name, name);

/** A region that is asked for its context menu. */
export const authoredMenuRegion = () =>
  compileSource(
    new URL('./authoring-pointer/menu-region.proto.ts.txt', import.meta.url),
    'MenuRegion',
    'default'
  );

/** A root that counts how often the focus goes elsewhere. */
export const authoredWatcher = () =>
  compileSource(
    new URL('./authoring-parts/bubble.proto.ts.txt', import.meta.url),
    'Watcher',
    'Bubble',
    (text) =>
      text.replace(
        `{ role: 'root' });`,
        `{ role: 'root' });
    const left = def.state.define<number>('left', { initialize: () => 0 });
    def.expose.state('left', left);
    const count = def.action<[], void>('count', (run) => run.set(left, run.get(left) + 1));
    def.view.boundary({ onFocusOutside: count });`
      )
  );

/** What the native consumer joins from separate files, by the names of the modules. */
export const authoredSeparately = () => [
  ...['Frame', 'Caption', 'Entry'].map((name) => [name, authoredCaption(name)]),
  ...['Bubble', 'Pin', 'Panel'].map((name) => [name, authoredBubble(name)]),
  ['Watcher', authoredWatcher()],
  ['MenuRegion', authoredMenuRegion()],
];

/** The selector whose owner also asks a choice for an answer. */
export const authoredRequests = (name) =>
  compileSource(
    new URL('./authoring-anatomy/selector.proto.ts.txt', import.meta.url),
    name === 'default' ? 'Selector' : name,
    name,
    withRequests
  );

export function authoredSelector(name) {
  return compileSource(
    new URL('./authoring-anatomy/selector.proto.ts.txt', import.meta.url),
    name === 'default' ? 'Selector' : name,
    name
  );
}

export function authoredLiteral() {
  return compileSource(
    new URL('./authoring-literal/tone.proto.ts.txt', import.meta.url),
    'TonePicker',
    'default'
  );
}
