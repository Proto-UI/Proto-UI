import { shadcn, shadcnCompound, workspaceSource } from '../builders.js';
import { SHADCN_COMPONENT_PRESET_RECIPES } from '../shadcn-component-presets.generated.js';
import type { ComponentEntry } from '../types.js';

export const SHADCN_COMPONENT_ENTRIES: Record<string, ComponentEntry> = {
  'shadcn-field': workspaceSource(
    shadcnCompound('shadcn-field', 'Shadcn Field (workspace source)', [
      'fieldRoot',
      'fieldLabel',
      'fieldControl',
      'fieldDescription',
      'fieldError',
      'fieldValidity',
      'fieldTextarea',
      'fieldSelectTrigger',
      'fieldSwitch',
      'fieldCheckbox',
      'fieldRadioGroup',
    ])
  ),
  'shadcn-label': shadcn('shadcn-label', 'Shadcn Label', 'labelRoot', 'ShadcnLabelRoot'),
  'shadcn-card': shadcnCompound('shadcn-card', 'Shadcn Card', [
    'shadcnCardRoot',
    'shadcnCardHeader',
    'shadcnCardContent',
    'shadcnCardFooter',
  ]),
  'shadcn-surface': shadcn('shadcn-surface', 'Shadcn Surface', 'surfaceRoot', 'ShadcnSurfaceRoot'),
  'shadcn-text': shadcn('shadcn-text', 'shadcn Text', 'shadcnTextRoot', 'ShadcnTextRoot'),
  'shadcn-input': shadcn('shadcn-input', 'shadcn Input', 'shadcnInputRoot', 'ShadcnInputRoot'),
  'shadcn-button': shadcn('shadcn-button', 'shadcn Button', 'shadcnButton', 'ShadcnButton'),
  'shadcn-toggle': shadcn('shadcn-toggle', 'shadcn Toggle', 'shadcnToggle', 'ShadcnToggle'),
  'shadcn-separator': shadcn(
    'shadcn-separator',
    'shadcn Separator',
    'shadcnSeparatorRoot',
    'ShadcnSeparatorRoot'
  ),
  'shadcn-textarea': shadcn(
    'shadcn-textarea',
    'shadcn Textarea',
    'shadcnTextareaRoot',
    'ShadcnTextareaRoot'
  ),
  'shadcn-checkbox': shadcnCompound(
    'shadcn-checkbox',
    'shadcn Checkbox',
    ['shadcnCheckboxRoot', 'shadcnCheckboxIndicator'],
    SHADCN_COMPONENT_PRESET_RECIPES['shadcn-checkbox']
  ),
  'shadcn-switch': shadcnCompound(
    'shadcn-switch',
    'shadcn Switch',
    ['shadcnSwitchRoot', 'shadcnSwitchThumb'],
    SHADCN_COMPONENT_PRESET_RECIPES['shadcn-switch']
  ),
  'shadcn-tabs': shadcnCompound('shadcn-tabs', 'shadcn Tabs', [
    'shadcnTabsRoot',
    'shadcnTabsList',
    'shadcnTabsTrigger',
    'shadcnTabsContent',
    'shadcnTabsIndicator',
  ]),
  'shadcn-hover-card': shadcnCompound('shadcn-hover-card', 'shadcn Hover Card', [
    'shadcnHoverCardRoot',
    'shadcnHoverCardTrigger',
    'shadcnHoverCardContent',
  ]),
  'shadcn-dropdown': shadcnCompound('shadcn-dropdown', 'shadcn Dropdown', [
    'shadcnDropdownRoot',
    'shadcnDropdownTrigger',
    'shadcnDropdownContent',
    'shadcnDropdownItem',
  ]),
  'shadcn-select': shadcnCompound('shadcn-select', 'shadcn Select', [
    'shadcnSelectRoot',
    'shadcnSelectTrigger',
    'shadcnSelectValue',
    'shadcnSelectContent',
    'shadcnSelectItem',
    'shadcnSelectSurface',
    'shadcnSelectViewport',
    'shadcnSelectItemText',
    'shadcnSelectGroup',
    'shadcnSelectLabel',
    'shadcnSelectSeparator',
  ]),
  'shadcn-radio-group': shadcnCompound('shadcn-radio-group', 'shadcn Radio Group', [
    'shadcnRadioGroupRoot',
    'shadcnRadioGroupItem',
    'shadcnRadioGroupIndicator',
  ]),
  'shadcn-scroll-area': shadcnCompound('shadcn-scroll-area', 'shadcn Scroll Area', [
    'shadcnScrollAreaRoot',
    'shadcnScrollAreaViewport',
    'shadcnScrollAreaScrollbar',
    'shadcnScrollAreaThumb',
  ]),
  'shadcn-tooltip': shadcnCompound('shadcn-tooltip', 'shadcn Tooltip', [
    'shadcnTooltipGroup',
    'shadcnTooltipRoot',
    'shadcnTooltipTrigger',
    'shadcnTooltipContent',
  ]),
  'shadcn-dialog': shadcnCompound(
    'shadcn-dialog',
    'shadcn Dialog',
    [
      'shadcnDialogRoot',
      'shadcnDialogTrigger',
      'shadcnDialogMask',
      {
        prototypeImport: 'shadcnDialogContent',
        exportBaseName: 'ShadcnDialogContentRaw',
        elementName: 'proto-ui-shadcn-dialog-content-raw',
      },
      'shadcnDialogTitle',
      'shadcnDialogDescription',
      'shadcnDialogClose',
      'shadcnDialogCloseIcon',
      'shadcnDialogHeader',
      'shadcnDialogFooter',
    ],
    SHADCN_COMPONENT_PRESET_RECIPES['shadcn-dialog']
  ),
  'shadcn-accordion': shadcnCompound('shadcn-accordion', 'Shadcn Accordion', [
    'accordionRoot',
    'accordionItem',
    'accordionHeading',
    'accordionTrigger',
    'accordionContent',
  ]),
  'shadcn-collapsible': shadcnCompound('shadcn-collapsible', 'Shadcn Collapsible', [
    'collapsibleRoot',
    'collapsibleTrigger',
    'collapsibleContent',
  ]),
};
