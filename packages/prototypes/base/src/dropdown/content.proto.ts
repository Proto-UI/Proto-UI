import type { OverlayTiming } from '../behaviors/overlay-presence';
import {
  defineAsHook,
  type AsHook,
  type Definition,
  definePrototype,
  tw,
} from '@proto.ui/core/authoring';
import type { Prototype } from '@proto.ui/core';
import { setupMenuContent, type MenuPanelDefaults } from '../menu-primitives/menu-content';
import { dropdownMenu } from './command';
import type { DropdownContentProps, DropdownContentExposes } from './types';

/** A skin chooses defaults for the same panel's presence and positioning. */
export function setupDropdownContent(
  def: Definition,
  timing: OverlayTiming,
  defaults?: MenuPanelDefaults
) {
  return setupMenuContent(def, dropdownMenu, timing, defaults);
}

export const asDropdownContent: AsHook<ReturnType<typeof setupMenuContent>> = defineAsHook({
  name: 'as-dropdown-content',
  setup: (def) => setupMenuContent(def, dropdownMenu),
});

const dropdownContent = definePrototype({
  name: 'base-dropdown-content',
  setup() {
    asDropdownContent();
    return (r) => r.el('div', { style: tw('absolute z-40') }, [r.slot()]);
  },
}) as Prototype<DropdownContentProps, DropdownContentExposes>;

export default dropdownContent;
