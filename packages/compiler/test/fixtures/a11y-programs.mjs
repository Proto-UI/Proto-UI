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
      return (view) => view.el('button');
    },
  });
`;

const pressableLabel = `
  import { asControlLabel, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({
    name: 'a11y-pressable-label',
    setup(def) {
      const count = def.state.define<number>('count', { initialize: () => 0 });
      asControlLabel().label({ naming: true, activation: true });
      const add = def.action('add', (run) => { run.set(count, run.get(count) + 1); });
      def.event.on('press.commit', add);
      def.expose.state('count', count);
      return (view) => view.el('button', {}, ['Enable alerts']);
    },
  });
`;

const panel = `
  import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
  export default definePrototype({
    name: 'a11y-panel',
    setup(def) {
      const closed = def.state.define<boolean>('closed', { initialize: () => true });
      asAccessible().state('hidden', closed);
      const toggle = def.action('toggle', (run) => { run.set(closed, !run.get(closed)); });
      def.expose.action('toggle', toggle);
      return (view) => view.el('div', {}, [view.el('button', {}, ['Inside'])]);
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

/** Two independent booleans: false is a value; a disabled guard withdraws the attribute. */
export const guardedMultiSelectableSource = `
import { asAccessible, definePrototype } from '@proto.ui/core/authoring';
export const GuardedListbox = definePrototype({
  name: 'guarded-multi-selectable',
  setup(def) {
    const props = def.props.define({
      enabled: { type: 'boolean', default: false },
      value: { type: 'boolean', default: false },
      label: { type: 'string', default: 'Options' },
    });
    const accessible = asAccessible();
    accessible.role('listbox');
    accessible.name(props.label);
    accessible.state('multiSelectable', props.value, { when: props.enabled });
    return (r) => r.el('div', {}, ['Options']);
  },
});
export default GuardedListbox;
`;
export const guardedMultiSelectableProgram = () =>
  produce('GuardedListbox', 'default', guardedMultiSelectableSource);
