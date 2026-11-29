import type { ExposeEvent, ExposeMethod, ExposeState, Prototype, State } from '@proto.ui/core';
import {
  asDropdownCheckboxItem,
  asDropdownRadioGroup,
  asDropdownRadioItem,
  asDropdownSub,
  asDropdownSubContent,
  asDropdownSubTrigger,
  DROPDOWN_RADIO_GROUP_FAMILY,
  DROPDOWN_SUB_FAMILY,
  dropdownCheckboxItem,
  dropdownRadioGroup,
  dropdownRadioItem,
  dropdownSub,
  dropdownSubContent,
  dropdownSubTrigger,
  type DropdownCheckboxItemAsHookContract,
  type DropdownCheckboxItemExposes,
  type DropdownCheckboxItemProps,
  type DropdownRadioGroupAsHookContract,
  type DropdownRadioGroupExposes,
  type DropdownRadioGroupProps,
  type DropdownRadioItemExposes,
  type DropdownRadioItemProps,
  type DropdownSubContentExposes,
  type DropdownSubContentProps,
  type DropdownSubExposes,
  type DropdownSubOpenRequest,
  type DropdownSubProps,
  type DropdownSubTriggerExposes,
  type DropdownSubTriggerProps,
} from '../../../packages/prototypes/base/src/dropdown';
import {
  asMenubarCheckboxItem,
  asMenubarGroup,
  asMenubarLabel,
  asMenubarRadioGroup,
  asMenubarRadioItem,
  asMenubarSeparator,
  asMenubarSub,
  asMenubarSubContent,
  asMenubarSubTrigger,
  MENUBAR_GROUP_FAMILY,
  MENUBAR_RADIO_GROUP_FAMILY,
  MENUBAR_SUB_FAMILY,
  menubarCheckboxItem,
  menubarGroup,
  menubarLabel,
  menubarRadioGroup,
  menubarRadioItem,
  menubarSeparator,
  menubarSub,
  menubarSubContent,
  menubarSubTrigger,
  type MenubarCheckboxItemExposes,
  type MenubarCheckboxItemProps,
  type MenubarGroupProps,
  type MenubarLabelProps,
  type MenubarRadioGroupExposes,
  type MenubarRadioGroupProps,
  type MenubarRadioItemExposes,
  type MenubarRadioItemProps,
  type MenubarSeparatorProps,
  type MenubarSubContentExposes,
  type MenubarSubContentProps,
  type MenubarSubExposes,
  type MenubarSubProps,
  type MenubarSubTriggerExposes,
  type MenubarSubTriggerProps,
} from '../../../packages/prototypes/base/src/menubar';
import {
  asContextMenuCheckboxItem,
  asContextMenuGroup,
  asContextMenuLabel,
  asContextMenuRadioGroup,
  asContextMenuRadioItem,
  asContextMenuSeparator,
  asContextMenuSub,
  asContextMenuSubContent,
  asContextMenuSubTrigger,
  CONTEXT_MENU_GROUP_FAMILY,
  CONTEXT_MENU_RADIO_GROUP_FAMILY,
  CONTEXT_MENU_SUB_FAMILY,
  contextMenuCheckboxItem,
  contextMenuGroup,
  contextMenuLabel,
  contextMenuRadioGroup,
  contextMenuRadioItem,
  contextMenuSeparator,
  contextMenuSub,
  contextMenuSubContent,
  contextMenuSubTrigger,
  type ContextMenuCheckboxItemExposes,
  type ContextMenuCheckboxItemProps,
  type ContextMenuGroupProps,
  type ContextMenuLabelProps,
  type ContextMenuRadioGroupExposes,
  type ContextMenuRadioGroupProps,
  type ContextMenuRadioItemExposes,
  type ContextMenuRadioItemProps,
  type ContextMenuSeparatorProps,
  type ContextMenuSubContentExposes,
  type ContextMenuSubContentProps,
  type ContextMenuSubExposes,
  type ContextMenuSubProps,
  type ContextMenuSubTriggerExposes,
  type ContextMenuSubTriggerProps,
} from '../../../packages/prototypes/base/src/context-menu';

type Expect<T extends true> = T;
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

