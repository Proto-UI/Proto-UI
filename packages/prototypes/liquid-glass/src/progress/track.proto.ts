import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressTrack } from '@proto.ui/prototypes-base/progress/track/proto';
import {
  LIQUID_GLASS_PROGRESS_CONTEXT,
  LIQUID_GLASS_PROGRESS_PROMINENCES,
  LIQUID_GLASS_PROGRESS_PROMINENCE_CHOICES,
  type LiquidGlassProgressProminence,
} from './shared';

const TRACK_PROMINENCE: Record<LiquidGlassProgressProminence, string> = {
  regular: 'h-2 bg-muted text-foreground ring-foreground/10',
  prominent: 'h-2.5 bg-muted text-foreground ring-primary/25',
  destructive: 'h-2 bg-muted text-foreground ring-destructive/25',
};

const progressTrack = definePrototype({
  name: 'liquid-glass-progress-track',
  setup(def) {
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: LIQUID_GLASS_PROGRESS_PROMINENCE_CHOICES,
        default: 'inherit',
        empty: 'fallback',
      },
      material: {
        type: 'enum',
        options: ['auto', 'opaque'] as const,
        default: 'auto',
        empty: 'fallback',
      },
    });
    asProgressTrack();
    const root = def.context.consumeOptional(LIQUID_GLASS_PROGRESS_CONTEXT);
    const prominence = def.derive<LiquidGlassProgressProminence>('prominence', (read) => {
      const choice = read.get(props.prominence);
      if (choice !== 'inherit') return choice;
      const inherited = read.get(root);
      return inherited.kind === 'some' ? inherited.value.prominence : 'regular';
    });

    def.rule({
      when: () => true,
      style: tw(
        'relative flex w-full items-center overflow-hidden rounded-full ring-1 ring-inset shadow-inner'
      ),
    });
    for (const level of LIQUID_GLASS_PROGRESS_PROMINENCES) {
      def.rule({
        when: (read) => read.get(prominence) === level,
        style: tw(TRACK_PROMINENCE[level]),
      });
    }

    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) => read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default progressTrack;
