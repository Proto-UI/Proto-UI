import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';

const fileName = fileURLToPath(
  new URL('./authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(new URL('./authoring-traits/tsconfig.json', import.meta.url));

const button = `
  import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({
    rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } },
    name: 'a11y-button',
    setup(def) {
      const props = def.props.define({ disabled: { type: 'boolean', default: false } });
      const on = def.state.define<boolean>('on', { initialize: () => false });
      const title = def.derive<'Mute'>('title', () => 'Mute');
      const accessible = asAccessible();
      accessible.role('button');
      accessible.name(title);
      accessible.state('pressed', on);
      accessible.state('disabled', props.disabled);
      const flip = def.action('flip', (run) => { run.set(on, !run.get(on)); });
      def.event.on('press.commit', flip);
      def.expose.state('on', on);
      return () => null;
    },
  });
`;

const pressableLabel = `
  import { asControlLabel, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({
    rootSurface: { resolution: { kind: 'declared', tag: 'button' }, layout: { kind: 'explicit', targets: { react: 'inline-block', vue3: 'inline-block', vue2: 'inline-block', 'web-components': 'inline-block', gpui: 'box', flutter: 'box' } } },
    name: 'a11y-pressable-label',
    setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      asControlLabel().label({ naming: true, activation: true });
      const add = def.action('add', (run) => { run.set(count, run.get(count) + 1); });
      def.event.on('press.commit', add);
      def.expose.state('count', count);
      return () => 'Enable alerts';
    },
  });
`;

const panel = `
  import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block', gpui: 'box', flutter: 'box' } } },
    name: 'a11y-panel',
    setup(def) {
      const closed = def.state.define<boolean>('closed', { initialize: () => true });
      asAccessible().state('hidden', closed);
      const toggle = def.action('toggle', (run) => { run.set(closed, !run.get(closed)); });
      def.expose.action('toggle', toggle);
      return (view) => view.el('button', {}, ['Inside']);
    },
  });
`;

function produce(publicName, exportName, source) {
  const program = createProtoProgram({
    rootNames: [fileName],
    project,
    ...(source && { sourceOverrides: { [fileName]: source } }),
  });
  const result = produceComponentIR(program, { fileName, publicName, exportName });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

/** An accessible stateful button, a panel that hides itself, the authored label, and a label that is itself a pressable button. */
export const a11yPrograms = () => ({
  button: produce('MuteButton', 'default', button),
  panel: produce('ClosedPanel', 'default', panel),
  label: produce('Label', 'Label'),
  pressableLabel: produce('PressLabel', 'default', pressableLabel),
});
