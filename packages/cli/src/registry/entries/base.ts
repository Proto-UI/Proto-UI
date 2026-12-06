import { base, baseCompound, workspaceSource } from '../builders.js';
import type { ComponentEntry } from '../types.js';

export const BASE_COMPONENT_ENTRIES: Record<string, ComponentEntry> = {
  'base-field': workspaceSource(
    baseCompound('base-field', 'Base Field (workspace source)', [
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
      'fieldSelectTrigger',
    ])
  ),
  'base-label': base('base-label', 'Base Label', 'labelRoot', 'BaseLabelRoot'),
  'base-surface': base('base-surface', 'Base Surface', 'surfaceRoot', 'BaseSurfaceRoot'),
  'base-text': base('base-text', 'Base Text', 'textRoot', 'BaseTextRoot'),
  'base-button': base('base-button', 'base Button', 'button', 'BaseButton'),
  'base-toggle': base('base-toggle', 'base Toggle', 'toggle', 'BaseToggle'),
  'base-transition': base('base-transition', 'base Transition', 'transition', 'BaseTransition'),
  'base-textarea': base('base-textarea', 'Base Textarea', 'textareaRoot', 'BaseTextareaRoot'),
  'base-image': base('base-image', 'Base Image', 'imageRoot', 'BaseImageRoot'),
  'base-table': baseCompound('base-table', 'Base Table', [
    'tableRoot',
    'tableCaption',
    'tableRow',
    'tableHeaderCell',
    'tableCell',
  ]),
  'base-accordion': baseCompound('base-accordion', 'Base Accordion', [
    'accordionRoot',
    'accordionItem',
    'accordionHeading',
    'accordionTrigger',
    'accordionContent',
  ]),
  'base-collapsible': baseCompound('base-collapsible', 'Base Collapsible', [
    'collapsibleRoot',
    'collapsibleTrigger',
    'collapsibleContent',
  ]),
  'base-switch': baseCompound('base-switch', 'base Switch', ['switchRoot', 'switchThumb']),
  'base-tabs': baseCompound('base-tabs', 'base Tabs', [
    'tabsRoot',
    'tabsList',
    'tabsTrigger',
    'tabsContent',
  ]),
  'base-radio-group': baseCompound('base-radio-group', 'Base Radio Group', [
    'radioGroupRoot',
    'radioGroupItem',
    'radioGroupIndicator',
  ]),
  'base-dropdown': baseCompound('base-dropdown', 'base Dropdown', [
    'dropdownRoot',
    'dropdownTrigger',
    'dropdownContent',
    'dropdownItem',
  ]),
  'base-select': baseCompound('base-select', 'base Select', [
    'selectRoot',
    'selectTrigger',
    'selectValue',
    'selectContent',
    'selectItem',
  ]),
  'base-hover-card': baseCompound('base-hover-card', 'base Hover Card', [
    'hoverCardRoot',
    'hoverCardTrigger',
    'hoverCardContent',
  ]),
  'base-separator': base('base-separator', 'Base Separator', 'separatorRoot', 'BaseSeparatorRoot'),
  'base-live-region': base(
    'base-live-region',
    'Base Live Region',
    'liveRegionRoot',
    'BaseLiveRegionRoot'
  ),
  'base-async-region': base(
    'base-async-region',
    'Base Async Region',
    'asyncRegionRoot',
    'BaseAsyncRegionRoot'
  ),
  'base-dialog': baseCompound('base-dialog', 'base Dialog', [
    'dialogRoot',
    'dialogTrigger',
    'dialogMask',
    'dialogContent',
    'dialogTitle',
    'dialogDescription',
    'dialogClose',
  ]),
};
