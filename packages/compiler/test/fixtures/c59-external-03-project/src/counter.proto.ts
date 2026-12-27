import { definePrototype, tw } from '@proto.ui/core';

export const ExternalCounter = definePrototype({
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
  name: 'external-counter',
  setup(def) {
    def.props.define({
      step: { type: 'number', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
      label: { type: 'string', empty: 'fallback' },
    });
    def.props.setDefaults({ step: 1, disabled: false });

    const count = def.state.numberDiscrete('count', 0);
    const disabled = def.state.bool('disabled', false);
    def.expose.state('count', count);
    def.expose.state('disabled', disabled);
    def.expose.event('countChange', { payload: 'json' });

    def.lifecycle.onCreated((run) => {
      disabled.set(Boolean(run.props.get().disabled));
    });
    def.props.watch(['disabled'], (run) => {
      disabled.set(Boolean(run.props.get().disabled));
    });

    def.rule({
      when: (w) => w.state(count).gte(1),
      intent: (i) => i.feedback.style.use(tw('text-primary')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50')),
    });

    def.event.on('press.commit', (run) => {
      if (disabled.get()) return;
      const step = Number(run.props.get().step ?? 1);
      const next = count.get() + step;
      count.set(next);
      run.expose.emit('countChange', { count: next });
    });

    return (r) => r.slot();
  },
});
