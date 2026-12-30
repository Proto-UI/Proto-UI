import type {
  VirtualListRootProps,
  VirtualListRootExposes,
  VirtualListViewportProps,
  VirtualListViewportExposes,
  VirtualListContentProps,
  VirtualListContentExposes,
} from '@proto.ui/prototypes-base/virtual-list';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { useViewportFocus } from '../message-scroller/viewport-focus';
import { asVirtualListRoot, asVirtualListViewport } from '@proto.ui/prototypes-base/virtual-list';
import virtualListContentProto from './content.proto';
export type * from '@proto.ui/prototypes-base/virtual-list';

// Proto extension, not a Duostrap collection widget. Materialization and
// logical collection state stay in Base and its existing public host boundary.
export const virtualListRoot = definePrototype({
  name: 'duostrap-virtual-list-root',
  setup(def) {
    asVirtualListRoot();
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 min-h-0 max-w-full overflow-hidden rounded-[4px] border border-border bg-background text-foreground font-sans text-[14px] leading-[20px] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] grid gap-0'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<VirtualListRootProps, VirtualListRootExposes>;
export { virtualListRoot as duostrapVirtualListRoot };

export const virtualListViewport = definePrototype({
  name: 'duostrap-virtual-list-viewport',
  setup(def) {
    asVirtualListViewport();
    def.rule({
      when: () => true,
      style: tw('min-w-0 min-h-0 max-w-full overflow-auto outline-none'),
    });
    useViewportFocus();
    return (r) => r.slot();
  },
}) as unknown as Prototype<VirtualListViewportProps, VirtualListViewportExposes>;
export { virtualListViewport as duostrapVirtualListViewport };

export const virtualListContent: Prototype<VirtualListContentProps, VirtualListContentExposes> =
  virtualListContentProto as unknown as Prototype<
    VirtualListContentProps,
    VirtualListContentExposes
  >;
export { virtualListContent as duostrapVirtualListContent };
