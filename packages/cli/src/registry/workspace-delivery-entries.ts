import {
  ALL_FAMILIES,
  expandMultiFamilySpecs,
  expandPerFamilyBatch,
  expandWorkspaceSpecs,
  prefixedParts,
  type MultiFamilyWorkspaceSpec,
  type WorkspaceComponentSpec,
} from './builders.js';
import type { ComponentEntry, ComponentFamily } from './types.js';

const SLIDER_VALUES_SPEC: WorkspaceComponentSpec = {
  slug: 'slider-values',
  importSubpath: 'slider',
  items: prefixedParts('sliderValues', 'Root', 'Track', 'Thumb', 'Indicator', 'Label', 'Value'),
};

const INITIAL_SHARED_SPECS: readonly WorkspaceComponentSpec[] = [
  { slug: 'async-region', items: ['asyncRegionRoot'] },
  { slug: 'live-region', items: ['liveRegionRoot'] },
  { slug: 'image', items: ['imageRoot'] },
  { slug: 'table', items: prefixedParts('table', 'Root', 'Caption', 'Row', 'HeaderCell', 'Cell') },
  { slug: 'transition', items: ['transition'] },
  SLIDER_VALUES_SPEC,
];

const SHADCN_INITIAL_SPECS: readonly WorkspaceComponentSpec[] = [
  ...INITIAL_SHARED_SPECS,
  { slug: 'input-shell', items: ['inputShell', 'inputShellControl'] },
];

const DRAFT_CORE_BEFORE_BUTTON: readonly WorkspaceComponentSpec[] = [
  {
    slug: 'dialog',
    items: prefixedParts(
      'dialog',
      'Root',
      'Trigger',
      'Mask',
      'Content',
      'Title',
      'Description',
      'Close'
    ),
  },
  { slug: 'hover-card', items: prefixedParts('hoverCard', 'Root', 'Trigger', 'Content') },
  { slug: 'tooltip', items: prefixedParts('tooltip', 'Group', 'Root', 'Trigger', 'Content') },
  { slug: 'radio-group', items: prefixedParts('radioGroup', 'Root', 'Item', 'Indicator') },
  {
    slug: 'scroll-area',
    items: prefixedParts('scrollArea', 'Root', 'Viewport', 'Scrollbar', 'Thumb'),
  },
];

const DRAFT_CORE_AFTER_BUTTON: readonly WorkspaceComponentSpec[] = [
  { slug: 'checkbox', items: ['checkboxRoot', 'checkboxIndicator'] },
  { slug: 'switch', items: ['switchRoot', 'switchThumb'] },
  { slug: 'input', items: ['inputRoot'] },
  { slug: 'textarea', items: ['textareaRoot'] },
  { slug: 'separator', items: ['separatorRoot'] },
  { slug: 'surface', items: ['surfaceRoot'] },
];

const DUOSTRAP_INITIAL_SPECS: readonly WorkspaceComponentSpec[] = [
  ...INITIAL_SHARED_SPECS,
  ...DRAFT_CORE_BEFORE_BUTTON,
  {
    slug: 'button',
    items: [
      {
        prototypeImport: 'duostrapButton',
        exportBaseName: 'DuostrapButton',
        elementName: 'proto-ui-duostrap-button',
      },
    ],
  },
  ...DRAFT_CORE_AFTER_BUTTON,
  { slug: 'toggle', items: ['toggle'] },
];

const LIQUID_GLASS_INITIAL_SPECS: readonly WorkspaceComponentSpec[] = [
  ...INITIAL_SHARED_SPECS,
  ...DRAFT_CORE_BEFORE_BUTTON,
  {
    slug: 'button',
    items: [
      {
        prototypeImport: 'liquidGlassButton',
        exportBaseName: 'LiquidGlassButton',
        elementName: 'proto-ui-liquid-glass-button',
      },
    ],
  },
  ...DRAFT_CORE_AFTER_BUTTON,
];

const DRAWER_BASE_ITEMS = prefixedParts(
  'drawer',
  'Root',
  'Trigger',
  'Content',
  'Title',
  'Description',
  'Close',
  'Mask',
  'Handle'
);

const DRAWER_DRAFT_ITEMS = [...DRAWER_BASE_ITEMS, 'drawerHeader', 'drawerFooter'];

const MENU_SUFFIXES = [
  'Root',
  'Trigger',
  'Content',
  'Item',
  'Group',
  'Label',
  'Separator',
  'CheckboxItem',
  'RadioGroup',
  'RadioItem',
  'Sub',
  'SubTrigger',
  'SubContent',
] as const;

