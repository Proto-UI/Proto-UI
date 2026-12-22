import type { Prototype } from '@proto.ui/core';
import type {
  TabsContentExposes,
  TabsContentProps,
  TabsIndicatorExposes,
  TabsIndicatorProps,
  TabsRootExposes,
  TabsRootProps,
} from '@proto.ui/prototypes-base/tabs';
import tabsRootProto from './root.proto';
import tabsList from './list.proto';
import tabsTrigger from './trigger.proto';
import tabsContentProto from './content.proto';
import tabsIndicatorProto from './indicator.proto';

const tabsRoot: Prototype<TabsRootProps, TabsRootExposes> = tabsRootProto as Prototype<
  TabsRootProps,
  TabsRootExposes
>;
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
