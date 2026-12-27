import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggleGroupRoot } from '@proto.ui/prototypes-base/toggle-group/root/proto';
import type {
  BrutalistToggleGroupSize,
  BrutalistToggleGroupRootExposes,
  BrutalistToggleGroupRootProps,
  BrutalistToggleGroupSpacing,
  BrutalistToggleGroupVariant,
} from './types';
import { TOGGLE_GROUP_VISUAL_CONTEXT, type BrutalistToggleGroupVisualContext } from './visual';

const VARIANTS = ['default', 'outline'] as const;
const SIZES = ['default', 'sm', 'lg'] as const;

export default definePrototype({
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
  name: 'brutalist-toggle-group-root',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: VARIANTS, empty: 'fallback', default: 'default' },
      size: { type: 'enum', options: SIZES, empty: 'fallback', default: 'default' },
      spacing: { type: 'number', empty: 'fallback', default: 1 },
    });
    const { orientation } = asToggleGroupRoot();
    const spacing = def.derive<number>('brutalistToggleGroupSpacing', (read) => {
      const raw = read.get(props.spacing);
      return raw === 0 || raw === 1 || raw === 2 ? raw : 1;
    });
    def.context.provide(TOGGLE_GROUP_VISUAL_CONTEXT, (read): BrutalistToggleGroupVisualContext => {
      const rawSize = read.get(props.size);
      const variant: BrutalistToggleGroupVariant =
        read.get(props.variant) === 'outline' ? 'outline' : 'default';
      const size: BrutalistToggleGroupSize =
        rawSize === 'sm' || rawSize === 'lg' ? rawSize : 'default';
      return {
        orientation: read.get(orientation),
        variant,
        size,
        spacing: read.get(spacing),
      };
    });
    def.rule({
      when: () => true,
      style: tw(
        'rounded-base border-2 border-black bg-secondary-background text-foreground shadow-[3px_3px_0_0_var(--pui-foreground)] flex w-fit min-w-0'
      ),
    });
    def.rule({
      when: (read) => read.get(spacing) === 0,
      style: tw('gap-0 p-0 border-0 bg-transparent'),
    });
    def.rule({
      when: (read) => read.get(spacing) === 1,
      style: tw('gap-1 p-2'),
    });
    def.rule({
      when: (read) => read.get(spacing) === 2,
      style: tw('gap-2 p-2'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col items-stretch'),
    });
    return (r) => r.slot();
  },
});
