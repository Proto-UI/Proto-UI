import type { Prototype } from '@proto.ui/core';
import tabsContentProto from './content.proto';
import tabsIndicatorProto from './indicator.proto';
import tabsListProto from './list.proto';
import tabsRootProto from './root.proto';
import tabsTriggerProto from './trigger.proto';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import type {
  ShadcnTabsTriggerProps,
  ShadcnTabsTriggerExposes,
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

const tabsTrigger = tabsTriggerProto as Prototype<ShadcnTabsTriggerProps, ShadcnTabsTriggerExposes>;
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
export const SHADCN_TABS_TEXT_DEFAULT_STYLES = Object.freeze([...SHADCN_STYLE_IDS]);
