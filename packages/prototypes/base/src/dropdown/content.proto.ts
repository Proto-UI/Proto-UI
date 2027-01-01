import { defineAsHook, definePrototype, tw } from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { setupMenuContent } from '../menu-primitives/menu-content';
import { dropdownMenu } from './command';
import type {
  DropdownContentProps,
  DropdownContentExposes,
  DropdownContentAsHookContract,
  DropdownContentHandles,
} from './types';

export const asDropdownContent = defineAsHook({
  name: 'as-dropdown-content',
  setup: (def) => setupMenuContent(def, dropdownMenu),
}) as unknown as AsHookCaller<
  DropdownContentProps,
  DropdownContentExposes,
  DropdownContentAsHookContract,
  DropdownContentHandles
>;

const dropdownContent = definePrototype({
  name: 'base-dropdown-content',
  setup() {
    asDropdownContent();
    return (r) => r.el('div', { style: tw('absolute z-40') }, [r.slot()]);
  },
}) as Prototype<DropdownContentProps, DropdownContentExposes>;

export default dropdownContent;
