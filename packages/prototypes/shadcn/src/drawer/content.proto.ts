import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDrawerContent } from '@proto.ui/prototypes-base/drawer/content/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { DRAWER_EASING, DRAWER_TIMING } from './motion';
import { DRAWER_CONTENT, DRAWER_INSET } from './recipes';

const BORDER = [
  ['top', 'border-b border-border'],
  ['bottom', 'border-t border-border'],
  ['left', 'border-r border-border'],
  ['right', 'border-l border-border'],
] as const;
const RADIUS = [
  ['top', 'rounded-b-xl'],
  ['bottom', 'rounded-t-xl'],
  ['left', 'rounded-r-xl'],
  ['right', 'rounded-l-xl'],
] as const;
/** The profiles that draw their panel inside of a transparent margin. */
const INSET = ['maia', 'mira', 'luma', 'rhea'] as const;

const drawerContent = definePrototype({
  name: 'shadcn-drawer-content',
  setup(def) {
    const { side } = setupDrawerContent(def, {
      timing: DRAWER_TIMING,
      easing: DRAWER_EASING,
      maximum: { unit: 'available-minus-root-text', value: 6 },
    });
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({ when: (read) => read.get(style) === profile, style: DRAWER_CONTENT[profile] });
    }
    const inset = def.declareDecoration();
    for (let i = 0; i < INSET.length; i++) {
      const profile = INSET[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        target: inset,
        style: DRAWER_INSET[profile],
      });
    }
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.rule({
      when: (read) =>
        (read.get(style) === 'luma' || read.get(style) === 'rhea') &&
        read.get(colorScheme) === 'dark',
      target: inset,
      style: tw('ring-1 ring-foreground/10'),
    });
    const bordered = def.derive<boolean>('bordered', (read) => {
      const profile = read.get(style);
      return profile !== 'maia' && profile !== 'mira' && profile !== 'luma' && profile !== 'rhea';
    });
    for (let i = 0; i < BORDER.length; i++) {
      const edge = BORDER[i]![0];
      def.rule({
        when: (read) => read.get(bordered) && read.get(side) === edge,
        style: tw(BORDER[i]![1]),
      });
    }
    for (let i = 0; i < RADIUS.length; i++) {
      const edge = RADIUS[i]![0];
      def.rule({
        when: (read) =>
          (read.get(style) === 'vega' || read.get(style) === 'nova') && read.get(side) === edge,
        style: tw(RADIUS[i]![1]),
      });
    }
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(side) === 'top',
      style: tw('rounded-b-lg'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(side) === 'bottom',
      style: tw('rounded-t-lg'),
    });
    return (r) => r.el('div', {}, [r.decoration(inset), r.slot()]);
  },
});

export default drawerContent;
