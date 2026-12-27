import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressTrack } from '@proto.ui/prototypes-base/progress/track/proto';
import { LIQUID_GLASS_PROGRESS_CONTEXT, type LiquidGlassProgressProminence } from './context';

const TRACK_PROMINENCE_CHOICES = ['regular', 'prominent', 'destructive', 'inherit'] as const;
const MATERIAL_MODES = ['auto', 'opaque'] as const;

const progressTrack = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-progress-track',
  setup(def) {
    asProgressTrack();
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: TRACK_PROMINENCE_CHOICES,
        default: 'inherit',
        empty: 'fallback',
      },
      material: {
        type: 'enum',
        options: MATERIAL_MODES,
        default: 'auto',
        empty: 'fallback',
      },
    });
    const inheritedContext = def.context.consumeOptional(LIQUID_GLASS_PROGRESS_CONTEXT);
    const prominence = def.derive<LiquidGlassProgressProminence>(
      'liquidGlassProgressProminence',
      (read) => {
        const explicit = read.get(props.prominence);
        if (explicit !== 'inherit') return explicit;
        const context = read.get(inheritedContext);
        return context.kind === 'some' ? context.value.prominence : 'regular';
      }
    );
    def.rule({
      when: () => true,
      style: tw(
        'relative flex w-full items-center overflow-hidden rounded-full ring-1 ring-inset shadow-inner'
      ),
    });
    def.rule({
      when: (read) => read.get(prominence) === 'regular',
      style: tw('h-2 bg-muted text-foreground ring-foreground/10'),
    });
    def.rule({
      when: (read) => read.get(prominence) === 'prominent',
      style: tw('h-2.5 bg-muted text-foreground ring-primary/25'),
    });
    def.rule({
      when: (read) => read.get(prominence) === 'destructive',
      style: tw('h-2 bg-muted text-foreground ring-destructive/25'),
    });
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) => read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    return (r) => r.slot();
  },
});

export default progressTrack;
