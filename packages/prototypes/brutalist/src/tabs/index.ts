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
  BrutalistTabsListExposes,
  BrutalistTabsListProps,
  BrutalistTabsTriggerExposes,
  BrutalistTabsTriggerProps,
} from './types';

const tabsRoot: Prototype<BrutalistTabsRootProps, BrutalistTabsRootExposes> =
  tabsRootProto as Prototype<BrutalistTabsRootProps, BrutalistTabsRootExposes>;
const tabsContent: Prototype<BrutalistTabsContentProps, BrutalistTabsContentExposes> =
  tabsContentProto as Prototype<BrutalistTabsContentProps, BrutalistTabsContentExposes>;
const typedTabsList: Prototype<BrutalistTabsListProps, BrutalistTabsListExposes> =
  tabsList as Prototype<BrutalistTabsListProps, BrutalistTabsListExposes>;
const typedTabsTrigger: Prototype<BrutalistTabsTriggerProps, BrutalistTabsTriggerExposes> =
  tabsTrigger as Prototype<BrutalistTabsTriggerProps, BrutalistTabsTriggerExposes>;

export {
  tabsRoot,
  tabsRoot as brutalistTabsRoot,
  typedTabsList as tabsList,
  typedTabsList as brutalistTabsList,
  typedTabsTrigger as tabsTrigger,
  typedTabsTrigger as brutalistTabsTrigger,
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
