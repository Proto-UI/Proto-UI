import type {
  MessageScrollerRootProps,
  MessageScrollerRootExposes,
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes,
} from '@proto.ui/prototypes-base/message-scroller';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asScrollAreaViewport } from '@proto.ui/prototypes-base/scroll-area/viewport/proto';
import {
  asMessageScrollerRoot,
  asMessageScrollerViewport,
} from '@proto.ui/prototypes-base/message-scroller';
export type * from '@proto.ui/prototypes-base/message-scroller';

export const messageScrollerRoot = definePrototype({
  name: 'brutalist-message-scroller-root',
  setup(def) {
    asMessageScrollerRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative flex h-full w-full min-h-0 min-w-0 max-w-full flex-col overflow-hidden rounded-base border-2 border-black bg-secondary-background text-foreground shadow-[4px_4px_0_0_#000] font-sans font-medium'
      ),
    });
    return (r) => r.slot();
  },
}) as Prototype<MessageScrollerRootProps, MessageScrollerRootExposes>;
export { messageScrollerRoot as brutalistMessageScrollerRoot };

export const messageScrollerViewport = definePrototype({
  name: 'brutalist-message-scroller-viewport',
  setup(def) {
    asMessageScrollerViewport();
    def.rule({
      when: () => true,
      style: tw(
        'relative h-full w-full min-h-0 min-w-0 max-w-full overflow-y-auto overscroll-contain rounded-none text-foreground font-sans font-medium outline-none'
      ),
    });
    const { focusVisible } = asScrollAreaViewport();
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring ring-inset forced-colors-focus-outline'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<MessageScrollerViewportProps, MessageScrollerViewportExposes>;
export { messageScrollerViewport as brutalistMessageScrollerViewport };
