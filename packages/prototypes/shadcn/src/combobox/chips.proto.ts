import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxChips } from '@proto.ui/prototypes-base/combobox/chips/proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-combobox-chips',
  setup(def) {
    asComboboxChips();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw(
        'flex min-h-9 flex-wrap items-center gap-1.5 border border-input bg-transparent px-2.5 py-1.5 text-sm shadow-xs transition-[color,box-shadow]'
      ),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const id = SHADCN_STYLE_IDS[i]!;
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
        when: (read) => read.get(style) === id,
        style: tw(radius),
      });
    }
    return (r) => r.slot();
  },
});
