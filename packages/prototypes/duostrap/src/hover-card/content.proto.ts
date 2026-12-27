import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupHoverCardContent } from '@proto.ui/prototypes-base/hover-card/content/proto';
import { POPOVER_FADE_MS, setupPopoverFade } from '../popover/fade';

// Upstream .popover surface: max-width 276px, padding 1px, left-aligned normal wrap,
// white padding-box-clipped surface, rgba(0,0,0,.2) border over #ccc, 6px radius and
// 0 5px 10px rgba(0,0,0,.2) shadow; the passive .popover-content wrapper has 9px/14px
// padding. The plugin inherits animation:true from Tooltip,
// adding the shared .fade opacity .15s linear. HoverCard keeps Base interaction delays,
// not Bootstrap's click activation/delay:0. The directional arrow remains a Base gap.
// https://github.com/twbs/bootstrap/blob/b4c4072679943773a7582daa63f545ba818fa627/less/popovers.less
// https://github.com/twbs/bootstrap/blob/b4c4072679943773a7582daa63f545ba818fa627/less/component-animations.less
// https://github.com/twbs/bootstrap/blob/b4c4072679943773a7582daa63f545ba818fa627/js/bootstrap-popover.js
// https://github.com/twbs/bootstrap/blob/b4c4072679943773a7582daa63f545ba818fa627/js/bootstrap-tooltip.js
const hoverCardContent = definePrototype({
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
  name: 'duostrap-hover-card-content',
  setup(def) {
    const behavior = setupHoverCardContent(def, {
      enterDuration: POPOVER_FADE_MS,
      leaveDuration: POPOVER_FADE_MS,
    });
    def.rule({
      when: () => true,
      style: tw(
        'z-50 max-w-[276px] p-[1px] text-left text-sm leading-5 whitespace-normal bg-background bg-clip-padding border border-[rgb(0_0_0/20%)] rounded-[6px] shadow-[0_5px_10px_rgb(0_0_0/20%)] text-foreground outline-none'
      ),
    });
    setupPopoverFade(def, behavior);
    return (r) => r.el('div', {}, [r.el('div', { style: tw('px-[14px] py-[9px]') }, [r.slot()])]);
  },
});

export default hoverCardContent;