const MULTI_FAMILY_OVERLAY_AND_COMMAND_SPECS: readonly MultiFamilyWorkspaceSpec[] = [
  {
    slug: 'alert-dialog',
    title: 'AlertDialog',
    items: prefixedParts(
      'alertDialog',
      'Root',
      'Trigger',
      'Content',
      'Title',
      'Description',
      'Cancel',
      'Action',
      'Mask'
    ),
    overrides: {
      shadcn: {
        items: prefixedParts(
          'alertDialog',
          'Root',
          'Trigger',
          'Content',
          'Header',
          'Footer',
          'Title',
          'Description',
          'Cancel',
          'Action',
          'Mask'
        ),
      },
    },
  },
  {
    slug: 'drawer',
    items: DRAWER_BASE_ITEMS,
    overrides: {
      duostrap: { items: DRAWER_DRAFT_ITEMS },
      'liquid-glass': { items: DRAWER_DRAFT_ITEMS },
    },
  },
  {
    slug: 'popover',
    items: prefixedParts('popover', 'Root', 'Trigger', 'Content', 'Title', 'Description', 'Close'),
  },
  {
    slug: 'toggle-group',
    title: 'ToggleGroup',
    items: ['toggleGroupRoot', 'toggleGroupItem'],
    overrides: {
      'liquid-glass': { items: ['toggleGroupRoot', 'toggleGroupItem', 'toggleGroupIndicator'] },
    },
  },
  { slug: 'toolbar', items: prefixedParts('toolbar', 'Root', 'Button', 'Separator') },
  {
    slug: 'toast',
    items: prefixedParts('toast', 'Root', 'Viewport', 'Title', 'Description', 'Action', 'Close'),
  },
  {
    slug: 'autocomplete',
    items: prefixedParts(
      'autocomplete',
      'Root',
      'Input',
      'Content',
      'Item',
      'Empty',
      'Trigger',
      'Group',
      'Label',
      'Separator',
      'Textarea'
    ),
    overrides: {
      base: {
        items: prefixedParts(
          'autocomplete',
          'Root',
          'Input',
          'Content',
          'Item',
          'Empty',
          'Trigger',
          'Textarea',
          'Group',
          'Label',
          'Separator'
        ),
      },
    },
  },
  {
    slug: 'combobox',
    items: prefixedParts(
      'combobox',
      'Root',
      'Input',
      'Content',
      'Item',
      'Empty',
      'Trigger',
      'Group',
      'Label',
      'Separator',
      'Chips',
      'Chip',
      'ChipRemove'
    ),
  },
  {
    slug: 'command',
    items: prefixedParts(
      'command',
      'Root',
      'Input',
      'Content',
      'Item',
      'Empty',
      'Group',
      'Label',
      'Separator'
    ),
    overrides: {
      shadcn: {
        items: prefixedParts(
          'command',
          'Root',
          'Input',
          'InputWrapper',
          'Content',
          'Item',
          'Empty',
          'Group',
          'Label',
          'Separator'
        ),
      },
    },
  },
  { slug: 'menubar', items: prefixedParts('menubar', ...MENU_SUFFIXES) },
  {
    slug: 'navigation-menu',
    title: 'NavigationMenu',
    items: prefixedParts('navigationMenu', 'Root', 'Trigger', 'Content', 'Item', 'Link'),
  },
  {
    slug: 'context-menu',
    title: 'ContextMenu',
    items: prefixedParts('contextMenu', ...MENU_SUFFIXES),
  },
];

const FORM_AND_RANGE_PREFIX_SPECS: readonly WorkspaceComponentSpec[] = [
  {
    slug: 'progress',
    items: prefixedParts('progress', 'Root', 'Label', 'Track', 'Indicator', 'Value'),
  },
  { slug: 'meter', items: prefixedParts('meter', 'Root', 'Label', 'Track', 'Indicator', 'Value') },
  { slug: 'fieldset', items: prefixedParts('fieldset', 'Root', 'Legend', 'Description') },
  { slug: 'form', items: prefixedParts('form', 'Root', 'Field', 'Submit', 'Reset') },
  {
    slug: 'checkbox-group',
    title: 'CheckboxGroup',
    items: prefixedParts('checkboxGroup', 'Root', 'Item', 'All'),
  },
];

const SLIDER_SPEC: WorkspaceComponentSpec = {
  slug: 'slider',
  items: prefixedParts(
    'slider',
    'Root',
    'Label',
    'Track',
    'Indicator',
    'Thumb',
    'Value',
    'FieldThumb'
  ),
};

const FORM_AND_RANGE_SUFFIX_SPECS: readonly WorkspaceComponentSpec[] = [
  {
    slug: 'number-field',
    title: 'NumberField',
    items: prefixedParts(
      'numberField',
      'Root',
      'Label',
      'Input',
      'Increment',
      'Decrement',
      'Control'
    ),
  },
  {
    slug: 'input-otp',
    title: 'InputOtp',
    items: prefixedParts('inputOtp', 'Root', 'Input', 'Slot', 'Separator', 'Control'),
  },
];

