import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { POPUP_CLOSE_TOKENS, setupPopupPanelMotion, setupPopupPanelRing } from './popup-paint';
import {
  POPOVER_NAVIGATION_PANEL,
  POPOVER_NAVIGATION_TRANSLUCENCY,
  POPOVER_PANEL,
} from './recipes';

const popoverContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-popover-content',
  setup(def) {
    // CSS animates the panel; it does not keep the view after a close.
    const popup = asPopoverContent();
    const props = def.props.define({
      presentation: {
        type: 'enum',
        options: ['default', 'navigation'],
        default: 'default',
        empty: 'fallback',
      },
    });
    const style = setupShadcnStyleSelection04(def, 'nova');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const blur = def.meta.preference('styleSupport.backdropBlur4px');
    const panel = def.derive<boolean>(
      'panel',
      (read) => read.get(props.presentation) === 'default'
    );
    // Keep keyframe timing without interpolating host positioning or panel paint.
    def.rule({ when: () => true, style: tw('transition-none') });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(panel) && read.get(style) === profile,
        style: tw(POPOVER_PANEL[profile]),
      });
    }
    setupPopupPanelRing(def, style, panel);
    def.rule({
      when: (read) => read.get(panel),
      style: tw(
        'z-50 w-72 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto outline-none'
      ),
    });
    def.rule({
      when: (read) => !read.get(panel),
      style: tw(POPOVER_NAVIGATION_PANEL),
    });
    def.rule({
      when: (read) =>
        !read.get(panel) &&
        read.get(reducedTransparency) === 'no-preference' &&
        read.get(forcedColors) === 'none' &&
        read.get(blur) === 'supported',
      style: tw(POPOVER_NAVIGATION_TRANSLUCENCY),
    });
    setupPopupPanelMotion(def, popup, panel);
    def.rule({
      when: (read) => read.get(panel) && read.get(reducedMotion) === 'reduce',
      style: tw('animate-none'),
    });
    def.rule({
      when: (read) =>
        !read.get(panel) && (read.get(popup.open) || read.get(reducedMotion) === 'reduce'),
      style: tw('animate-none'),
    });
    def.rule({
      when: (read) =>
        !read.get(panel) && !read.get(popup.open) && read.get(reducedMotion) !== 'reduce',
      style: tw(POPUP_CLOSE_TOKENS),
    });
    return (r) => r.slot();
  },
});

export default popoverContent;
