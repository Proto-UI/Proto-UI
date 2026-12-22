import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asLabelRoot } from '@proto.ui/prototypes-base/label/proto';

export type LiquidGlassLabelTone = 'primary' | 'secondary';

const LABEL_TONES = ['primary', 'secondary'] as const;

export default definePrototype({
  name: 'liquid-glass-label-root',
  setup(def) {
    asLabelRoot();
    const props = def.props.define({
      tone: { type: 'enum', options: LABEL_TONES, default: 'primary', empty: 'fallback' },
    });
    // Plain control labels belong to the content layer (no glass plate) and use
    // crisp theme ink roles so reduced-transparency and high-contrast stay legible.
    def.rule({
      when: () => true,
      style: tw(
        'flex w-fit max-w-full items-center gap-2 font-sans text-sm font-medium leading-snug text-start break-words'
      ),
    });
    def.rule({
      when: (read) => read.get(props.tone) === 'primary',
      style: tw('text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.tone) === 'secondary',
      style: tw('text-muted-foreground'),
    });
    return (r) => r.el('span', {}, [r.slot()]);
  },
});