function formAndRangeSpecsFor(family: ComponentFamily): readonly WorkspaceComponentSpec[] {
  return [
    ...FORM_AND_RANGE_PREFIX_SPECS,
    ...(family === 'base' ? [SLIDER_VALUES_SPEC] : []),
    SLIDER_SPEC,
    ...(family === 'brutalist' ? [SLIDER_VALUES_SPEC] : []),
    ...FORM_AND_RANGE_SUFFIX_SPECS,
  ];
}

const CALENDAR_SPEC: MultiFamilyWorkspaceSpec = {
  slug: 'calendar',
  items: prefixedParts(
    'calendar',
    'Root',
    'Grid',
    'Row',
    'Day',
    'Heading',
    'Previous',
    'Next',
    'Caption',
    'Weekdays',
    'Weekday'
  ),
};

const TREE_AND_SCROLLER_SPECS: readonly WorkspaceComponentSpec[] = [
  { slug: 'tree', items: prefixedParts('tree', 'Root', 'Item', 'Group', 'Toggle') },
  {
    slug: 'message-scroller',
    title: 'MessageScroller',
    items: prefixedParts('messageScroller', 'Root', 'Viewport', 'Jump'),
  },
];

const DATA_AND_LAYOUT_SPECS: readonly WorkspaceComponentSpec[] = [
  { slug: 'resizable', items: prefixedParts('resizable', 'Root', 'Panel', 'Handle') },
  {
    slug: 'carousel',
    items: prefixedParts('carousel', 'Root', 'Viewport', 'Slide', 'Previous', 'Next'),
  },
  {
    slug: 'virtual-list',
    title: 'VirtualList',
    items: prefixedParts('virtualList', 'Root', 'Viewport', 'Content'),
  },
  {
    slug: 'date-picker',
    title: 'DatePicker',
    items: prefixedParts('datePicker', 'Root', 'Trigger', 'Content', 'Day', 'Value'),
  },
  {
    slug: 'data-table',
    title: 'DataTable',
    items: prefixedParts(
      'dataTable',
      'Root',
      'Row',
      'HeaderRow',
      'Cell',
      'Header',
      'Caption',
      'Previous',
      'Next'
    ),
  },
];

const DROPDOWN_DRAFT_ITEMS = prefixedParts(
  'dropdown',
  'Group',
  'Label',
  'Separator',
  'Shortcut',
  'Root',
  'Trigger',
  'Content',
  'Item',
  'CheckboxItem',
  'RadioGroup',
  'RadioItem',
  'Sub',
  'SubTrigger',
  'SubContent'
);

const DROPDOWN_COMPOSITION_SPEC: MultiFamilyWorkspaceSpec = {
  slug: 'dropdown-composition',
  importSubpath: 'dropdown',
  title: 'Dropdown draft parts',
  items: prefixedParts(
    'dropdown',
    'Group',
    'Label',
    'Separator',
    'Shortcut',
    'CheckboxItem',
    'RadioGroup',
    'RadioItem',
    'Sub',
    'SubTrigger',
    'SubContent'
  ),
  overrides: {
    duostrap: { slug: 'dropdown', items: DROPDOWN_DRAFT_ITEMS },
    'liquid-glass': { slug: 'dropdown', items: DROPDOWN_DRAFT_ITEMS },
  },
};

// Workspace-only source families retain all authored atoms without a release claim.
export const WORKSPACE_DELIVERY_COMPONENT_ENTRIES: Record<string, ComponentEntry> = {
  ...expandWorkspaceSpecs('shadcn', SHADCN_INITIAL_SPECS),
  ...expandWorkspaceSpecs('duostrap', DUOSTRAP_INITIAL_SPECS),
  ...expandWorkspaceSpecs('liquid-glass', LIQUID_GLASS_INITIAL_SPECS),
  ...expandMultiFamilySpecs(MULTI_FAMILY_OVERLAY_AND_COMMAND_SPECS),
  ...expandPerFamilyBatch(ALL_FAMILIES, formAndRangeSpecsFor),
  ...expandMultiFamilySpecs([CALENDAR_SPEC]),
  ...expandPerFamilyBatch(ALL_FAMILIES, () => TREE_AND_SCROLLER_SPECS),
  ...expandPerFamilyBatch(ALL_FAMILIES, () => DATA_AND_LAYOUT_SPECS),
  ...expandMultiFamilySpecs([DROPDOWN_COMPOSITION_SPEC]),
};
