import { definePrototype, tw } from '@proto.ui/core/authoring';

export default definePrototype({
  name: 'toggle',
  setup(def) {
    const props = def.props.define({
      // Passing `active` makes the instance controlled for its whole life.
      active: { type: 'boolean', optional: true, controlMode: 'fixed-instance' },
      defaultActive: { type: 'boolean', default: false },
      disabled: { type: 'boolean', default: false },
      label: { type: 'string', default: '' },
    });
    const localActive = def.state.define<boolean>('localActive', {
      initialize: (read) => read.get(props.defaultActive),
    });
    const active = def.derive('active', (read) => {
      const input = read.get(props.active);
      return input.kind === 'present' ? input.value : read.get(localActive);
    });
    const activeChange = def.expose.event<{ active: boolean }>('activeChange');

    const activate = def.action('activate', (run) => {
      if (run.get(props.disabled)) return;
      const next = !run.get(active);
      if (run.get(props.active).kind === 'omitted') run.set(localActive, next);
      // A controlled instance only asks. Its owner commits the new value.
      run.emit(activeChange, { active: next });
    });

    def.expose.state('active', active);
    def.expose.state('disabled', props.disabled);
    def.expose.action('activate', activate);
    def.event.on('press.commit', activate);

    // The button's text carries its name and its state, so both reach assistive technology.
    return (renderer) =>
      renderer.el('button', { style: tw('toggle') }, [
        renderer.get(props.label),
        ' ',
        renderer.get(active) ? 'On' : 'Off',
      ]);
  },
});
