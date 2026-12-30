import type {
  MessageScrollerRootProps,
  MessageScrollerRootExposes,
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes,
} from '@proto.ui/prototypes-base/message-scroller';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { useViewportFocus } from './viewport-focus';
import {
  asMessageScrollerRoot,
  asMessageScrollerViewport,
} from '@proto.ui/prototypes-base/message-scroller';
export type * from '@proto.ui/prototypes-base/message-scroller';

// Proto extension: Duostrap supplies the typography, panel chrome and
// Button vocabulary, not a message log, end-follow policy or second scroll owner.
export const messageScrollerRoot = definePrototype({
  name: 'duostrap-message-scroller-root',
  setup(def) {
    asMessageScrollerRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative flex h-full w-full min-h-0 min-w-0 max-w-full flex-col overflow-hidden rounded-[4px] border border-border bg-background text-foreground font-sans text-[14px] leading-[20px] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<MessageScrollerRootProps, MessageScrollerRootExposes>;
export { messageScrollerRoot as duostrapMessageScrollerRoot };

export const messageScrollerViewport = definePrototype({
  name: 'duostrap-message-scroller-viewport',
  setup(def) {
    asMessageScrollerViewport();
    def.rule({
      when: () => true,
      style: tw(
        'relative h-full w-full min-h-0 min-w-0 max-w-full overflow-y-auto overscroll-contain outline-none'
      ),
    });
    useViewportFocus();
    return (r) => r.slot();
  },
}) as unknown as Prototype<MessageScrollerViewportProps, MessageScrollerViewportExposes>;
export { messageScrollerViewport as duostrapMessageScrollerViewport };
