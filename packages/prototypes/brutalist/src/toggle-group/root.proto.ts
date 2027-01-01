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
    // One frame holds the choices. Only spaced outline items are keys of their own.
    const keys = def.derive<boolean>(
      'brutalistToggleGroupKeys',
      (read) => read.get(props.variant) === 'outline' && read.get(spacing) !== 0
    );
    def.rule({
      when: () => true,
      style: tw('flex w-fit min-w-0'),
    });
    def.rule({
      when: (read) => !read.get(keys),
      style: tw(
        'rounded-base border-2 border-black bg-secondary-background text-foreground shadow-[2px_2px_0_0_#000]'
      ),
    });
    def.rule({
      when: (read) => !read.get(keys) && read.get(spacing) === 1,
      style: tw('gap-0.5 p-0.5'),
    });
    def.rule({
      when: (read) => !read.get(keys) && read.get(spacing) === 2,
      style: tw('gap-1.5 p-0.5'),
    });
    def.rule({
      when: (read) => read.get(keys) && read.get(spacing) === 1,
      style: tw('gap-2'),
    });
    def.rule({
      when: (read) => read.get(keys) && read.get(spacing) === 2,
      style: tw('gap-3'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col items-stretch'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
