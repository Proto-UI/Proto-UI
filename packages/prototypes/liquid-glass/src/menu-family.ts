import { createContextKey } from '@proto.ui/core/authoring';

export type MenuTicks = { rows: number };

/** How many rows with a place for a tick a menu panel holds. One moves every label of the panel. */
export const MENU_TICKS = createContextKey<MenuTicks>('liquid-glass-menu-ticks');

/** Whether the row paints itself as the current one, so that its shortcut takes the same ink. */
export const MENU_ROW_STATE = createContextKey<{ current: boolean }>('liquid-glass-menu-row');
