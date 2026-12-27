import {
  type PrototypeModuleLoader,
  collectionLoaders,
  dropdownExtensionLoaders,
  menuLoaders,
  modulePartLoaders,
  protoLoader,
} from './helpers';

export const shadcnPrototypeModules: Record<string, PrototypeModuleLoader> = {
  ...menuLoaders('shadcn-menubar', 'menubar', () => import('@proto.ui/prototypes-shadcn/menubar')),
  ...menuLoaders(
    'shadcn-context-menu',
    'contextMenu',
    () => import('@proto.ui/prototypes-shadcn/context-menu')
  ),
  ...collectionLoaders(
    'shadcn',
    'autocomplete',
    () => import('@proto.ui/prototypes-shadcn/autocomplete')
  ),
  ...collectionLoaders('shadcn', 'combobox', () => import('@proto.ui/prototypes-shadcn/combobox')),
  ...collectionLoaders('shadcn', 'command', () => import('@proto.ui/prototypes-shadcn/command')),
  ...dropdownExtensionLoaders('shadcn', () => import('@proto.ui/prototypes-shadcn/dropdown')),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/async-region'), {
    'shadcn-async-region-root': 'asyncRegionRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/live-region'), {
    'shadcn-live-region-root': 'liveRegionRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/image'), {
    'shadcn-image-root': 'imageRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/table'), {
    'shadcn-table-root': 'tableRoot',
    'shadcn-table-caption': 'tableCaption',
    'shadcn-table-row': 'tableRow',
    'shadcn-table-header-cell': 'tableHeaderCell',
    'shadcn-table-cell': 'tableCell',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/transition'), {
    'shadcn-transition': 'transition',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/slider'), {
    'shadcn-slider-values-root': 'sliderValuesRoot',
    'shadcn-slider-values-track': 'sliderValuesTrack',
    'shadcn-slider-values-thumb': 'sliderValuesThumb',
    'shadcn-slider-values-indicator': 'sliderValuesIndicator',
    'shadcn-slider-values-label': 'sliderValuesLabel',
    'shadcn-slider-values-value': 'sliderValuesValue',
    'shadcn-slider-root': 'sliderRoot',
    'shadcn-slider-label': 'sliderLabel',
    'shadcn-slider-track': 'sliderTrack',
    'shadcn-slider-indicator': 'sliderIndicator',
    'shadcn-slider-thumb': 'sliderThumb',
    'shadcn-slider-value': 'sliderValue',
    'shadcn-slider-field-thumb': 'sliderFieldThumb',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/input-shell'), {
    'shadcn-input-shell-control': 'inputShellControl',
    'shadcn-input-shell': 'inputShell',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/field'), {
    'shadcn-field-textarea': 'fieldTextarea',
    'shadcn-field-checkbox': 'fieldCheckbox',
    'shadcn-field-radio-group': 'fieldRadioGroup',
    'shadcn-field-select-trigger': 'fieldSelectTrigger',
    'shadcn-field-switch': 'fieldSwitch',
    'shadcn-field-root': 'fieldRoot',
    'shadcn-field-label': 'fieldLabel',
    'shadcn-field-control': 'fieldControl',
    'shadcn-field-description': 'fieldDescription',
    'shadcn-field-error': 'fieldError',
    'shadcn-field-validity': 'fieldValidity',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/tabs'), {
    'shadcn-tabs-indicator': 'shadcnTabsIndicator',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/select'), {
    'shadcn-select-group': 'selectGroup',
    'shadcn-select-label': 'selectLabel',
    'shadcn-select-separator': 'selectSeparator',
    'shadcn-select-surface': 'selectSurface',
    'shadcn-select-viewport': 'selectViewport',
    'shadcn-select-item-text': 'selectItemText',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/alert-dialog'), {
    'shadcn-alert-dialog-root': 'alertDialogRoot',
    'shadcn-alert-dialog-trigger': 'alertDialogTrigger',
    'shadcn-alert-dialog-content': 'alertDialogContent',
    'shadcn-alert-dialog-header': 'alertDialogHeader',
    'shadcn-alert-dialog-footer': 'alertDialogFooter',
    'shadcn-alert-dialog-title': 'alertDialogTitle',
    'shadcn-alert-dialog-description': 'alertDialogDescription',
    'shadcn-alert-dialog-cancel': 'alertDialogCancel',
    'shadcn-alert-dialog-action': 'alertDialogAction',
    'shadcn-alert-dialog-mask': 'alertDialogMask',
  }),
  ...modulePartLoaders(() => import('../../../content/docs/drawer-command-buttons.shared'), {
    'demo-shadcn-drawer-trigger-button': 'drawerTriggerButton',
    'demo-shadcn-drawer-close-button': 'drawerCloseButton',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/drawer'), {
    'shadcn-drawer-root': 'drawerRoot',
    'shadcn-drawer-trigger': 'drawerTrigger',
    'shadcn-drawer-content': 'drawerContent',
    'shadcn-drawer-title': 'drawerTitle',
    'shadcn-drawer-description': 'drawerDescription',
    'shadcn-drawer-close': 'drawerClose',
    'shadcn-drawer-mask': 'drawerMask',
    'shadcn-drawer-header': 'drawerHeader',
    'shadcn-drawer-footer': 'drawerFooter',
    'shadcn-drawer-handle': 'drawerHandle',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/popover'), {
    'shadcn-popover-root': 'popoverRoot',
    'shadcn-popover-trigger': 'popoverTrigger',
    'shadcn-popover-content': 'popoverContent',
    'shadcn-popover-title': 'popoverTitle',
    'shadcn-popover-description': 'popoverDescription',
    'shadcn-popover-close': 'popoverClose',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/toggle-group'), {
    'shadcn-toggle-group-root': 'toggleGroupRoot',
    'shadcn-toggle-group-item': 'toggleGroupItem',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/toolbar'), {
    'shadcn-toolbar-root': 'toolbarRoot',
    'shadcn-toolbar-button': 'toolbarButton',
    'shadcn-toolbar-separator': 'toolbarSeparator',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/toast'), {
    'shadcn-toast-root': 'toastRoot',
    'shadcn-toast-viewport': 'toastViewport',
    'shadcn-toast-title': 'toastTitle',
    'shadcn-toast-description': 'toastDescription',
    'shadcn-toast-action': 'toastAction',
    'shadcn-toast-close': 'toastClose',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/autocomplete'), {
    'shadcn-autocomplete-root': 'autocompleteRoot',
    'shadcn-autocomplete-input': 'autocompleteInput',
    'shadcn-autocomplete-content': 'autocompleteContent',
    'shadcn-autocomplete-item': 'autocompleteItem',
    'shadcn-autocomplete-empty': 'autocompleteEmpty',
    'shadcn-autocomplete-trigger': 'autocompleteTrigger',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/combobox'), {
    'shadcn-combobox-root': 'comboboxRoot',
    'shadcn-combobox-input': 'comboboxInput',
    'shadcn-combobox-content': 'comboboxContent',
    'shadcn-combobox-item': 'comboboxItem',
    'shadcn-combobox-empty': 'comboboxEmpty',
    'shadcn-combobox-trigger': 'comboboxTrigger',
  }),
  'shadcn-command-root': protoLoader(
    'shadcn-command-root',
    () => import('../../../../../../packages/prototypes/shadcn/src/command/root.proto')
  ),
  'shadcn-command-input': protoLoader(
    'shadcn-command-input',
    () => import('../../../../../../packages/prototypes/shadcn/src/command/input.proto')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/command'), {
    'shadcn-command-input-wrapper': 'commandInputWrapper',
  }),
  'shadcn-command-content': protoLoader(
    'shadcn-command-content',
    () => import('../../../../../../packages/prototypes/shadcn/src/command/content.proto')
  ),
  'shadcn-command-item': protoLoader(
    'shadcn-command-item',
    () => import('../../../../../../packages/prototypes/shadcn/src/command/item.proto')
  ),
  'shadcn-command-empty': protoLoader(
    'shadcn-command-empty',
    () => import('../../../../../../packages/prototypes/shadcn/src/command/empty.proto')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/navigation-menu'), {
    'shadcn-navigation-menu-root': 'navigationMenuRoot',
    'shadcn-navigation-menu-trigger': 'navigationMenuTrigger',
    'shadcn-navigation-menu-content': 'navigationMenuContent',
    'shadcn-navigation-menu-item': 'navigationMenuItem',
    'shadcn-navigation-menu-link': 'navigationMenuLink',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/progress'), {
    'shadcn-progress-root': 'progressRoot',
    'shadcn-progress-label': 'progressLabel',
    'shadcn-progress-track': 'progressTrack',
    'shadcn-progress-indicator': 'progressIndicator',
    'shadcn-progress-value': 'progressValue',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/meter'), {
    'shadcn-meter-root': 'meterRoot',
    'shadcn-meter-label': 'meterLabel',
    'shadcn-meter-track': 'meterTrack',
    'shadcn-meter-indicator': 'meterIndicator',
    'shadcn-meter-value': 'meterValue',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/fieldset'), {
    'shadcn-fieldset-root': 'fieldsetRoot',
    'shadcn-fieldset-legend': 'fieldsetLegend',
    'shadcn-fieldset-description': 'fieldsetDescription',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/form'), {
    'shadcn-form-root': 'formRoot',
    'shadcn-form-field': 'formField',
    'shadcn-form-submit': 'formSubmit',
    'shadcn-form-reset': 'formReset',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/checkbox-group'), {
    'shadcn-checkbox-group-root': 'checkboxGroupRoot',
    'shadcn-checkbox-group-item': 'checkboxGroupItem',
    'shadcn-checkbox-group-all': 'checkboxGroupAll',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/number-field'), {
    'shadcn-number-field-root': 'numberFieldRoot',
    'shadcn-number-field-label': 'numberFieldLabel',
    'shadcn-number-field-input': 'numberFieldInput',
    'shadcn-number-field-increment': 'numberFieldIncrement',
    'shadcn-number-field-decrement': 'numberFieldDecrement',
    'shadcn-number-field-control': 'numberFieldControl',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/input-otp'), {
    'shadcn-input-otp-root': 'inputOtpRoot',
    'shadcn-input-otp-input': 'inputOtpInput',
    'shadcn-input-otp-slot': 'inputOtpSlot',
    'shadcn-input-otp-separator': 'inputOtpSeparator',
    'shadcn-input-otp-control': 'inputOtpControl',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/calendar'), {
    'shadcn-calendar-root': 'calendarRoot',
    'shadcn-calendar-grid': 'calendarGrid',
    'shadcn-calendar-row': 'calendarRow',
    'shadcn-calendar-day': 'calendarDay',
    'shadcn-calendar-heading': 'calendarHeading',
    'shadcn-calendar-previous': 'calendarPrevious',
    'shadcn-calendar-next': 'calendarNext',
    'shadcn-calendar-caption': 'calendarCaption',
    'shadcn-calendar-weekdays': 'calendarWeekdays',
    'shadcn-calendar-weekday': 'calendarWeekday',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/tree'), {
    'shadcn-tree-root': 'treeRoot',
    'shadcn-tree-item': 'treeItem',
    'shadcn-tree-group': 'treeGroup',
    'shadcn-tree-toggle': 'treeToggle',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/message-scroller'), {
    'shadcn-message-scroller-root': 'messageScrollerRoot',
    'shadcn-message-scroller-viewport': 'messageScrollerViewport',
    'shadcn-message-scroller-jump': 'messageScrollerJump',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/resizable'), {
    'shadcn-resizable-root': 'resizableRoot',
    'shadcn-resizable-panel': 'resizablePanel',
    'shadcn-resizable-handle': 'resizableHandle',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/carousel'), {
    'shadcn-carousel-root': 'carouselRoot',
    'shadcn-carousel-viewport': 'carouselViewport',
    'shadcn-carousel-slide': 'carouselSlide',
    'shadcn-carousel-previous': 'carouselPrevious',
    'shadcn-carousel-next': 'carouselNext',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/virtual-list'), {
    'shadcn-virtual-list-root': 'virtualListRoot',
    'shadcn-virtual-list-viewport': 'virtualListViewport',
    'shadcn-virtual-list-content': 'virtualListContent',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/date-picker'), {
    'shadcn-date-picker-root': 'datePickerRoot',
    'shadcn-date-picker-trigger': 'datePickerTrigger',
    'shadcn-date-picker-content': 'datePickerContent',
    'shadcn-date-picker-day': 'datePickerDay',
    'shadcn-date-picker-value': 'datePickerValue',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/data-table'), {
    'shadcn-data-table-root': 'dataTableRoot',
    'shadcn-data-table-row': 'dataTableRow',
    'shadcn-data-table-header-row': 'dataTableHeaderRow',
    'shadcn-data-table-cell': 'dataTableCell',
    'shadcn-data-table-header': 'dataTableHeader',
    'shadcn-data-table-caption': 'dataTableCaption',
    'shadcn-data-table-previous': 'dataTablePrevious',
    'shadcn-data-table-next': 'dataTableNext',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/dropdown'), {
    'shadcn-dropdown-group': 'dropdownGroup',
    'shadcn-dropdown-label': 'dropdownLabel',
    'shadcn-dropdown-separator': 'dropdownSeparator',
    'shadcn-dropdown-shortcut': 'dropdownShortcut',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/style-scope'), {
    'shadcn-style-scope': 'styleScope',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/accordion'), {
    'shadcn-accordion-root': 'accordionRoot',
    'shadcn-accordion-item': 'accordionItem',
    'shadcn-accordion-heading': 'accordionHeading',
    'shadcn-accordion-trigger': 'accordionTrigger',
    'shadcn-accordion-content': 'accordionContent',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/collapsible'), {
    'shadcn-collapsible-root': 'collapsibleRoot',
    'shadcn-collapsible-trigger': 'collapsibleTrigger',
    'shadcn-collapsible-content': 'collapsibleContent',
  }),
  'shadcn-label-root': protoLoader(
    'shadcn-label-root',
    () => import('@proto.ui/prototypes-shadcn/label')
  ),
  'shadcn-text-root': protoLoader(
    'shadcn-text-root',
    () => import('@proto.ui/prototypes-shadcn/text')
  ),
  'shadcn-surface-root': protoLoader(
    'shadcn-surface-root',
    () => import('@proto.ui/prototypes-shadcn/surface')
  ),
  'shadcn-button': protoLoader(
    'shadcn-button',
    () => import('../../../../../../packages/prototypes/shadcn/src/button/index')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/card'), {
    'shadcn-card-root': 'ShadcnCardRoot',
    'shadcn-card-header': 'ShadcnCardHeader',
    'shadcn-card-content': 'ShadcnCardContent',
    'shadcn-card-footer': 'ShadcnCardFooter',
  }),
  'shadcn-toggle': protoLoader(
    'shadcn-toggle',
    () => import('../../../../../../packages/prototypes/shadcn/src/toggle/index')
  ),
  'shadcn-separator-root': protoLoader(
    'shadcn-separator-root',
    () => import('@proto.ui/prototypes-shadcn/separator')
  ),
  'shadcn-switch-root': protoLoader(
    'shadcn-switch-root',
    () => import('../../../../../../packages/prototypes/shadcn/src/switch/root.proto')
  ),
  'shadcn-switch-thumb': protoLoader(
    'shadcn-switch-thumb',
    () => import('../../../../../../packages/prototypes/shadcn/src/switch/thumb.proto')
  ),
  'shadcn-tabs-root': protoLoader(
    'shadcn-tabs-root',
    () => import('../../../../../../packages/prototypes/shadcn/src/tabs/root.proto')
  ),
  'shadcn-tabs-list': protoLoader(
    'shadcn-tabs-list',
    () => import('../../../../../../packages/prototypes/shadcn/src/tabs/list.proto')
  ),
  'shadcn-tabs-trigger': protoLoader(
    'shadcn-tabs-trigger',
    () => import('../../../../../../packages/prototypes/shadcn/src/tabs/trigger.proto')
  ),
  'shadcn-tabs-content': protoLoader(
    'shadcn-tabs-content',
    () => import('../../../../../../packages/prototypes/shadcn/src/tabs/content.proto')
  ),
  'shadcn-hover-card-root': protoLoader(
    'shadcn-hover-card-root',
    () => import('../../../../../../packages/prototypes/shadcn/src/hover-card/root.proto')
  ),
  'shadcn-hover-card-trigger': protoLoader(
    'shadcn-hover-card-trigger',
    () => import('../../../../../../packages/prototypes/shadcn/src/hover-card/trigger.proto')
  ),
  'shadcn-hover-card-content': protoLoader(
    'shadcn-hover-card-content',
    () => import('../../../../../../packages/prototypes/shadcn/src/hover-card/content.proto')
  ),
  'shadcn-dropdown-root': protoLoader(
    'shadcn-dropdown-root',
    () => import('../../../../../../packages/prototypes/shadcn/src/dropdown/root.proto')
  ),
  'shadcn-dropdown-trigger': protoLoader(
    'shadcn-dropdown-trigger',
    () => import('../../../../../../packages/prototypes/shadcn/src/dropdown/trigger.proto')
  ),
  'shadcn-dropdown-content': protoLoader(
    'shadcn-dropdown-content',
    () => import('../../../../../../packages/prototypes/shadcn/src/dropdown/content.proto')
  ),
  'shadcn-dropdown-item': protoLoader(
    'shadcn-dropdown-item',
    () => import('../../../../../../packages/prototypes/shadcn/src/dropdown/item.proto')
  ),
  'shadcn-select-root': protoLoader(
    'shadcn-select-root',
    () => import('../../../../../../packages/prototypes/shadcn/src/select/root.proto')
  ),
  'shadcn-select-trigger': protoLoader(
    'shadcn-select-trigger',
    () => import('../../../../../../packages/prototypes/shadcn/src/select/trigger.proto')
  ),
  'shadcn-select-value': protoLoader(
    'shadcn-select-value',
    () => import('../../../../../../packages/prototypes/shadcn/src/select/value.proto')
  ),
  'shadcn-select-content': protoLoader(
    'shadcn-select-content',
    () => import('../../../../../../packages/prototypes/shadcn/src/select/content.proto')
  ),
  'shadcn-select-item': protoLoader(
    'shadcn-select-item',
    () => import('../../../../../../packages/prototypes/shadcn/src/select/item.proto')
  ),
  'shadcn-dialog-root': protoLoader(
    'shadcn-dialog-root',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/root.proto')
  ),
  'shadcn-dialog-trigger': protoLoader(
    'shadcn-dialog-trigger',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/trigger.proto')
  ),
  'shadcn-dialog-mask': protoLoader(
    'shadcn-dialog-mask',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/overlay.proto')
  ),
  'shadcn-dialog-content': protoLoader(
    'shadcn-dialog-content',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/content.proto')
  ),
  'shadcn-dialog-title': protoLoader(
    'shadcn-dialog-title',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/title.proto')
  ),
  'shadcn-dialog-description': protoLoader(
    'shadcn-dialog-description',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/description.proto')
  ),
  'shadcn-dialog-close': protoLoader(
    'shadcn-dialog-close',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/close.proto')
  ),
  'shadcn-dialog-close-icon': protoLoader(
    'shadcn-dialog-close-icon',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/close-icon.proto')
  ),
  'shadcn-dialog-header': protoLoader(
    'shadcn-dialog-header',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/header.proto')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/checkbox'), {
    'shadcn-checkbox-root': 'shadcnCheckboxRoot',
    'shadcn-checkbox-indicator': 'shadcnCheckboxIndicator',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/radio-group'), {
    'shadcn-radio-group-root': 'shadcnRadioGroupRoot',
    'shadcn-radio-group-item': 'shadcnRadioGroupItem',
    'shadcn-radio-group-indicator': 'shadcnRadioGroupIndicator',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/scroll-area'), {
    'shadcn-scroll-area-root': 'shadcnScrollAreaRoot',
    'shadcn-scroll-area-viewport': 'shadcnScrollAreaViewport',
    'shadcn-scroll-area-scrollbar': 'shadcnScrollAreaScrollbar',
    'shadcn-scroll-area-thumb': 'shadcnScrollAreaThumb',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-shadcn/tooltip'), {
    'shadcn-tooltip-group': 'shadcnTooltipGroup',
    'shadcn-tooltip-root': 'shadcnTooltipRoot',
    'shadcn-tooltip-trigger': 'shadcnTooltipTrigger',
    'shadcn-tooltip-content': 'shadcnTooltipContent',
  }),
  'shadcn-textarea-root': protoLoader(
    'shadcn-textarea-root',
    () => import('@proto.ui/prototypes-shadcn/textarea')
  ),
  'shadcn-input-root': protoLoader(
    'shadcn-input-root',
    () => import('@proto.ui/prototypes-shadcn/input')
  ),
  'shadcn-command-dialog-mask': protoLoader(
    'shadcn-command-dialog-mask',
    () => import('../../../../../../packages/prototypes/shadcn/src/command/dialog-mask.proto')
  ),
  'shadcn-command-dialog-content': protoLoader(
    'shadcn-command-dialog-content',
    () => import('../../../../../../packages/prototypes/shadcn/src/command/dialog-content.proto')
  ),
  'shadcn-dialog-footer': protoLoader(
    'shadcn-dialog-footer',
    () => import('../../../../../../packages/prototypes/shadcn/src/dialog/footer.proto')
  ),
};
