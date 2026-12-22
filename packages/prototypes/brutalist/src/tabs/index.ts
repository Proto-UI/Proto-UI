import type { Prototype } from '@proto.ui/core';
import tabsContentProto from './content.proto';
import tabsList from './list.proto';
import tabsRootProto from './root.proto';
import tabsTrigger from './trigger.proto';
import type {
  BrutalistTabsContentExposes,
  BrutalistTabsContentProps,
  BrutalistTabsRootExposes,
  BrutalistTabsRootProps,
} from './types';

const tabsRoot: Prototype<BrutalistTabsRootProps, BrutalistTabsRootExposes> =
  tabsRootProto as Prototype<BrutalistTabsRootProps, BrutalistTabsRootExposes>;
const tabsContent: Prototype<BrutalistTabsContentProps, BrutalistTabsContentExposes> =
  tabsContentProto as Prototype<BrutalistTabsContentProps, BrutalistTabsContentExposes>;

export {
  tabsRoot,
  tabsRoot as brutalistTabsRoot,
  tabsList,
  tabsList as brutalistTabsList,
  tabsTrigger,
  tabsTrigger as brutalistTabsTrigger,
  tabsContent,
  tabsContent as brutalistTabsContent,
};
export type {
  BrutalistTabsContentAsHookContract,
  BrutalistTabsContentExposes,
  BrutalistTabsContentProps,
  BrutalistTabsListAsHookContract,
  BrutalistTabsListExposes,
  BrutalistTabsListProps,
  BrutalistTabsRootAsHookContract,
  BrutalistTabsRootExposes,
  BrutalistTabsRootProps,
  BrutalistTabsTriggerAsHookContract,
  BrutalistTabsTriggerExposes,
  BrutalistTabsTriggerProps,
  BrutalistTabsTriggerStateHandles,
} from './types';
