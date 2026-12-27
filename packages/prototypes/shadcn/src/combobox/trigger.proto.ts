import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxTrigger } from '@proto.ui/prototypes-base/combobox/trigger/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { PROFILES } from './profiles';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-combobox-trigger',
  setup(def) {
    const { disabled, focused, focusVisible } = asComboboxTrigger();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const scheme = def.meta.preference('preference.colorScheme');
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 min-w-8 items-center justify-center gap-1.5 border px-2 text-muted-foreground outline-none cursor-pointer transition-colors select-none'
      ),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const id = SHADCN_STYLE_IDS[i]!;
      def.rule({ when: (read) => read.get(style) === id, style: tw(PROFILES[id].trigger) });
      def.rule({
        when: (read) => read.get(style) === id && read.get(focusVisible),
        style: tw(PROFILES[id].focus),
      });
    }
    const dark = ['vega', 'nova', 'lyra', 'mira', 'new-york-v4'] as const;
    for (let i = 0; i < dark.length; i++) {
      const id = dark[i]!;
      def.rule({
        when: (read) => read.get(style) === id && read.get(scheme) === 'dark',
        style: tw('bg-input/30'),
      });
    }
    def.rule({
      when: (read) => read.get(focused) && !read.get(disabled),
      style: tw('bg-accent text-foreground'),
    });
    def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none cursor-not-allowed opacity-50'),
    });
    return (r) => r.slot();
  },
});