type _DropdownExtensionContracts = [
  Expect<Equal<DropdownCheckboxItemProps['checked'], boolean | undefined>>,
  Expect<Equal<DropdownCheckboxItemProps['indeterminate'], boolean | undefined>>,
  Expect<Equal<DropdownCheckboxItemExposes['checked'], ExposeState<boolean>>>,
  Expect<
    Equal<
      DropdownCheckboxItemExposes['checkedChange'],
      ExposeEvent<{
        checked: boolean;
        value: string;
        reason: 'programmatic' | 'keyboard' | 'pointer';
      }>
    >
  >,
  Expect<Equal<DropdownCheckboxItemAsHookContract['state']['checked'], State<boolean>>>,
  Expect<Equal<DropdownRadioGroupExposes['value'], ExposeState<string>>>,
  Expect<
    Equal<
      DropdownRadioGroupExposes['requestValue'],
      ExposeMethod<(value: string, reason?: string) => boolean>
    >
  >,
  Expect<Equal<DropdownRadioGroupAsHookContract['state']['value'], State<string>>>,
  Expect<Equal<DropdownRadioItemProps['value'], string>>,
  Expect<Equal<DropdownRadioItemExposes['checked'], ExposeState<boolean>>>,
  Expect<Equal<DropdownSubExposes['open'], ExposeState<boolean>>>,
  Expect<
    Equal<
      DropdownSubExposes['requestOpen'],
      ExposeMethod<(request: DropdownSubOpenRequest) => boolean>
    >
  >,
  Expect<Equal<DropdownSubTriggerExposes['expanded'], ExposeState<boolean>>>,
  Expect<Equal<DropdownSubContentExposes['open'], ExposeState<boolean>>>,
  Expect<
    Equal<
      typeof dropdownCheckboxItem,
      Prototype<DropdownCheckboxItemProps, DropdownCheckboxItemExposes>
    >
  >,
  Expect<
    Equal<typeof dropdownRadioGroup, Prototype<DropdownRadioGroupProps, DropdownRadioGroupExposes>>
  >,
  Expect<
    Equal<typeof dropdownRadioItem, Prototype<DropdownRadioItemProps, DropdownRadioItemExposes>>
  >,
  Expect<Equal<typeof dropdownSub, Prototype<DropdownSubProps, DropdownSubExposes>>>,
  Expect<
    Equal<typeof dropdownSubTrigger, Prototype<DropdownSubTriggerProps, DropdownSubTriggerExposes>>
  >,
  Expect<
    Equal<typeof dropdownSubContent, Prototype<DropdownSubContentProps, DropdownSubContentExposes>>
  >,
];

type _MenubarExtensionContracts = [
  Expect<Equal<typeof menubarGroup, Prototype<MenubarGroupProps, {}>>>,
  Expect<Equal<typeof menubarLabel, Prototype<MenubarLabelProps, {}>>>,
  Expect<Equal<typeof menubarSeparator, Prototype<MenubarSeparatorProps, {}>>>,
  Expect<
    Equal<
      typeof menubarCheckboxItem,
      Prototype<MenubarCheckboxItemProps, MenubarCheckboxItemExposes>
    >
  >,
  Expect<
    Equal<typeof menubarRadioGroup, Prototype<MenubarRadioGroupProps, MenubarRadioGroupExposes>>
  >,
  Expect<Equal<typeof menubarRadioItem, Prototype<MenubarRadioItemProps, MenubarRadioItemExposes>>>,
  Expect<Equal<typeof menubarSub, Prototype<MenubarSubProps, MenubarSubExposes>>>,
  Expect<
    Equal<typeof menubarSubTrigger, Prototype<MenubarSubTriggerProps, MenubarSubTriggerExposes>>
  >,
  Expect<
    Equal<typeof menubarSubContent, Prototype<MenubarSubContentProps, MenubarSubContentExposes>>
  >,
];

type _ContextMenuExtensionContracts = [
  Expect<Equal<typeof contextMenuGroup, Prototype<ContextMenuGroupProps, {}>>>,
  Expect<Equal<typeof contextMenuLabel, Prototype<ContextMenuLabelProps, {}>>>,
  Expect<Equal<typeof contextMenuSeparator, Prototype<ContextMenuSeparatorProps, {}>>>,
  Expect<
    Equal<
      typeof contextMenuCheckboxItem,
      Prototype<ContextMenuCheckboxItemProps, ContextMenuCheckboxItemExposes>
    >
  >,
  Expect<
    Equal<
      typeof contextMenuRadioGroup,
      Prototype<ContextMenuRadioGroupProps, ContextMenuRadioGroupExposes>
    >
  >,
  Expect<
    Equal<
      typeof contextMenuRadioItem,
      Prototype<ContextMenuRadioItemProps, ContextMenuRadioItemExposes>
    >
  >,
  Expect<Equal<typeof contextMenuSub, Prototype<ContextMenuSubProps, ContextMenuSubExposes>>>,
  Expect<
    Equal<
      typeof contextMenuSubTrigger,
      Prototype<ContextMenuSubTriggerProps, ContextMenuSubTriggerExposes>
    >
  >,
  Expect<
    Equal<
      typeof contextMenuSubContent,
      Prototype<ContextMenuSubContentProps, ContextMenuSubContentExposes>
    >
  >,
];

void [
  DROPDOWN_RADIO_GROUP_FAMILY,
  DROPDOWN_SUB_FAMILY,
  MENUBAR_GROUP_FAMILY,
  MENUBAR_RADIO_GROUP_FAMILY,
  MENUBAR_SUB_FAMILY,
  CONTEXT_MENU_GROUP_FAMILY,
  CONTEXT_MENU_RADIO_GROUP_FAMILY,
  CONTEXT_MENU_SUB_FAMILY,
  asDropdownCheckboxItem,
  asDropdownRadioGroup,
  asDropdownRadioItem,
  asDropdownSub,
  asDropdownSubTrigger,
  asDropdownSubContent,
  asMenubarGroup,
  asMenubarLabel,
  asMenubarSeparator,
  asMenubarCheckboxItem,
  asMenubarRadioGroup,
  asMenubarRadioItem,
  asMenubarSub,
  asMenubarSubTrigger,
  asMenubarSubContent,
  asContextMenuGroup,
  asContextMenuLabel,
  asContextMenuSeparator,
  asContextMenuCheckboxItem,
  asContextMenuRadioGroup,
  asContextMenuRadioItem,
  asContextMenuSub,
  asContextMenuSubTrigger,
  asContextMenuSubContent,
];

export type {
  _ContextMenuExtensionContracts,
  _DropdownExtensionContracts,
  _MenubarExtensionContracts,
};
