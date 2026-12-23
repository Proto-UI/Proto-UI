import type { Prototype } from '@proto.ui/core';
import type {
  TabsContentExposes,
  TabsContentProps,
  TabsIndicatorExposes,
  TabsIndicatorProps,
  TabsListExposes,
  TabsRootExposes,
  TabsRootProps,
  TabsTriggerExposes,
} from '@proto.ui/prototypes-base/tabs';
import tabsRootProto from './root.proto';
import tabsListProto, { type FamilyTabsListProps } from './list.proto';
import tabsTriggerProto, { type FamilyTabsTriggerProps } from './trigger.proto';
import tabsContentProto from './content.proto';
import tabsIndicatorProto from './indicator.proto';

const tabsRoot: Prototype<TabsRootProps, TabsRootExposes> = tabsRootProto as Prototype<
  TabsRootProps,
  TabsRootExposes
>;
const tabsList: Prototype<FamilyTabsListProps, TabsListExposes> = tabsListProto as Prototype<
  FamilyTabsListProps,
  TabsListExposes
>;
const tabsTrigger: Prototype<FamilyTabsTriggerProps, TabsTriggerExposes> =
  tabsTriggerProto as Prototype<FamilyTabsTriggerProps, TabsTriggerExposes>;
const tabsContent: Prototype<TabsContentProps, TabsContentExposes> = tabsContentProto as Prototype<
  TabsContentProps,
  TabsContentExposes
>;
const tabsIndicator: Prototype<TabsIndicatorProps, TabsIndicatorExposes> =
  tabsIndicatorProto as Prototype<TabsIndicatorProps, TabsIndicatorExposes>;

export { tabsRoot, tabsList, tabsTrigger, tabsContent, tabsIndicator };
export type { FamilyTabsListProps as LiquidGlassTabsListProps } from './list.proto';
export type { FamilyTabsTriggerProps as LiquidGlassTabsTriggerProps } from './trigger.proto';
export type {
  TabsRootProps,
  TabsRootExposes,
  TabsListExposes,
  TabsTriggerExposes,
  TabsContentProps,
  TabsContentExposes,
  TabsIndicatorProps,
  TabsIndicatorExposes,
} from '@proto.ui/prototypes-base/tabs';
