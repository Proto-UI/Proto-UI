import {
  asFocusable,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
} from '@proto.ui/core/authoring';
import { asButton } from './button.proto';

/** A visibility request, not a replacement for the host-observed focus fact. */
export interface FocusRetainedVisibilityProps {
  requestedVisible?: boolean;
}

/**
 * Keep a focused action available until focus leaves after its request ends.
 * The caller retains the mounted owner. Reusing the singleton focus target
 * preserves the control's own disabled, navigation and activation policies.
 */
export const asFocusRetainedVisibility: AsHook<void> = defineAsHook<void>({
  name: 'as-focus-retained-visibility',
  setup(def) {
    const focus = asFocusable();
    const props = def.props.define({
      requestedVisible: { type: 'boolean', default: false },
    });
    def.rule({
      when: (read) => !read.get(props.requestedVisible) && !read.get(focus.focused),
      style: tw('hidden'),
    });
  },
});

// 只有显式选择此入口的 Button 才接收 requestedVisible。
export default definePrototype({
  name: 'base-focus-retained-button',
  setup() {
    asButton();
    asFocusRetainedVisibility();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
