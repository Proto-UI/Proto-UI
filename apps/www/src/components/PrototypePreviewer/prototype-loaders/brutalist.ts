import {
  type PrototypeModuleLoader,
  collectionLoaders,
  dropdownExtensionLoaders,
  menuLoaders,
  modulePartLoaders,
  protoLoader,
} from './helpers';

export const brutalistPrototypeModules: Record<string, PrototypeModuleLoader> = {
  ...menuLoaders(
    'brutalist-menubar',
    'menubar',
    () => import('@proto.ui/prototypes-brutalist/menubar')
  ),
  ...menuLoaders(
    'brutalist-context-menu',
    'contextMenu',
    () => import('@proto.ui/prototypes-brutalist/context-menu')
  ),
  ...collectionLoaders(
    'brutalist',
    'autocomplete',
    () => import('@proto.ui/prototypes-brutalist/autocomplete')
  ),
  ...collectionLoaders(
    'brutalist',
    'combobox',
    () => import('@proto.ui/prototypes-brutalist/combobox')
  ),
  ...collectionLoaders(
    'brutalist',
    'command',
    () => import('@proto.ui/prototypes-brutalist/command')
  ),
  ...dropdownExtensionLoaders('brutalist', () => import('@proto.ui/prototypes-brutalist/dropdown')),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/slider'), {
    'brutalist-slider-values-root': 'sliderValuesRoot',
    'brutalist-slider-values-track': 'sliderValuesTrack',
    'brutalist-slider-values-thumb': 'sliderValuesThumb',
    'brutalist-slider-values-indicator': 'sliderValuesIndicator',
    'brutalist-slider-values-label': 'sliderValuesLabel',
    'brutalist-slider-values-value': 'sliderValuesValue',
    'brutalist-slider-root': 'sliderRoot',
    'brutalist-slider-label': 'sliderLabel',
    'brutalist-slider-track': 'sliderTrack',
    'brutalist-slider-indicator': 'sliderIndicator',
    'brutalist-slider-thumb': 'sliderThumb',
    'brutalist-slider-value': 'sliderValue',
    'brutalist-slider-field-thumb': 'sliderFieldThumb',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/live-region'), {
    'brutalist-live-region-root': 'liveRegionRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/async-region'), {
    'brutalist-async-region-root': 'asyncRegionRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/table'), {
    'brutalist-table-root': 'brutalistTableRoot',
    'brutalist-table-caption': 'brutalistTableCaption',
    'brutalist-table-row': 'brutalistTableRow',
    'brutalist-table-header-cell': 'brutalistTableHeaderCell',
    'brutalist-table-cell': 'brutalistTableCell',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/image'), {
    'brutalist-image-root': 'brutalistImageRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/field'), {
    'brutalist-field-checkbox': 'fieldCheckbox',
    'brutalist-field-radio-group': 'fieldRadioGroup',
    'brutalist-field-switch': 'fieldSwitch',
    'brutalist-field-textarea': 'fieldTextarea',
    'brutalist-field-root': 'fieldRoot',
    'brutalist-field-label': 'fieldLabel',
    'brutalist-field-control': 'fieldControl',
    'brutalist-field-description': 'fieldDescription',
    'brutalist-field-error': 'fieldError',
    'brutalist-field-validity': 'fieldValidity',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/alert-dialog'), {
    'brutalist-alert-dialog-root': 'alertDialogRoot',
    'brutalist-alert-dialog-trigger': 'alertDialogTrigger',
    'brutalist-alert-dialog-content': 'alertDialogContent',
    'brutalist-alert-dialog-header': 'alertDialogHeader',
    'brutalist-alert-dialog-footer': 'alertDialogFooter',
    'brutalist-alert-dialog-title': 'alertDialogTitle',
    'brutalist-alert-dialog-description': 'alertDialogDescription',
    'brutalist-alert-dialog-cancel': 'alertDialogCancel',
    'brutalist-alert-dialog-action': 'alertDialogAction',
    'brutalist-alert-dialog-mask': 'alertDialogMask',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/drawer'), {
    'brutalist-drawer-root': 'drawerRoot',
    'brutalist-drawer-trigger': 'drawerTrigger',
    'brutalist-drawer-content': 'drawerContent',
    'brutalist-drawer-title': 'drawerTitle',
    'brutalist-drawer-description': 'drawerDescription',
    'brutalist-drawer-close': 'drawerClose',
    'brutalist-drawer-mask': 'drawerMask',
    'brutalist-drawer-handle': 'drawerHandle',
    'brutalist-drawer-header': 'drawerHeader',
    'brutalist-drawer-footer': 'drawerFooter',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/popover'), {
    'brutalist-popover-root': 'popoverRoot',
    'brutalist-popover-trigger': 'popoverTrigger',
    'brutalist-popover-content': 'popoverContent',
    'brutalist-popover-title': 'popoverTitle',
    'brutalist-popover-description': 'popoverDescription',
    'brutalist-popover-close': 'popoverClose',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/toggle-group'), {
    'brutalist-toggle-group-root': 'toggleGroupRoot',
    'brutalist-toggle-group-item': 'toggleGroupItem',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/toolbar'), {
    'brutalist-toolbar-root': 'toolbarRoot',
    'brutalist-toolbar-button': 'toolbarButton',
    'brutalist-toolbar-separator': 'toolbarSeparator',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/toast'), {
    'brutalist-toast-root': 'toastRoot',
    'brutalist-toast-viewport': 'toastViewport',
    'brutalist-toast-title': 'toastTitle',
    'brutalist-toast-description': 'toastDescription',
    'brutalist-toast-action': 'toastAction',
    'brutalist-toast-close': 'toastClose',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/autocomplete'), {
    'brutalist-autocomplete-root': 'autocompleteRoot',
    'brutalist-autocomplete-input': 'autocompleteInput',
    'brutalist-autocomplete-content': 'autocompleteContent',
    'brutalist-autocomplete-item': 'autocompleteItem',
    'brutalist-autocomplete-empty': 'autocompleteEmpty',
    'brutalist-autocomplete-trigger': 'autocompleteTrigger',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/combobox'), {
    'brutalist-combobox-root': 'comboboxRoot',
    'brutalist-combobox-input': 'comboboxInput',
    'brutalist-combobox-content': 'comboboxContent',
    'brutalist-combobox-item': 'comboboxItem',
    'brutalist-combobox-empty': 'comboboxEmpty',
    'brutalist-combobox-trigger': 'comboboxTrigger',
  }),
  'brutalist-command-root': protoLoader(
    'brutalist-command-root',
    () => import('../../../../../../packages/prototypes/brutalist/src/command/root.proto')
  ),
  'brutalist-command-input': protoLoader(
    'brutalist-command-input',
    () => import('../../../../../../packages/prototypes/brutalist/src/command/input.proto')
  ),
  'brutalist-command-content': protoLoader(
    'brutalist-command-content',
    () => import('../../../../../../packages/prototypes/brutalist/src/command/content.proto')
  ),
  'brutalist-command-item': protoLoader(
    'brutalist-command-item',
    () => import('../../../../../../packages/prototypes/brutalist/src/command/item.proto')
  ),
  'brutalist-command-empty': protoLoader(
    'brutalist-command-empty',
    () => import('../../../../../../packages/prototypes/brutalist/src/command/empty.proto')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/navigation-menu'), {
    'brutalist-navigation-menu-root': 'navigationMenuRoot',
    'brutalist-navigation-menu-trigger': 'navigationMenuTrigger',
    'brutalist-navigation-menu-content': 'navigationMenuContent',
    'brutalist-navigation-menu-item': 'navigationMenuItem',
    'brutalist-navigation-menu-link': 'navigationMenuLink',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/progress'), {
    'brutalist-progress-root': 'progressRoot',
    'brutalist-progress-label': 'progressLabel',
    'brutalist-progress-track': 'progressTrack',
    'brutalist-progress-indicator': 'progressIndicator',
    'brutalist-progress-value': 'progressValue',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/meter'), {
    'brutalist-meter-root': 'meterRoot',
    'brutalist-meter-label': 'meterLabel',
    'brutalist-meter-track': 'meterTrack',
    'brutalist-meter-indicator': 'meterIndicator',
    'brutalist-meter-value': 'meterValue',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/fieldset'), {
    'brutalist-fieldset-root': 'fieldsetRoot',
    'brutalist-fieldset-legend': 'fieldsetLegend',
    'brutalist-fieldset-description': 'fieldsetDescription',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/form'), {
    'brutalist-form-root': 'formRoot',
    'brutalist-form-field': 'formField',
    'brutalist-form-submit': 'formSubmit',
    'brutalist-form-reset': 'formReset',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/checkbox-group'), {
    'brutalist-checkbox-group-root': 'checkboxGroupRoot',
    'brutalist-checkbox-group-item': 'checkboxGroupItem',
    'brutalist-checkbox-group-all': 'checkboxGroupAll',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/number-field'), {
    'brutalist-number-field-root': 'numberFieldRoot',
    'brutalist-number-field-label': 'numberFieldLabel',
    'brutalist-number-field-input': 'numberFieldInput',
    'brutalist-number-field-increment': 'numberFieldIncrement',
    'brutalist-number-field-decrement': 'numberFieldDecrement',
    'brutalist-number-field-control': 'numberFieldControl',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/input-otp'), {
    'brutalist-input-otp-root': 'inputOtpRoot',
    'brutalist-input-otp-input': 'inputOtpInput',
    'brutalist-input-otp-slot': 'inputOtpSlot',
    'brutalist-input-otp-separator': 'inputOtpSeparator',
    'brutalist-input-otp-control': 'inputOtpControl',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/calendar'), {
    'brutalist-calendar-root': 'calendarRoot',
    'brutalist-calendar-grid': 'calendarGrid',
    'brutalist-calendar-row': 'calendarRow',
    'brutalist-calendar-day': 'calendarDay',
    'brutalist-calendar-heading': 'calendarHeading',
    'brutalist-calendar-previous': 'calendarPrevious',
    'brutalist-calendar-next': 'calendarNext',
    'brutalist-calendar-caption': 'calendarCaption',
    'brutalist-calendar-weekdays': 'calendarWeekdays',
    'brutalist-calendar-weekday': 'calendarWeekday',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/tree'), {
    'brutalist-tree-root': 'treeRoot',
    'brutalist-tree-item': 'treeItem',
    'brutalist-tree-group': 'treeGroup',
    'brutalist-tree-toggle': 'treeToggle',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/message-scroller'), {
    'brutalist-message-scroller-root': 'messageScrollerRoot',
    'brutalist-message-scroller-viewport': 'messageScrollerViewport',
    'brutalist-message-scroller-jump': 'messageScrollerJump',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/resizable'), {
    'brutalist-resizable-root': 'resizableRoot',
    'brutalist-resizable-panel': 'resizablePanel',
    'brutalist-resizable-handle': 'resizableHandle',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/carousel'), {
    'brutalist-carousel-root': 'carouselRoot',
    'brutalist-carousel-viewport': 'carouselViewport',
    'brutalist-carousel-slide': 'carouselSlide',
    'brutalist-carousel-previous': 'carouselPrevious',
    'brutalist-carousel-next': 'carouselNext',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/virtual-list'), {
    'brutalist-virtual-list-root': 'virtualListRoot',
    'brutalist-virtual-list-viewport': 'virtualListViewport',
    'brutalist-virtual-list-content': 'virtualListContent',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/date-picker'), {
    'brutalist-date-picker-root': 'datePickerRoot',
    'brutalist-date-picker-trigger': 'datePickerTrigger',
    'brutalist-date-picker-content': 'datePickerContent',
    'brutalist-date-picker-day': 'datePickerDay',
    'brutalist-date-picker-value': 'datePickerValue',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/data-table'), {
    'brutalist-data-table-root': 'dataTableRoot',
    'brutalist-data-table-row': 'dataTableRow',
    'brutalist-data-table-header-row': 'dataTableHeaderRow',
    'brutalist-data-table-cell': 'dataTableCell',
    'brutalist-data-table-header': 'dataTableHeader',
    'brutalist-data-table-caption': 'dataTableCaption',
    'brutalist-data-table-previous': 'dataTablePrevious',
    'brutalist-data-table-next': 'dataTableNext',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/dropdown'), {
    'brutalist-dropdown-group': 'dropdownGroup',
    'brutalist-dropdown-label': 'dropdownLabel',
    'brutalist-dropdown-separator': 'dropdownSeparator',
    'brutalist-dropdown-shortcut': 'dropdownShortcut',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/accordion'), {
    'brutalist-accordion-root': 'accordionRoot',
    'brutalist-accordion-item': 'accordionItem',
    'brutalist-accordion-heading': 'accordionHeading',
    'brutalist-accordion-trigger': 'accordionTrigger',
    'brutalist-accordion-content': 'accordionContent',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/collapsible'), {
    'brutalist-collapsible-root': 'collapsibleRoot',
    'brutalist-collapsible-trigger': 'collapsibleTrigger',
    'brutalist-collapsible-content': 'collapsibleContent',
  }),
  'brutalist-label-root': protoLoader(
    'brutalist-label-root',
    () => import('@proto.ui/prototypes-brutalist/label')
  ),
  'brutalist-text-root': protoLoader(
    'brutalist-text-root',
    () => import('@proto.ui/prototypes-brutalist/text')
  ),
  'brutalist-surface-root': protoLoader(
    'brutalist-surface-root',
    () => import('@proto.ui/prototypes-brutalist/surface')
  ),
  'brutalist-button': protoLoader(
    'brutalist-button',
    () => import('../../../../../../packages/prototypes/brutalist/src/button/index')
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/badge'), {
    'brutalist-badge-root': 'BrutalistBadgeRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/card'), {
    'brutalist-card-root': 'BrutalistCardRoot',
    'brutalist-card-header': 'BrutalistCardHeader',
    'brutalist-card-content': 'BrutalistCardContent',
    'brutalist-card-footer': 'BrutalistCardFooter',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/separator'), {
    'brutalist-separator-root': 'BrutalistSeparatorRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/skeleton'), {
    'brutalist-skeleton-root': 'BrutalistSkeletonRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/spinner'), {
    'brutalist-spinner-root': 'BrutalistSpinnerRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/input'), {
    'brutalist-input-root': 'brutalistInputRoot',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/textarea'), {
    'brutalist-textarea-root': 'brutalistTextareaRoot',
  }),
  'brutalist-toggle': protoLoader(
    'brutalist-toggle',
    () => import('../../../../../../packages/prototypes/brutalist/src/toggle/index')
  ),
  'brutalist-switch-root': protoLoader(
    'brutalist-switch-root',
    () => import('../../../../../../packages/prototypes/brutalist/src/switch/root.proto')
  ),
  'brutalist-switch-thumb': protoLoader(
    'brutalist-switch-thumb',
    () => import('../../../../../../packages/prototypes/brutalist/src/switch/thumb.proto')
  ),
  'brutalist-tabs-root': protoLoader(
    'brutalist-tabs-root',
    () => import('../../../../../../packages/prototypes/brutalist/src/tabs/root.proto')
  ),
  'brutalist-tabs-list': protoLoader(
    'brutalist-tabs-list',
    () => import('../../../../../../packages/prototypes/brutalist/src/tabs/list.proto')
  ),
  'brutalist-tabs-trigger': protoLoader(
    'brutalist-tabs-trigger',
    () => import('../../../../../../packages/prototypes/brutalist/src/tabs/trigger.proto')
  ),
  'brutalist-tabs-content': protoLoader(
    'brutalist-tabs-content',
    () => import('../../../../../../packages/prototypes/brutalist/src/tabs/content.proto')
  ),
  'brutalist-hover-card-root': protoLoader(
    'brutalist-hover-card-root',
    () => import('../../../../../../packages/prototypes/brutalist/src/hover-card/root.proto')
  ),
  'brutalist-hover-card-trigger': protoLoader(
    'brutalist-hover-card-trigger',
    () => import('../../../../../../packages/prototypes/brutalist/src/hover-card/trigger.proto')
  ),
  'brutalist-hover-card-content': protoLoader(
    'brutalist-hover-card-content',
    () => import('../../../../../../packages/prototypes/brutalist/src/hover-card/content.proto')
  ),
  'brutalist-dropdown-root': protoLoader(
    'brutalist-dropdown-root',
    () => import('../../../../../../packages/prototypes/brutalist/src/dropdown/root.proto')
  ),
  'brutalist-dropdown-trigger': protoLoader(
    'brutalist-dropdown-trigger',
    () => import('../../../../../../packages/prototypes/brutalist/src/dropdown/trigger.proto')
  ),
  'brutalist-dropdown-content': protoLoader(
    'brutalist-dropdown-content',
    () => import('../../../../../../packages/prototypes/brutalist/src/dropdown/content.proto')
  ),
  'brutalist-dropdown-item': protoLoader(
    'brutalist-dropdown-item',
    () => import('../../../../../../packages/prototypes/brutalist/src/dropdown/item.proto')
  ),
  'brutalist-select-root': protoLoader(
    'brutalist-select-root',
    () => import('../../../../../../packages/prototypes/brutalist/src/select/root.proto')
  ),
  'brutalist-select-trigger': protoLoader(
    'brutalist-select-trigger',
    () => import('../../../../../../packages/prototypes/brutalist/src/select/trigger.proto')
  ),
  'brutalist-select-value': protoLoader(
    'brutalist-select-value',
    () => import('../../../../../../packages/prototypes/brutalist/src/select/value.proto')
  ),
  'brutalist-select-content': protoLoader(
    'brutalist-select-content',
    () => import('../../../../../../packages/prototypes/brutalist/src/select/content.proto')
  ),
  'brutalist-select-item': protoLoader(
    'brutalist-select-item',
    () => import('../../../../../../packages/prototypes/brutalist/src/select/item.proto')
  ),
  'brutalist-dialog-root': protoLoader(
    'brutalist-dialog-root',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/root.proto')
  ),
  'brutalist-dialog-trigger': protoLoader(
    'brutalist-dialog-trigger',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/trigger.proto')
  ),
  'brutalist-dialog-mask': protoLoader(
    'brutalist-dialog-mask',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/overlay.proto')
  ),
  'brutalist-dialog-content': protoLoader(
    'brutalist-dialog-content',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/content.proto')
  ),
  'brutalist-dialog-title': protoLoader(
    'brutalist-dialog-title',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/title.proto')
  ),
  'brutalist-dialog-description': protoLoader(
    'brutalist-dialog-description',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/description.proto')
  ),
  'brutalist-dialog-close': protoLoader(
    'brutalist-dialog-close',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/close.proto')
  ),
  'brutalist-dialog-close-icon': protoLoader(
    'brutalist-dialog-close-icon',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/close-icon.proto')
  ),
  'brutalist-dialog-header': protoLoader(
    'brutalist-dialog-header',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/header.proto')
  ),
  'brutalist-dialog-footer': protoLoader(
    'brutalist-dialog-footer',
    () => import('../../../../../../packages/prototypes/brutalist/src/dialog/footer.proto')
  ),
  ...modulePartLoaders(
    () => import('../../../../../../packages/prototypes/brutalist/src/scroll-area/index'),
    {
      'brutalist-scroll-area-root': 'BrutalistScrollAreaRoot',
      'brutalist-scroll-area-viewport': 'BrutalistScrollAreaViewport',
      'brutalist-scroll-area-scrollbar': 'BrutalistScrollAreaScrollbar',
      'brutalist-scroll-area-thumb': 'BrutalistScrollAreaThumb',
    }
  ),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/tooltip'), {
    'brutalist-tooltip-group': 'BrutalistTooltipGroup',
    'brutalist-tooltip-root': 'BrutalistTooltipRoot',
    'brutalist-tooltip-trigger': 'BrutalistTooltipTrigger',
    'brutalist-tooltip-content': 'BrutalistTooltipContent',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/checkbox'), {
    'brutalist-checkbox-root': 'brutalistCheckboxRoot',
    'brutalist-checkbox-indicator': 'brutalistCheckboxIndicator',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/radio-group'), {
    'brutalist-radio-group-root': 'brutalistRadioGroupRoot',
    'brutalist-radio-group-item': 'brutalistRadioGroupItem',
    'brutalist-radio-group-indicator': 'brutalistRadioGroupIndicator',
  }),
  ...modulePartLoaders(() => import('@proto.ui/prototypes-brutalist/transition'), {
    'brutalist-transition': 'transition',
  }),
  'brutalist-command-dialog-content': protoLoader(
    'brutalist-command-dialog-content',
    () => import('../../../../../../packages/prototypes/brutalist/src/command/dialog-content.proto')
  ),
};
