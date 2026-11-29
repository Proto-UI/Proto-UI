import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxChips,
  type ComboboxChipsExposes,
  type ComboboxChipsProps as BaseComboboxChipsProps,
} from '@proto.ui/prototypes-base/combobox';
import { SHADCN_STYLE_IDS, setupShadcnStyleSelection, type ShadcnStyleProps } from '../style-scope';

export type ComboboxChipsProps = BaseComboboxChipsProps & ShadcnStyleProps;
export type { ComboboxChipsExposes };

export default definePrototype<ComboboxChipsProps, ComboboxChipsExposes>({
  name: 'shadcn-combobox-chips',
  modules: asComboboxChips.modules,
  setup(def) {
    const behavior = asComboboxChips();
    const style = setupShadcnStyleSelection(def, 'new-york-v4');
    def.feedback.style.use(
      tw(
        'flex min-h-9 flex-wrap items-center gap-1.5 border border-input bg-transparent px-2.5 py-1.5 text-sm shadow-xs transition-[color,box-shadow]'
      )
    );
    for (const id of SHADCN_STYLE_IDS) {
      const radius =
        id === 'lyra' || id === 'sera'
          ? 'rounded-none'
          : id === 'maia' || id === 'luma'
            ? 'rounded-[var(--pui-radius-2xl)]'
            : id === 'rhea'
              ? 'rounded-[var(--pui-radius-xl)]'
              : id === 'nova'
                ? 'rounded-lg'
                : 'rounded-md';
      def.rule({
        when: (w) => w.state(style).eq(id),
        intent: (i) => i.feedback.style.use(tw(radius)),
      });
    }
    return behavior.render;
  },
});
