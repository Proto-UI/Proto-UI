import type {
  VirtualListRootProps,
  VirtualListRootExposes,
  VirtualListViewportProps,
  VirtualListViewportExposes,
  VirtualListContentProps,
  VirtualListContentExposes,
} from '@proto.ui/prototypes-base/virtual-list';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asScrollAreaViewport } from '@proto.ui/prototypes-base/scroll-area/viewport/proto';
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
    const { focusVisible } = asScrollAreaViewport();
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full min-h-0 overflow-auto rounded-none text-foreground font-sans font-medium outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring ring-inset forced-colors-focus-outline'),
    });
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
