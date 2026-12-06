import { brutalist, brutalistCompound, workspaceSource } from '../builders.js';
import type { ComponentEntry } from '../types.js';

export const BRUTALIST_COMPONENT_ENTRIES: Record<string, ComponentEntry> = {
  'brutalist-field': workspaceSource(
    brutalistCompound('brutalist-field', 'Brutalist Field (workspace source)', [
      'fieldRoot',
      'fieldLabel',
      'fieldControl',
      'fieldDescription',
      'fieldError',
      'fieldValidity',
      'fieldTextarea',
      'fieldCheckbox',
      'fieldRadioGroup',
      'fieldSwitch',
    ])
  ),
  'brutalist-label': brutalist(
    'brutalist-label',
    'Brutalist Label',
    'labelRoot',
    'BrutalistLabelRoot'
  ),
  'brutalist-surface': brutalist(
    'brutalist-surface',
    'Brutalist Surface',
    'surfaceRoot',
    'BrutalistSurfaceRoot'
  ),
  'brutalist-text': brutalist(
    'brutalist-text',
    'Brutalist Text',
    'brutalistTextRoot',
    'BrutalistTextRoot'
  ),
  'brutalist-button': brutalist(
    'brutalist-button',
    'Brutalist Button',
    'brutalistButton',
    'BrutalistButton'
  ),
  'brutalist-badge': brutalist(
    'brutalist-badge',
    'Brutalist Badge',
    'brutalistBadgeRoot',
    'BrutalistBadgeRoot'
  ),
  'brutalist-toggle': brutalist(
    'brutalist-toggle',
    'Brutalist Toggle',
    'brutalistToggle',
    'BrutalistToggle'
  ),
  'brutalist-separator': brutalist(
    'brutalist-separator',
    'Brutalist Separator',
    'brutalistSeparatorRoot',
    'BrutalistSeparatorRoot'
  ),
  'brutalist-skeleton': brutalist(
    'brutalist-skeleton',
    'Brutalist Skeleton',
    'brutalistSkeletonRoot',
    'BrutalistSkeletonRoot'
  ),
  'brutalist-spinner': brutalist(
    'brutalist-spinner',
    'Brutalist Spinner',
    'brutalistSpinnerRoot',
    'BrutalistSpinnerRoot'
  ),
  'brutalist-input': brutalist(
    'brutalist-input',
    'Brutalist Input',
    'brutalistInputRoot',
    'BrutalistInputRoot'
  ),
  'brutalist-textarea': brutalist(
    'brutalist-textarea',
    'Brutalist Textarea',
    'brutalistTextareaRoot',
    'BrutalistTextareaRoot'
  ),
  'brutalist-async-region': brutalist(
    'brutalist-async-region',
    'Brutalist Async Region',
    'brutalistAsyncRegionRoot',
    'BrutalistAsyncRegionRoot'
  ),
  'brutalist-image': brutalist(
    'brutalist-image',
    'Brutalist Image',
    'brutalistImageRoot',
    'BrutalistImageRoot'
  ),
  'brutalist-live-region': brutalist(
    'brutalist-live-region',
    'Brutalist Live Region',
    'brutalistLiveRegionRoot',
    'BrutalistLiveRegionRoot'
  ),
  'brutalist-transition': brutalist(
    'brutalist-transition',
    'Brutalist Transition',
    'brutalistTransition',
    'BrutalistTransition'
  ),
  'brutalist-radio-group': brutalistCompound('brutalist-radio-group', 'Brutalist Radio Group', [
    'brutalistRadioGroupRoot',
    'brutalistRadioGroupItem',
    'brutalistRadioGroupIndicator',
  ]),
  'brutalist-table': brutalistCompound('brutalist-table', 'Brutalist Table', [
    'brutalistTableRoot',
    'brutalistTableCaption',
    'brutalistTableRow',
    'brutalistTableHeaderCell',
    'brutalistTableCell',
  ]),
  'brutalist-card': brutalistCompound('brutalist-card', 'Brutalist Card', [
    'brutalistCardRoot',
    'brutalistCardHeader',
    'brutalistCardContent',
    'brutalistCardFooter',
  ]),
  'brutalist-switch': brutalistCompound('brutalist-switch', 'Brutalist Switch', [
    'brutalistSwitchRoot',
    'brutalistSwitchThumb',
  ]),
  'brutalist-tabs': brutalistCompound('brutalist-tabs', 'Brutalist Tabs', [
    'brutalistTabsRoot',
    'brutalistTabsList',
    'brutalistTabsTrigger',
    'brutalistTabsContent',
  ]),
  'brutalist-hover-card': brutalistCompound('brutalist-hover-card', 'Brutalist Hover Card', [
    'brutalistHoverCardRoot',
    'brutalistHoverCardTrigger',
    'brutalistHoverCardContent',
  ]),
  'brutalist-dropdown': brutalistCompound('brutalist-dropdown', 'Brutalist Dropdown', [
    'brutalistDropdownRoot',
    'brutalistDropdownTrigger',
    'brutalistDropdownContent',
    'brutalistDropdownItem',
  ]),
  'brutalist-select': brutalistCompound('brutalist-select', 'Brutalist Select', [
    'brutalistSelectRoot',
    'brutalistSelectTrigger',
    'brutalistSelectValue',
    'brutalistSelectContent',
    'brutalistSelectItem',
  ]),
  'brutalist-dialog': brutalistCompound('brutalist-dialog', 'Brutalist Dialog', [
    'brutalistDialogRoot',
    'brutalistDialogTrigger',
    'brutalistDialogMask',
    'brutalistDialogContent',
    'brutalistDialogTitle',
    'brutalistDialogDescription',
    'brutalistDialogClose',
    'brutalistDialogCloseIcon',
    'brutalistDialogHeader',
    'brutalistDialogFooter',
  ]),
  'brutalist-scroll-area': brutalistCompound('brutalist-scroll-area', 'Brutalist Scroll Area', [
    'brutalistScrollAreaRoot',
    'brutalistScrollAreaViewport',
    'brutalistScrollAreaScrollbar',
    'brutalistScrollAreaThumb',
  ]),
  'brutalist-accordion': brutalistCompound('brutalist-accordion', 'Brutalist Accordion', [
    'accordionRoot',
    'accordionItem',
    'accordionHeading',
    'accordionTrigger',
    'accordionContent',
  ]),
  'brutalist-collapsible': brutalistCompound('brutalist-collapsible', 'Brutalist Collapsible', [
    'collapsibleRoot',
    'collapsibleTrigger',
    'collapsibleContent',
  ]),
};
