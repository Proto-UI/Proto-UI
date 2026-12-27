import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressIndicator } from '@proto.ui/prototypes-base/progress/indicator/proto';
import {
  LIQUID_GLASS_PROGRESS_CONTEXT,
  LIQUID_GLASS_PROGRESS_PROMINENCES,
  type LiquidGlassProgressProminence,
} from './context';

const PROMINENCE_OPTIONS = ['regular', 'prominent', 'destructive', 'inherit'] as const;

const INDICATOR_PROMINENCE: Record<LiquidGlassProgressProminence, string> = {
  regular: 'bg-primary',
  prominent: 'bg-primary shadow-xs',
  destructive: 'bg-destructive',
};

const progressIndicator = definePrototype({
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
  name: 'liquid-glass-progress-indicator',
  setup(def) {
    const { indeterminate } = asProgressIndicator();
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: PROMINENCE_OPTIONS,
        default: 'inherit',
        empty: 'fallback',
      },
    });
    const inherited = def.context.consumeOptional(LIQUID_GLASS_PROGRESS_CONTEXT);
    const prominence = def.derive<LiquidGlassProgressProminence>(
      'liquidGlassProgressProminence',
      (read) => {
        const explicit = read.get(props.prominence);
        if (explicit !== 'inherit') return explicit;
        const context = read.get(inherited);
        return context.kind === 'some' ? context.value.prominence : 'regular';
      }
    );
    def.rule({
      when: () => true,
      style: tw('block h-full rounded-full transition-[width] duration-300 ease-in-out'),
    });
    for (let i = 0; i < LIQUID_GLASS_PROGRESS_PROMINENCES.length; i++) {
      const level = LIQUID_GLASS_PROGRESS_PROMINENCES[i]!;
      def.rule({
        when: (read) => read.get(prominence) === level,
        style: tw(INDICATOR_PROMINENCE[level]),
      });
    }
    def.rule({
      when: (read) => !read.get(indeterminate),
      style: tw('w-[calc(var(--pui-percentage)*1%)]'),
    });
    def.rule({
      when: (read) => read.get(indeterminate),
      style: tw('w-1/3 ms-auto me-auto opacity-80'),
    });
    return (r) => r.slot();
  },
});

export default progressIndicator;
