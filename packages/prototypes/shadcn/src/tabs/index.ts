import type { Prototype } from '@proto.ui/core';
import tabsContentProto from './content.proto';
import tabsIndicatorProto from './indicator.proto';
import tabsListProto from './list.proto';
import tabsRootProto from './root.proto';
import tabsTrigger from './trigger.proto';
import type {
  ShadcnTabsContentExposes,
  ShadcnTabsContentProps,
  ShadcnTabsIndicatorExposes,
  ShadcnTabsIndicatorProps,
  ShadcnTabsRootExposes,
  ShadcnTabsRootProps,
  ShadcnTabsListProps,
  ShadcnTabsListExposes,
} from './types';

const tabsRoot: Prototype<ShadcnTabsRootProps, ShadcnTabsRootExposes> = tabsRootProto as Prototype<
  ShadcnTabsRootProps,
  ShadcnTabsRootExposes
>;
const tabsList: Prototype<ShadcnTabsListProps, ShadcnTabsListExposes> = tabsListProto as Prototype<
  ShadcnTabsListProps,
  ShadcnTabsListExposes
>;

const tabsContent: Prototype<ShadcnTabsContentProps, ShadcnTabsContentExposes> =
  tabsContentProto as Prototype<ShadcnTabsContentProps, ShadcnTabsContentExposes>;
const tabsIndicator: Prototype<ShadcnTabsIndicatorProps, ShadcnTabsIndicatorExposes> =
  tabsIndicatorProto as Prototype<ShadcnTabsIndicatorProps, ShadcnTabsIndicatorExposes>;

export type {
  ShadcnTabsRootProps,
  ShadcnTabsRootExposes,
  ShadcnTabsRootAsHookContract,
  ShadcnTabsListProps,
  ShadcnTabsListExposes,
  ShadcnTabsListAsHookContract,
  ShadcnTabsTriggerProps,
  ShadcnTabsTriggerExposes,
  ShadcnTabsTriggerStateHandles,
  ShadcnTabsTriggerAsHookContract,
  ShadcnTabsContentProps,
  ShadcnTabsContentExposes,
  ShadcnTabsContentAsHookContract,
  ShadcnTabsIndicatorProps,
  ShadcnTabsIndicatorExposes,
  ShadcnTabsIndicatorAsHookContract,
} from './types';

export {
  tabsRoot,
  tabsRoot as shadcnTabsRoot,
  tabsList,
  tabsList as shadcnTabsList,
  tabsTrigger,
  tabsTrigger as shadcnTabsTrigger,
  tabsContent,
  tabsContent as shadcnTabsContent,
  tabsIndicator,
  tabsIndicator as shadcnTabsIndicator,
};

/** Source-projected text/default styles; not a native or cross-adapter acceptance claim. */
export { TABS_PROJECTED_STYLES as SHADCN_TABS_TEXT_DEFAULT_STYLES } from './visual';
