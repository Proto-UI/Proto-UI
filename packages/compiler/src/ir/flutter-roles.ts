/**
 * Portable accessible roles that Flutter expresses as a `SemanticsRole` value. The target
 * description and Flutter lowering share this table, so admission and Dart emission agree on
 * which dynamic role choices are representable.
 */
export const FLUTTER_SEMANTICS_ROLES = {
  alert: 'alert',
  alertdialog: 'alertDialog',
  cell: 'cell',
  columnheader: 'columnHeader',
  combobox: 'comboBox',
  dialog: 'dialog',
  form: 'form',
  // A grid is a table to Flutter: its rows stand in it and its cells in them.
  grid: 'table',
  gridcell: 'cell',
  list: 'list',
  menu: 'menu',
  menuitem: 'menuItem',
  region: 'region',
  row: 'row',
  status: 'status',
  table: 'table',
  tooltip: 'tooltip',
} as const;

/** Roles Flutter expresses through Semantics flags or asserts role-specific state itself. */
export const FLUTTER_FLAG_ROLES = [
  'button',
  'checkbox',
  'group',
  'heading',
  'progressbar',
  'radio',
  'radiogroup',
  'slider',
  'switch',
  'tab',
  'tablist',
  'tabpanel',
  'textbox',
] as const;

export const FLUTTER_ROLES = [
  ...Object.keys(FLUTTER_SEMANTICS_ROLES),
  ...FLUTTER_FLAG_ROLES,
] as const;

export type FlutterSemanticRole = keyof typeof FLUTTER_SEMANTICS_ROLES;
