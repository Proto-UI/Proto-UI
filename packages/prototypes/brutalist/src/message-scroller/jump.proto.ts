import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMessageScrollerJump } from '@proto.ui/prototypes-base/message-scroller/jump/proto';
import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';

const messageScrollerJump = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-message-scroller-jump',
  setup(def) {
    const behavior = asMessageScrollerJump();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'absolute bottom-4 right-4 z-10 inline-flex shrink-0 min-h-9 items-center justify-center gap-1.5 rounded-base border-2 border-black bg-main text-main-foreground shadow-[4px_4px_0_0_#000] px-3 py-1.5 font-sans text-sm font-medium whitespace-nowrap select-none cursor-pointer'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) !== 'no-preference',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(behavior.focusVisible),
      style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
    });
    def.rule({
      when: (read) => read.get(behavior.disabled),
      style: tw(`${BRUTALIST_DISABLED_TOKENS} cursor-default shadow-none`),
    });
    // Presentation consumes the existing owner; no second interaction hook.
    // Jump is already positioned `absolute`, so keep its containing block
    // intact instead of adding `relative` alongside the hit-envelope helper.
    def.rule({
      when: (read) => read.get(behavior.pressed) && !read.get(behavior.disabled),
      style: tw(`${BRUTALIST_PRESS_TOKENS} hit-envelope-translate-1`),
    });
    return (r) => r.slot();
  },
});

export { messageScrollerJump, messageScrollerJump as brutalistMessageScrollerJump };
export default messageScrollerJump;
