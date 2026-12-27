import { definePrototype } from '@proto.ui/core';
import { EXTERNAL_THEME_TONE_KEY } from './theme-context.ts';

export const ExternalThemePanel = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'external-theme-panel',
  setup(def) {
    def.props.define({
      tone: { type: 'enum', options: ['neutral', 'accent'], empty: 'fallback' },
    });
    def.props.setDefaults({ tone: 'neutral' });
    def.context.provide(EXTERNAL_THEME_TONE_KEY, { tone: 'neutral' });
    def.lifecycle.onCreated((run) => {
      run.context.update(EXTERNAL_THEME_TONE_KEY, {
        tone: String(run.props.get().tone ?? 'neutral'),
      });
    });
    def.props.watch(['tone'], (run) => {
      run.context.update(EXTERNAL_THEME_TONE_KEY, {
        tone: String(run.props.get().tone ?? 'neutral'),
      });
    });
    return (r) => r.slot();
  },
});
