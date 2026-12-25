import {
  type PrototypeModuleLoader,
  collectionLoaders,
  dropdownExtensionLoaders,
  menuLoaders,
  modulePartLoaders,
  protoLoader,
} from './helpers';

export const basePrototypeModules: Record<string, PrototypeModuleLoader> = {
  ...menuLoaders('base-menubar', 'menubar', () => import('@proto.ui/prototypes-base/menubar')),
  ...menuLoaders(
    'base-context-menu',
    'contextMenu',
    () => import('@proto.ui/prototypes-base/context-menu')
  ),
  ...collectionLoaders(
    'base',
    'autocomplete',
    () => import('@proto.ui/prototypes-base/autocomplete')
  ),
  ...collectionLoaders('base', 'combobox', () => import('@proto.ui/prototypes-base/combobox')),
  ...collectionLoaders('base', 'command', () => import('@proto.ui/prototypes-base/command')),
  ...dropdownExtensionLoaders('base', () => import('@proto.ui/prototypes-base/dropdown')),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/field'), {
    'base-field-switch': 'fieldSwitch',
    'base-field-checkbox': 'fieldCheckbox',
    'base-field-radio-group': 'fieldRadioGroup',
    'base-field-textarea': 'fieldTextarea',
    'base-field-root': 'fieldRoot',
    'base-field-label': 'fieldLabel',
    'base-field-control': 'fieldControl',
    'base-field-description': 'fieldDescription',
    'base-field-error': 'fieldError',
    'base-field-validity': 'fieldValidity',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/alert-dialog'), {
    'base-alert-dialog-root': 'alertDialogRoot',
    'base-alert-dialog-trigger': 'alertDialogTrigger',
    'base-alert-dialog-content': 'alertDialogContent',
    'base-alert-dialog-title': 'alertDialogTitle',
    'base-alert-dialog-description': 'alertDialogDescription',
    'base-alert-dialog-cancel': 'alertDialogCancel',
    'base-alert-dialog-action': 'alertDialogAction',
    'base-alert-dialog-mask': 'alertDialogMask',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/drawer'), {
    'base-drawer-root': 'drawerRoot',
    'base-drawer-trigger': 'drawerTrigger',
    'base-drawer-content': 'drawerContent',
    'base-drawer-title': 'drawerTitle',
    'base-drawer-description': 'drawerDescription',
    'base-drawer-close': 'drawerClose',
    'base-drawer-mask': 'drawerMask',
    'base-drawer-handle': 'drawerHandle',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/popover'), {
    'base-popover-root': 'popoverRoot',
    'base-popover-trigger': 'popoverTrigger',
    'base-popover-content': 'popoverContent',
    'base-popover-title': 'popoverTitle',
    'base-popover-description': 'popoverDescription',
    'base-popover-close': 'popoverClose',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/toggle-group'), {
    'base-toggle-group-root': 'toggleGroupRoot',
    'base-toggle-group-item': 'toggleGroupItem',
    'base-toggle-group-indicator': 'toggleGroupIndicator',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/toolbar'), {
    'base-toolbar-root': 'toolbarRoot',
    'base-toolbar-button': 'toolbarButton',
    'base-toolbar-separator': 'toolbarSeparator',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/toast'), {
    'base-toast-root': 'toastRoot',
    'base-toast-viewport': 'toastViewport',
    'base-toast-title': 'toastTitle',
    'base-toast-description': 'toastDescription',
    'base-toast-action': 'toastAction',
    'base-toast-close': 'toastClose',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/autocomplete'), {
    'base-autocomplete-root': 'autocompleteRoot',
    'base-autocomplete-input': 'autocompleteInput',
    'base-autocomplete-content': 'autocompleteContent',
    'base-autocomplete-item': 'autocompleteItem',
    'base-autocomplete-empty': 'autocompleteEmpty',
    'base-autocomplete-trigger': 'autocompleteTrigger',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/combobox'), {
    'base-combobox-root': 'comboboxRoot',
    'base-combobox-input': 'comboboxInput',
    'base-combobox-content': 'comboboxContent',
    'base-combobox-item': 'comboboxItem',
    'base-combobox-empty': 'comboboxEmpty',
    'base-combobox-trigger': 'comboboxTrigger',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/command'), {
    'base-command-root': 'commandRoot',
    'base-command-input': 'commandInput',
    'base-command-content': 'commandContent',
    'base-command-item': 'commandItem',
    'base-command-empty': 'commandEmpty',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/navigation-menu'), {
    'base-navigation-menu-root': 'navigationMenuRoot',
    'base-navigation-menu-trigger': 'navigationMenuTrigger',
    'base-navigation-menu-content': 'navigationMenuContent',
    'base-navigation-menu-item': 'navigationMenuItem',
    'base-navigation-menu-link': 'navigationMenuLink',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/progress'), {
    'base-progress-root': 'progressRoot',
    'base-progress-label': 'progressLabel',
    'base-progress-track': 'progressTrack',
    'base-progress-indicator': 'progressIndicator',
    'base-progress-value': 'progressValue',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/meter'), {
    'base-meter-root': 'meterRoot',
    'base-meter-label': 'meterLabel',
    'base-meter-track': 'meterTrack',
    'base-meter-indicator': 'meterIndicator',
    'base-meter-value': 'meterValue',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/fieldset'), {
    'base-fieldset-root': 'fieldsetRoot',
    'base-fieldset-legend': 'fieldsetLegend',
    'base-fieldset-description': 'fieldsetDescription',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/form'), {
    'base-form-root': 'formRoot',
    'base-form-field': 'formField',
    'base-form-submit': 'formSubmit',
    'base-form-reset': 'formReset',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/checkbox-group'), {
    'base-checkbox-group-root': 'checkboxGroupRoot',
    'base-checkbox-group-item': 'checkboxGroupItem',
    'base-checkbox-group-all': 'checkboxGroupAll',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/slider'), {
    'base-slider-root': 'sliderRoot',
    'base-slider-label': 'sliderLabel',
    'base-slider-track': 'sliderTrack',
    'base-slider-indicator': 'sliderIndicator',
    'base-slider-thumb': 'sliderThumb',
    'base-slider-value': 'sliderValue',
    'base-slider-values-root': 'sliderValuesRoot',
    'base-slider-values-track': 'sliderValuesTrack',
    'base-slider-values-thumb': 'sliderValuesThumb',
    'base-slider-values-indicator': 'sliderValuesIndicator',
    'base-slider-values-label': 'sliderValuesLabel',
    'base-slider-values-value': 'sliderValuesValue',
    'base-slider-field-thumb': 'sliderFieldThumb',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/number-field'), {
    'base-number-field-root': 'numberFieldRoot',
    'base-number-field-label': 'numberFieldLabel',
    'base-number-field-input': 'numberFieldInput',
    'base-number-field-increment': 'numberFieldIncrement',
    'base-number-field-decrement': 'numberFieldDecrement',
    'base-number-field-control': 'numberFieldControl',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/input-otp'), {
    'base-input-otp-root': 'inputOtpRoot',
    'base-input-otp-input': 'inputOtpInput',
    'base-input-otp-slot': 'inputOtpSlot',
    'base-input-otp-separator': 'inputOtpSeparator',
    'base-input-otp-control': 'inputOtpControl',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/calendar'), {
    'base-calendar-root': 'calendarRoot',
    'base-calendar-grid': 'calendarGrid',
    'base-calendar-row': 'calendarRow',
    'base-calendar-day': 'calendarDay',
    'base-calendar-heading': 'calendarHeading',
    'base-calendar-previous': 'calendarPrevious',
    'base-calendar-next': 'calendarNext',
    'base-calendar-caption': 'calendarCaption',
    'base-calendar-weekdays': 'calendarWeekdays',
    'base-calendar-weekday': 'calendarWeekday',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/tree'), {
    'base-tree-root': 'treeRoot',
    'base-tree-item': 'treeItem',
    'base-tree-group': 'treeGroup',
    'base-tree-toggle': 'treeToggle',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/message-scroller'), {
    'base-message-scroller-root': 'messageScrollerRoot',
    'base-message-scroller-viewport': 'messageScrollerViewport',
    'base-message-scroller-jump': 'messageScrollerJump',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/resizable'), {
    'base-resizable-root': 'resizableRoot',
    'base-resizable-panel': 'resizablePanel',
    'base-resizable-handle': 'resizableHandle',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/carousel'), {
    'base-carousel-root': 'carouselRoot',
    'base-carousel-viewport': 'carouselViewport',
    'base-carousel-slide': 'carouselSlide',
    'base-carousel-previous': 'carouselPrevious',
    'base-carousel-next': 'carouselNext',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/virtual-list'), {
    'base-virtual-list-root': 'virtualListRoot',
    'base-virtual-list-viewport': 'virtualListViewport',
    'base-virtual-list-content': 'virtualListContent',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/date-picker'), {
    'base-date-picker-root': 'datePickerRoot',
    'base-date-picker-trigger': 'datePickerTrigger',
    'base-date-picker-content': 'datePickerContent',
    'base-date-picker-day': 'datePickerDay',
    'base-date-picker-value': 'datePickerValue',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/data-table'), {
    'base-data-table-root': 'dataTableRoot',
    'base-data-table-row': 'dataTableRow',
    'base-data-table-header-row': 'dataTableHeaderRow',
    'base-data-table-cell': 'dataTableCell',
    'base-data-table-header': 'dataTableHeader',
    'base-data-table-caption': 'dataTableCaption',
    'base-data-table-previous': 'dataTablePrevious',
    'base-data-table-next': 'dataTableNext',
  }),
  'base-dropdown-group': protoLoader(
    'base-dropdown-group',
    () => import('../../../../../../packages/prototypes/base/src/dropdown/group.proto')
  ),
  'base-dropdown-label': protoLoader(
    'base-dropdown-label',
    () => import('../../../../../../packages/prototypes/base/src/dropdown/label.proto')
  ),
  'base-dropdown-separator': protoLoader(
    'base-dropdown-separator',
    () => import('../../../../../../packages/prototypes/base/src/dropdown/separator.proto')
  ),
  'base-dropdown-shortcut': protoLoader(
    'base-dropdown-shortcut',
    () => import('../../../../../../packages/prototypes/base/src/dropdown/shortcut.proto')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/accordion'), {
    'base-accordion-root': 'accordionRoot',
    'base-accordion-item': 'accordionItem',
    'base-accordion-heading': 'accordionHeading',
    'base-accordion-trigger': 'accordionTrigger',
    'base-accordion-content': 'accordionContent',
  }),
  'base-label-root': protoLoader(
    'base-label-root',
    () => import('@proto.ui/prototypes-base/label')
  ),
  'base-surface-root': protoLoader(
    'base-surface-root',
    () => import('@proto.ui/prototypes-base/surface')
  ),
  'base-text-root': protoLoader('base-text-root', () => import('@proto.ui/prototypes-base/text')),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/button'), {
    'base-button': 'button',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/toggle'), {
    'base-toggle': 'toggle',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/collapsible'), {
    'base-collapsible-root': 'collapsibleRoot',
    'base-collapsible-trigger': 'collapsibleTrigger',
    'base-collapsible-content': 'collapsibleContent',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/switch'), {
    'base-switch-root': 'switchRoot',
    'base-switch-thumb': 'switchThumb',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/tabs'), {
    'base-tabs-root': 'tabsRoot',
    'base-tabs-list': 'tabsList',
    'base-tabs-trigger': 'tabsTrigger',
    'base-tabs-content': 'tabsContent',
    'base-tabs-indicator': 'tabsIndicator',
  }),
  'base-separator-root': protoLoader(
    'base-separator-root',
    () => import('@proto.ui/prototypes-base/separator')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/scroll-area'), {
    'base-scroll-area-root': 'scrollAreaRoot',
    'base-scroll-area-viewport': 'scrollAreaViewport',
    'base-scroll-area-scrollbar': 'scrollAreaScrollbar',
    'base-scroll-area-thumb': 'scrollAreaThumb',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/textarea'), {
    'base-textarea-root': 'textareaRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/input'), {
    'base-input-root': 'inputRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/selectable-row'), {
    'base-selectable-row': 'selectableRow',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/image'), {
    'base-image-root': 'imageRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/table'), {
    'base-table-root': 'tableRoot',
    'base-table-caption': 'tableCaption',
    'base-table-row': 'tableRow',
    'base-table-header-cell': 'tableHeaderCell',
    'base-table-cell': 'tableCell',
  }),
  'base-live-region-root': protoLoader(
    'base-live-region-root',
    () => import('@proto.ui/prototypes-base/live-region')
  ),
  'base-async-region-root': protoLoader(
    'base-async-region-root',
    () => import('@proto.ui/prototypes-base/async-region')
  ),
  'base-hover-card-root': protoLoader(
    'base-hover-card-root',
    () => import('../../../../../../packages/prototypes/base/src/hover-card/root.proto')
  ),
  'base-hover-card-trigger': protoLoader(
    'base-hover-card-trigger',
    () => import('../../../../../../packages/prototypes/base/src/hover-card/trigger.proto')
  ),
  'base-hover-card-content': protoLoader(
    'base-hover-card-content',
    () => import('../../../../../../packages/prototypes/base/src/hover-card/content.proto')
  ),
  'base-tooltip-group': protoLoader(
    'base-tooltip-group',
    () => import('../../../../../../packages/prototypes/base/src/tooltip/group.proto')
  ),
  'base-tooltip-root': protoLoader(
    'base-tooltip-root',
    () => import('../../../../../../packages/prototypes/base/src/tooltip/root.proto')
  ),
  'base-tooltip-trigger': protoLoader(
    'base-tooltip-trigger',
    () => import('../../../../../../packages/prototypes/base/src/tooltip/trigger.proto')
  ),
  'base-tooltip-content': protoLoader(
    'base-tooltip-content',
    () => import('../../../../../../packages/prototypes/base/src/tooltip/content.proto')
  ),
  'base-dropdown-root': protoLoader(
    'base-dropdown-root',
    () => import('../../../../../../packages/prototypes/base/src/dropdown/root.proto')
  ),
  'base-dropdown-trigger': protoLoader(
    'base-dropdown-trigger',
    () => import('../../../../../../packages/prototypes/base/src/dropdown/trigger.proto')
  ),
  'base-dropdown-content': protoLoader(
    'base-dropdown-content',
    () => import('../../../../../../packages/prototypes/base/src/dropdown/content.proto')
  ),
  'base-dropdown-item': protoLoader(
    'base-dropdown-item',
    () => import('../../../../../../packages/prototypes/base/src/dropdown/item.proto')
  ),
  'base-checkbox-root': protoLoader(
    'base-checkbox-root',
    () => import('../../../../../../packages/prototypes/base/src/checkbox/root.proto')
  ),
  'base-checkbox-indicator': protoLoader(
    'base-checkbox-indicator',
    () => import('../../../../../../packages/prototypes/base/src/checkbox/indicator.proto')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/radio-group'), {
    'base-radio-group-root': 'radioGroupRoot',
    'base-radio-group-item': 'radioGroupItem',
    'base-radio-group-indicator': 'radioGroupIndicator',
  }),
  'base-transition': protoLoader(
    'base-transition',
    () => import('../../../../../../packages/prototypes/base/src/transition/transition.proto')
  ),
  'base-select-root': protoLoader(
    'base-select-root',
    () => import('../../../../../../packages/prototypes/base/src/select/root.proto')
  ),
  'base-select-trigger': protoLoader(
    'base-select-trigger',
    () => import('../../../../../../packages/prototypes/base/src/select/trigger.proto')
  ),
  'base-select-value': protoLoader(
    'base-select-value',
    () => import('../../../../../../packages/prototypes/base/src/select/value.proto')
  ),
  'base-select-content': protoLoader(
    'base-select-content',
    () => import('../../../../../../packages/prototypes/base/src/select/content.proto')
  ),
  'base-select-item': protoLoader(
    'base-select-item',
    () => import('../../../../../../packages/prototypes/base/src/select/item.proto')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-base/select'), {
    'base-select-surface': 'selectSurface',
    'base-select-viewport': 'selectViewport',
    'base-select-item-text': 'selectItemText',
    'base-select-group': 'selectGroup',
    'base-select-label': 'selectLabel',
    'base-select-separator': 'selectSeparator',
  }),
  'base-dialog-root': protoLoader(
    'base-dialog-root',
    () => import('../../../../../../packages/prototypes/base/src/dialog/root.proto')
  ),
  'base-dialog-trigger': protoLoader(
    'base-dialog-trigger',
    () => import('../../../../../../packages/prototypes/base/src/dialog/trigger.proto')
  ),
  'base-dialog-mask': protoLoader(
    'base-dialog-mask',
    () => import('../../../../../../packages/prototypes/base/src/dialog/overlay.proto')
  ),
  'base-dialog-content': protoLoader(
    'base-dialog-content',
    () => import('../../../../../../packages/prototypes/base/src/dialog/content.proto')
  ),
  'base-dialog-title': protoLoader(
    'base-dialog-title',
    () => import('../../../../../../packages/prototypes/base/src/dialog/title.proto')
  ),
  'base-dialog-description': protoLoader(
    'base-dialog-description',
    () => import('../../../../../../packages/prototypes/base/src/dialog/description.proto')
  ),
  'base-dialog-close': protoLoader(
    'base-dialog-close',
    () => import('../../../../../../packages/prototypes/base/src/dialog/close.proto')
  ),
};
