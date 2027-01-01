import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asRadioGroupItem } from '@proto.ui/prototypes-base/radio-group/item/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import { RADIO_GROUP_VISUAL } from './visual';
import type { ShadcnRadioGroupItemExposes, ShadcnRadioGroupItemProps } from './types';

// Eight modern `.cn-radio-group-item` recipes at fixed upstream 3d98900e.
// border is a common component class in bases/base/ui/radio-group.tsx.
const ITEM_SURFACE: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4':
    'size-4 rounded-full border-input text-primary shadow-xs transition-[color,box-shadow]',
  vega: 'size-4 rounded-full border-input bg-transparent transition-shadow',
  nova: 'size-4 rounded-full border-input bg-transparent transition-shadow',
  maia: 'size-4 rounded-full border-input bg-transparent transition-shadow',
  lyra: 'size-4 rounded-full border-input bg-transparent transition-shadow',
  mira: 'size-4 rounded-full border-input bg-transparent transition-shadow',
  luma: 'size-4 rounded-full border-transparent bg-input/90 transition-shadow',
  sera: 'size-4.5 rounded-full border-input bg-transparent transition-shadow',
  rhea: 'size-4 rounded-[var(--pui-radius-2xl)] border-transparent bg-input/90 transition-shadow',
};
const ITEM_CHECKED: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'text-primary',
  vega: 'border-primary bg-primary text-primary-foreground',
  nova: 'border-primary bg-primary text-primary-foreground',
  maia: 'border-primary bg-primary text-primary-foreground',
  lyra: 'border-primary bg-primary text-primary-foreground',
  mira: 'border-primary bg-primary text-primary-foreground',
  luma: 'bg-primary text-primary-foreground',
  sera: 'border-foreground',
  rhea: 'bg-primary text-primary-foreground',
};
const ITEM_FOCUS: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'border-ring ring-[3px] ring-ring/50',
  vega: 'border-ring ring-3 ring-ring/50',
  nova: 'border-ring ring-3 ring-ring/50',
  maia: 'border-ring ring-3 ring-ring/50',
  lyra: 'border-ring ring-3 ring-ring/50',
  mira: 'border-ring ring-3 ring-ring/50',
  luma: 'border-ring ring-3 ring-ring/30',
  sera: 'border-ring ring-2 ring-ring/30',
  rhea: 'border-ring ring-3 ring-ring/30',
};

export default definePrototype({
  name: 'shadcn-radio-group-item',
  setup(def) {
    const { checked, disabled, focusVisible } = asRadioGroupItem();
    const style = setupShadcnStyleSelection04(def, 'nova');
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.context.provide(RADIO_GROUP_VISUAL, (read) => ({ style: read.get(style) }));
    def.rule({
      when: () => true,
      style: tw(
        'flex items-center justify-center aspect-square shrink-0 border outline-none cursor-pointer'
      ),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({ when: (read) => read.get(style) === profile, style: tw(ITEM_SURFACE[profile]) });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(checked),
        style: tw(ITEM_CHECKED[profile]),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(focusVisible),
        style: tw(ITEM_FOCUS[profile]),
      });
    }
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('cursor-not-allowed opacity-50'),
    });
    // New York stays outlined while checked. The others fill the checked surface, so only their
    // empty one takes the dark tint; Luma, Sera and Rhea have a surface of their own.
    def.rule({
      when: (read) =>
        read.get(colorScheme) === 'dark' &&
        read.get(style) !== 'luma' &&
        read.get(style) !== 'sera' &&
        read.get(style) !== 'rhea' &&
        (read.get(style) === 'new-york-v4' || !read.get(checked)),
      style: tw('bg-input/30'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<ShadcnRadioGroupItemProps, ShadcnRadioGroupItemExposes>;
