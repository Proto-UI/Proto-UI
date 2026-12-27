import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressIndicator } from '@proto.ui/prototypes-base/progress/indicator/proto';
import {
  DUOSTRAP_PROGRESS_CONTEXT,
  DUOSTRAP_PROGRESS_VARIANTS,
  type DuostrapProgressVariant,
} from './context';

const VARIANT_OPTIONS = ['default', 'info', 'success', 'warning', 'danger', 'inherit'] as const;

const VARIANT_GRADIENTS: Record<DuostrapProgressVariant, string> = {
  default: 'bg-[#0e90d2_linear-gradient(#149bdf,#0480be)_0_0_repeat-x]',
  info: 'bg-[#49afcd_linear-gradient(#5bc0de,#2f96b4)_0_0_repeat-x]',
  success: 'bg-[#5eb95e_linear-gradient(#62c462,#57a957)_0_0_repeat-x]',
  warning: 'bg-[#faa732_linear-gradient(#fbb450,#f89406)_0_0_repeat-x]',
  danger: 'bg-[#dd514c_linear-gradient(#ee5f5b,#c43c35)_0_0_repeat-x]',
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
  name: 'duostrap-progress-indicator',
  setup(def) {
    const { indeterminate } = asProgressIndicator();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: VARIANT_OPTIONS,
        default: 'inherit',
        empty: 'fallback',
      },
    });
    const inheritedVariant = def.context.consumeOptional(DUOSTRAP_PROGRESS_CONTEXT);
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    const variant = def.derive<DuostrapProgressVariant>('duostrapProgressVariant', (read) => {
      const own = read.get(props.variant);
      if (own !== 'inherit') return own;
      const ctx = read.get(inheritedVariant);
      if (ctx.kind === 'some') {
        const inherited = ctx.value.variant;
        if (
          inherited === 'default' ||
          inherited === 'info' ||
          inherited === 'success' ||
          inherited === 'warning' ||
          inherited === 'danger'
        )
          return inherited;
      }
      return 'default';
    });

    def.rule({
      when: () => true,
      style: tw(
        'block h-full box-border text-[12px] text-center text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] shadow-[inset_0_-1px_0_rgb(0_0_0/15%)] transition-none'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw('transition-[width] duration-600 ease-[cubic-bezier(0.25,0.1,0.25,1)]'),
    });
    for (let i = 0; i < DUOSTRAP_PROGRESS_VARIANTS.length; i++) {
      const name = DUOSTRAP_PROGRESS_VARIANTS[i]!;
      def.rule({
        when: (read) => read.get(variant) === name,
        style: tw(VARIANT_GRADIENTS[name]),
      });
    }
    // The retained width token and Base percentage State remain the sole target.
    def.rule({
      when: (read) => !read.get(indeterminate),
      style: tw('float-left w-[calc(var(--pui-percentage)*1%)]'),
    });
    def.rule({
      when: (read) => read.get(indeterminate),
      style: tw('w-1/3 ms-auto me-auto opacity-80'),
    });
    return (r) => r.slot();
  },
});

export default progressIndicator;
