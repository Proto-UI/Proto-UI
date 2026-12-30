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
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type Definition,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { asScrollAreaRoot } from '../scroll-area/root.proto';
import { asScrollAreaViewport } from '../scroll-area/viewport.proto';
import { VIRTUAL_LIST_FAMILY } from './authoring';
import virtualListContentProto, {
  asVirtualListContent as asVirtualListContentProto,
} from './content.proto';
import { createWindowedCollection } from './model';
export * from './model';
export { VIRTUAL_LIST_FAMILY };

/**
 * The Root owns complete logical keys and the finite window policy. The keyed
 * window itself stays in the shared model, which every host materializes
 * through the single lease it grants.
 */
export type VirtualListRootHookResult = {
  readonly a11yLabel: StateHandle<string>;
  readonly logicalCount: StateHandle<number>;
};

function setupRoot(def: Definition): VirtualListRootHookResult {
  asScrollAreaRoot();
  def.anatomy.claim(VIRTUAL_LIST_FAMILY, { role: 'root' });
  const props = def.props.define({
    itemKeys: { type: 'string-list', default: [], empty: 'fallback' },
    overscanItems: { type: 'number', default: 2, empty: 'fallback' },
    maxMaterializedItems: { type: 'number', default: 100, empty: 'fallback' },
    a11yLabel: { type: 'string', default: 'Virtual list', empty: 'fallback' },
  });

  const a11y = asAccessible();
  const label = def.state.define<string>('a11yLabel', { initialize: () => 'Virtual list' });
  a11y.role('region');
  a11y.name(label);

  const collection = createWindowedCollection();
  const count = def.state.define<number>('logicalCount', { initialize: () => 0 });
  def.expose.state('logicalCount', count);
  def.expose.action(
    'getCollection',
    def.action('getCollection', () => collection)
  );
  def.expose.action(
    'getWindow',
    def.action('getWindow', () => collection.snapshot())
  );

  // One owner action keeps policy, keys and the published count in the order the
  // model requires: policy first, then keys, then the count they produce.
  const sync = def.action('syncVirtualList', (run) => {
    run.set(label, run.get(props.a11yLabel));
    collection.configure({
      overscanItems: run.get(props.overscanItems),
      maxMaterializedItems: run.get(props.maxMaterializedItems),
    });
    collection.setItems(run.get(props.itemKeys));
    run.set(count, collection.snapshot().keys.length);
  });
  def.observe(
    [props.itemKeys, props.overscanItems, props.maxMaterializedItems, props.a11yLabel],
    sync
  );
  def.lifecycle.onCreated(sync);
  def.lifecycle.onUnmounted(
    def.action('retireVirtualListMaterializer', () => collection.retireMaterializer())
  );
  def.lifecycle.onBeforeDispose(
    def.action('disposeVirtualList', () => collection.retireMaterializer())
  );
  return { a11yLabel: label, logicalCount: count };
}

const asVirtualListRootHook = defineAsHook<VirtualListRootHookResult>({
  name: 'as-virtual-list-root',
  setup: setupRoot,
});
export const asVirtualListRoot = asVirtualListRootHook as unknown as AsHookCaller<
  VirtualListRootProps,
  VirtualListRootExposes,
  VirtualListRootAsHookContract
>;

const virtualListRootProto = definePrototype({
  name: 'base-virtual-list-root',
  setup() {
    asVirtualListRootHook();
    return (r) => r.slot();
  },
});
export const virtualListRoot = virtualListRootProto as unknown as Prototype<
  VirtualListRootProps,
  VirtualListRootExposes
>;

function setupViewport(def: Definition): void {
  asScrollAreaViewport();
  def.anatomy.claim(VIRTUAL_LIST_FAMILY, { role: 'viewport' });
}

const asVirtualListViewportHook = defineAsHook<void>({
  name: 'as-virtual-list-viewport',
  setup: setupViewport,
});
export const asVirtualListViewport = asVirtualListViewportHook as unknown as AsHookCaller<
  VirtualListViewportProps,
  VirtualListViewportExposes,
  VirtualListViewportAsHookContract
>;

const virtualListViewportProto = definePrototype({
  name: 'base-virtual-list-viewport',
  setup() {
    asVirtualListViewportHook();
    return (r) => r.slot();
  },
});
export const virtualListViewport = virtualListViewportProto as unknown as Prototype<
  VirtualListViewportProps,
  VirtualListViewportExposes
>;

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
