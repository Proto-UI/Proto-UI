// C-AS-TRIGGER-0001 只合并连续的逻辑父子。Tooltip / HoverCard 观察焦点和悬停，
// 它们不声明 asTrigger。Dialog 和 Select 的 command 则需要同一条激活路径。
const passiveOwners = new Set([
  'tooltip-trigger',
  'hover-card-trigger',
  'dialog-root',
  'dialog-content',
  'dialog-footer',
  'dialog-header',
  'alert-dialog-root',
  'alert-dialog-content',
  'alert-dialog-footer',
  'drawer-root',
  'drawer-content',
  'drawer-footer',
  'popover-content',
  'tabs-content',
  'card-root',
  'card-content',
  'card-footer',
  'style-scope',
  'fieldset-root',
  'field-root',
]);
const commandOwners = new Set([
  'dialog-trigger',
  'dialog-close',
  'drawer-trigger',
  'drawer-close',
  'alert-dialog-trigger',
  'alert-dialog-action',
  'alert-dialog-cancel',
  'popover-trigger',
  'popover-close',
  'toast-action',
  'toast-close',
  'select-trigger',
  'field-select-trigger',
  'dropdown-trigger',
  'dropdown-menu-trigger',
  'navigation-menu-trigger',
  'combobox-trigger',
  'autocomplete-trigger',
  'collapsible-trigger',
  'accordion-trigger',
  'tabs-trigger',
  'date-picker-trigger',
  'checkbox-group-item',
  'checkbox-group-all',
  'field-checkbox',
  'switch-root',
  'field-switch',
  'toggle-group-item',
  'radio-group-item',
  'toolbar-button',
  'form-submit',
  'form-reset',
  'button',
  'toggle',
  'checkbox-root',
]);

export function adapterTrigger(id: string): boolean | undefined {
  const part = id.replace(/^(?:base|brutalist|duostrap|shadcn|liquid-glass)-/, '');
  if (passiveOwners.has(part)) return false;
  if (commandOwners.has(part)) return true;
  return undefined;
}
