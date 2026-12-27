import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMessageScrollerJump } from '@proto.ui/prototypes-base/message-scroller/jump/proto';
import {
  COMMAND_DISABLED,
  COMMAND_FOCUS,
  COMMAND_HOVER,
  COMMAND_PRESS,
} from '../interactive-surface';

export interface LiquidGlassMessageScrollerJumpProps {
  disabled?: boolean;
  variant?: 'regular' | 'prominent';
  /** Auto enhances the floating jump button; pass opaque to opt out. */
  material?: 'auto' | 'opaque';
}

const JUMP_FILLS = {
  regular: 'bg-secondary text-secondary-foreground',
  prominent: 'bg-primary text-primary-foreground',
} as const;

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
  name: 'liquid-glass-message-scroller-jump',
  setup(def) {
    const behavior = asMessageScrollerJump();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
      material: {
        type: 'enum',
        options: ['auto', 'opaque'],
        default: 'auto',
        empty: 'fallback',
      },
    });
    const { hovered, pressed, focusVisible, disabled } = behavior;
    def.rule({
      when: () => true,
      style: tw(
        'absolute bottom-4 left-0 right-0 mx-auto w-fit z-10 inline-flex shrink-0 min-h-9 items-center justify-center gap-1.5 rounded-full border border-border px-4 py-1.5 text-sm font-medium whitespace-nowrap select-none cursor-pointer shadow-sm transition-shadow'
      ),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'regular',
      style: tw(JUMP_FILLS.regular),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'prominent',
      style: tw(JUMP_FILLS.prominent),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'regular' &&
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        !read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'regular' &&
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'prominent' &&
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        !read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'prominent' &&
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(hovered) && !read.get(pressed) && !read.get(disabled) && !read.get(focusVisible),
      style: tw(COMMAND_HOVER),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(COMMAND_PRESS),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED),
    });
    return (r) => r.slot();
  },
});

export { messageScrollerJump, messageScrollerJump as liquidGlassMessageScrollerJump };
export default messageScrollerJump;
