import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggleGroupRoot } from '@proto.ui/prototypes-base/toggle-group/root/proto';
import { TOGGLE_GROUP_VISUAL_AXIS, type DuostrapToggleGroupVisualContext } from './visual';
import type { DuostrapToggleGroupSize, DuostrapToggleGroupVariant } from './types';

const VARIANTS = ['default', 'primary', 'warning', 'danger', 'success', 'info', 'inverse'] as const;
const SIZES = ['default', 'large', 'small', 'mini'] as const;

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
  name: 'duostrap-toggle-group-root',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: VARIANTS, default: 'default', empty: 'fallback' },
      size: { type: 'enum', options: SIZES, default: 'default', empty: 'fallback' },
    });
    const { orientation } = asToggleGroupRoot();

    def.context.provide(TOGGLE_GROUP_VISUAL_AXIS, (read): DuostrapToggleGroupVisualContext => {
      const rawVariant = read.get(props.variant);
      const rawSize = read.get(props.size);
      const variant: DuostrapToggleGroupVariant =
        rawVariant === 'primary' ||
        rawVariant === 'warning' ||
        rawVariant === 'danger' ||
        rawVariant === 'success' ||
        rawVariant === 'info' ||
        rawVariant === 'inverse'
          ? rawVariant
          : 'default';
      const size: DuostrapToggleGroupSize =
        rawSize === 'large' || rawSize === 'small' || rawSize === 'mini' ? rawSize : 'default';
      return {
        orientation: read.get(orientation) === 'vertical' ? 'vertical' : 'horizontal',
        variant,
        size,
      };
    });

    def.rule({
      when: () => true,
      style: tw('relative flex min-w-0 w-fit whitespace-nowrap'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col'),
    });
    return (r) => r.slot();
  },
});

export default toggleGroupRoot;
