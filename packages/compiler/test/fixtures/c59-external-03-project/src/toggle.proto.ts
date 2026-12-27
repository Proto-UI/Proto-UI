import { definePrototype, tw } from '@proto.ui/core';

export const ExternalToggle = definePrototype({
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
  },
  name: 'external-toggle',
  setup(def) {
    def.props.define({
      active: { type: 'boolean', empty: 'fallback' },
      defaultActive: { type: 'boolean', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ defaultActive: false, disabled: false });

    const active = def.state.bool('active', false);
    const disabled = def.state.bool('disabled', false);
    def.expose.state('active', active);
    def.expose.state('disabled', disabled);
    def.expose.event('activeChange', { payload: 'json' });

    def.lifecycle.onCreated((run) => {
      const p = run.props.get();
      active.set(run.props.isProvided('active') ? Boolean(p.active) : Boolean(p.defaultActive));
      disabled.set(Boolean(p.disabled));
    });
    def.props.watch(['active', 'disabled'], (run) => {
      const p = run.props.get();
      if (run.props.isProvided('active')) active.set(Boolean(p.active));
      disabled.set(Boolean(p.disabled));
    });

    def.rule({
      when: (w) => w.state(active).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-primary')),
    });
    def.rule({
      when: (w) => w.state(active).eq(false),
      intent: (i) => i.feedback.style.use(tw('bg-muted')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50')),
    });

    def.event.on('press.commit', (run) => {
      if (disabled.get()) return;
      const next = !active.get();
      if (!run.props.isProvided('active')) active.set(next);
      run.expose.emit('activeChange', { active: next });
    });

    return (r) => r.slot();
  },
});
