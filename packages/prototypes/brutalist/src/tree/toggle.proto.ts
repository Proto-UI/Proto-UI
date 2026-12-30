import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeToggle } from '@proto.ui/prototypes-base/tree';
import {
  BRUTALIST_ACTION_MOTION_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
} from '../style';

export default definePrototype({
  name: 'brutalist-tree-toggle',
  setup(def) {
    const { disabled, pressed, focusVisible } = asTreeToggle();
    const props = def.props.define({
      size: { type: 'enum', options: ['default', 'icon'], default: 'default', empty: 'fallback' },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'rounded-base border-2 border-black shadow-[4px_4px_0_0_#000] bg-secondary-background text-foreground min-w-0 max-w-full inline-flex shrink-0 items-center justify-center font-heading font-bold text-sm select-none cursor-pointer'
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
      when: (read) => read.get(props.size) === 'default',
      style: tw('min-h-8 px-2.5 py-1'),
    });
    def.rule({ when: (read) => read.get(props.size) === 'icon', style: tw('h-7 w-7 p-0') });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-default shadow-none'),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(BRUTALIST_PRESS_TOKENS, BRUTALIST_MOTION_HIT_TOKENS),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
