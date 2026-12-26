import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupTooltipContent } from '@proto.ui/prototypes-base/tooltip/content/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupPopupPanelMotion } from '../popover/popup-paint';
import { TOOLTIP_PANEL } from './recipes';

const tooltipContent = definePrototype({
  name: 'shadcn-tooltip-content',
  setup(def) {
    const popup = setupTooltipContent(def, {
      side: 'top',
      sideOffset: 4,
      enterDuration: 150,
      leaveDuration: 100,
    });
    const style = setupShadcnStyleSelection04(def, 'nova');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({ when: () => true, style: tw('z-50 px-3 py-1.5 text-xs') });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(TOOLTIP_PANEL[profile]),
      });
    }
    const animated = def.derive<boolean>('animated', () => true);
    setupPopupPanelMotion(def, popup, animated);
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none transition-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tooltipContent;
