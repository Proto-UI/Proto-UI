import type { Prototype } from '../transition/base-bridge';
import type {
  VirtualListRootProps,
  VirtualListRootExposes,
  VirtualListViewportProps,
  VirtualListViewportExposes,
  VirtualListContentProps,
  VirtualListContentExposes,
} from '@proto.ui/prototypes-base/virtual-list';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { useViewportFocus } from '../message-scroller/viewport-focus';
import { asVirtualListRoot, asVirtualListViewport } from '@proto.ui/prototypes-base/virtual-list';
import virtualListContentProto from './content.proto';
import { BRUTALIST_PANEL_TOKENS } from '../style';
export type * from '@proto.ui/prototypes-base/virtual-list';

export const virtualListRoot = definePrototype({
  name: 'brutalist-virtual-list-root',
  setup(def) {
    asVirtualListRoot();
    def.rule({
      when: () => true,
      style: tw(`min-w-0 max-w-full overflow-hidden grid gap-0 ${BRUTALIST_PANEL_TOKENS}`),
    });
    return (r) => r.slot();
  },
}) as Prototype<VirtualListRootProps, VirtualListRootExposes>;
export { virtualListRoot as brutalistVirtualListRoot };

export const virtualListViewport = definePrototype({
  name: 'brutalist-virtual-list-viewport',
  setup(def) {
    asVirtualListViewport();
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full min-h-0 overflow-auto rounded-none text-foreground font-sans font-medium outline-none'
      ),
    });
    useViewportFocus();
    return (r) => r.slot();
  },
}) as unknown as Prototype<VirtualListViewportProps, VirtualListViewportExposes>;
export { virtualListViewport as brutalistVirtualListViewport };

export const virtualListContent: Prototype<VirtualListContentProps, VirtualListContentExposes> =
  virtualListContentProto as unknown as Prototype<
    VirtualListContentProps,
    VirtualListContentExposes
  >;
export { virtualListContent as brutalistVirtualListContent };
