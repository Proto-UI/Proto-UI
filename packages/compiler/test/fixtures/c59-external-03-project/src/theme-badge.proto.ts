import { definePrototype, tw } from '@proto.ui/core';
import { EXTERNAL_THEME_TONE_KEY } from './theme-context.ts';

export const ExternalThemeBadge = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'span' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline',
        vue3: 'inline',
        vue2: 'inline',
        'web-components': 'inline',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'external-theme-badge',
  setup(def) {
    const tone = def.state.string('tone', 'neutral');
    def.expose.state('tone', tone);
    def.context.subscribe(EXTERNAL_THEME_TONE_KEY, (_run, next) => {
      tone.set(next.tone);
    });
    def.lifecycle.onCreated((run) => {
      tone.set(run.context.read(EXTERNAL_THEME_TONE_KEY).tone);
    });
    def.rule({
      when: (w) => w.state(tone).eq('accent'),
      intent: (i) => i.feedback.style.use(tw('bg-primary')),
    });
    def.rule({
      when: (w) => w.state(tone).eq('neutral'),
      intent: (i) => i.feedback.style.use(tw('bg-muted')),
    });
    return (r) => r.slot();
  },
});
