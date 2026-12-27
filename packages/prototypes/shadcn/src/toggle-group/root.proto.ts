import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggleGroupRoot } from '@proto.ui/prototypes-base/toggle-group/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { type ShadcnStyleId } from '../style-scope/ids';
import {
  TOGGLE_GROUP_VISUAL_AXIS,
  type ShadcnToggleSize,
  type ShadcnToggleVariant,
  type ToggleGroupVisualContext,
} from './visual';

const ROOT_VARIANTS = ['default', 'outline'] as const;
const ROOT_SIZES = ['default', 'sm', 'lg'] as const;
const JOINED_OUTLINE_RADII = [
  ['maia', 'rounded-[var(--pui-radius-4xl)]'],
  ['luma', 'rounded-[var(--pui-radius-3xl)]'],
  ['sera', 'rounded-none'],
  ['rhea', 'rounded-[var(--pui-radius-2xl)]'],
] as const;

/** MIT shadcn-ui/ui@3d98900e: bases/base/ui/toggle-group.tsx, style-*.css
 * .cn-toggle-group, and independent new-york-v4/ui/toggle-group.tsx.
 * Modern default spacing is 2 (0.5rem); New York's separate default is 0.
 * Base alone owns orientation, keyboard navigation and group selection.
 */
const toggleGroupRoot = definePrototype({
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
  name: 'shadcn-toggle-group-root',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: ROOT_VARIANTS, default: 'default', empty: 'fallback' },
      size: { type: 'enum', options: ROOT_SIZES, default: 'default', empty: 'fallback' },
      spacing: { type: 'number', optional: true },
    });
    const { orientation } = asToggleGroupRoot();
    const scope = setupShadcnStyleScope04(def);
    const style = def.derive<ShadcnStyleId>('shadcnToggleGroupRootStyle', (read) => {
      const selected = read.get(scope);
      return selected === 'inherit' ? 'nova' : selected;
    });
    const spacing = def.derive<number>('toggleGroupVisualSpacing', (read) => {
      const raw = read.get(props.spacing);
      if (raw.kind === 'present' && (raw.value === 0 || raw.value === 1 || raw.value === 2))
        return raw.value;
      return read.get(style) === 'new-york-v4' ? 0 : 2;
    });

    def.context.provide(TOGGLE_GROUP_VISUAL_AXIS, (read): ToggleGroupVisualContext => {
      const rawSize = read.get(props.size);
      const variant: ShadcnToggleVariant =
        read.get(props.variant) === 'outline' ? 'outline' : 'default';
      const size: ShadcnToggleSize = rawSize === 'sm' || rawSize === 'lg' ? rawSize : 'default';
      return {
        orientation: read.get(orientation),
        variant,
        size,
        spacing: read.get(spacing),
      };
    });

    def.rule({
      when: () => true,
      style: tw('flex w-fit min-w-0 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row items-center'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col items-stretch'),
    });
    def.rule({
      when: (read) => read.get(spacing) === 0,
      style: tw('gap-0'),
    });
    def.rule({
      when: (read) => read.get(spacing) === 1,
      style: tw('gap-1'),
    });
    def.rule({
      when: (read) => read.get(spacing) === 2,
      style: tw('gap-2'),
    });
    def.rule({
      when: (read) =>
        read.get(spacing) === 0 &&
        read.get(props.variant) === 'outline' &&
        (read.get(style) === 'vega' || read.get(style) === 'new-york-v4'),
      style: tw('shadow-xs'),
    });
    def.rule({
      when: (read) => {
        const selected = read.get(style);
        return selected === 'new-york-v4' || selected === 'vega' || selected === 'mira';
      },
      style: tw('rounded-md'),
    });
    def.rule({
      when: (read) => read.get(style) === 'nova',
      style: tw('rounded-lg'),
    });
    def.rule({
      when: (read) => read.get(style) === 'nova' && read.get(props.size) === 'sm',
      style: tw('rounded-[min(var(--pui-radius-md),10px)]'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira' && read.get(props.size) === 'sm',
      style: tw('rounded-[min(var(--pui-radius-md),8px)]'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra',
      style: tw('rounded-none'),
    });
    for (let i = 0; i < JOINED_OUTLINE_RADII.length; i++) {
      const entry = JOINED_OUTLINE_RADII[i]!;
      const profile: ShadcnStyleId = entry[0];
      const radius = entry[1];
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(spacing) === 0 &&
          read.get(props.variant) === 'outline',
        style: tw(radius),
      });
    }
    return (r) => r.slot();
  },
});

export default toggleGroupRoot;
