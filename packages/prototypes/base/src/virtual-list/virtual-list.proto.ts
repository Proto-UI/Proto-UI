import type {
  VirtualListRootProps,
  VirtualListRootExposes,
  VirtualListRootAsHookContract,
  VirtualListViewportProps,
  VirtualListViewportExposes,
  VirtualListViewportAsHookContract,
  VirtualListContentProps,
  VirtualListContentExposes,
  VirtualListContentAsHookContract,
} from './types';
export type * from './types';
import {
  defineAsHook,
  definePrototype,
  type AsHookCaller,
  type DefHandle,
  type Prototype,
  type RunHandle,
} from '@proto.ui/core';
import { asAccessible } from '@proto.ui/hooks';
import { asScrollAreaRoot, asScrollAreaViewport } from '../scroll-area';
import { VIRTUAL_LIST_FAMILY } from './authoring';
import virtualListContentProto, {
  asVirtualListContent as asVirtualListContentProto,
} from './content.proto';
import { createWindowedCollection } from './model';
export * from './model';
export { VIRTUAL_LIST_FAMILY };
function setupRoot(def: DefHandle<VirtualListRootProps, VirtualListRootExposes>) {
  asScrollAreaRoot();
  def.anatomy.claim(VIRTUAL_LIST_FAMILY, { role: 'root' });
  def.props.define({
    itemKeys: { type: 'object' },
    overscanItems: { type: 'number' },
    maxMaterializedItems: { type: 'number' },
    a11yLabel: { type: 'string' },
  });
  def.props.setDefaults({
    itemKeys: [],
    overscanItems: 2,
    maxMaterializedItems: 100,
    a11yLabel: 'Virtual list',
  });
  const a11y = asAccessible();
  const label = def.state.string('a11yLabel', 'Virtual list');
  a11y.role('region');
  a11y.name(label);
  const collection = createWindowedCollection(),
    count = def.state.numberDiscrete('logicalCount', 0);
  def.expose.state('logicalCount', count);
  def.expose.method('getCollection', () => collection);
  def.expose.method('getWindow', () => collection.snapshot());
  const syncCount = () => {
    count.set(collection.snapshot().keys.length, 'logical collection count');
  };
  const unsubscribeCollection = collection.subscribe(syncCount);
  const syncLabel = (run: RunHandle<VirtualListRootProps>) => {
    label.set(run.props.get().a11yLabel ?? 'Virtual list', 'virtual list name');
  };
  const syncPolicy = (run: RunHandle<VirtualListRootProps>) => {
    const p = run.props.get();
    collection.configure({
      overscanItems: p.overscanItems,
      maxMaterializedItems: p.maxMaterializedItems,
    });
  };
  const syncItems = (run: RunHandle<VirtualListRootProps>) => {
    collection.setItems(run.props.get().itemKeys ?? []);
  };
  def.lifecycle.onCreated((run) => {
    syncLabel(run);
    syncPolicy(run);
    syncItems(run);
    syncCount();
  });
  def.props.watch(['a11yLabel'], syncLabel);
  def.props.watch(['overscanItems', 'maxMaterializedItems'], syncPolicy);
  def.props.watch(['itemKeys'], syncItems);
  def.lifecycle.onUnmounted(() => collection.retireMaterializer());
  def.lifecycle.onBeforeDispose(() => {
    unsubscribeCollection();
    collection.retireMaterializer();
  });
}
export const asVirtualListRoot = defineAsHook<
  VirtualListRootProps,
  VirtualListRootExposes,
  VirtualListRootAsHookContract
>({ name: 'as-virtual-list-root', setup: setupRoot });
export const virtualListRoot = definePrototype({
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
  name: 'base-virtual-list-root',
  setup: setupRoot,
});
function setupViewport(def: DefHandle<VirtualListViewportProps, VirtualListViewportExposes>) {
  asScrollAreaViewport();
  def.anatomy.claim(VIRTUAL_LIST_FAMILY, { role: 'viewport' });
}
export const asVirtualListViewport = defineAsHook<
  VirtualListViewportProps,
  VirtualListViewportExposes,
  VirtualListViewportAsHookContract
>({
  name: 'as-virtual-list-viewport',
  setup: setupViewport,
});
export const virtualListViewport = definePrototype({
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
  name: 'base-virtual-list-viewport',
  setup: setupViewport,
});
export const asVirtualListContent: AsHookCaller<
  VirtualListContentProps,
  VirtualListContentExposes,
  VirtualListContentAsHookContract
> = asVirtualListContentProto as unknown as AsHookCaller<
  VirtualListContentProps,
  VirtualListContentExposes,
  VirtualListContentAsHookContract
>;
export const virtualListContent: Prototype<VirtualListContentProps, VirtualListContentExposes> =
  virtualListContentProto as unknown as Prototype<
    VirtualListContentProps,
    VirtualListContentExposes
  >;
