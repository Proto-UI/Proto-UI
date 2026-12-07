import {
  duostrap,
  duostrapCompound,
  liquidGlass,
  liquidGlassCompound,
  workspaceSource,
} from '../builders.js';
import type { ComponentEntry } from '../types.js';

const DRAFT_FIELD_PARTS = [
  'fieldRoot',
  'fieldLabel',
  'fieldControl',
  'fieldDescription',
  'fieldError',
  'fieldValidity',
  'fieldTextarea',
  'fieldSelectTrigger',
  'fieldSwitch',
] as const;

const ACCORDION_PARTS = [
  'accordionRoot',
  'accordionItem',
  'accordionHeading',
  'accordionTrigger',
  'accordionContent',
] as const;

const TABS_PARTS = ['tabsRoot', 'tabsList', 'tabsTrigger', 'tabsContent', 'tabsIndicator'] as const;

const SELECT_PARTS = [
  'selectRoot',
  'selectTrigger',
  'selectValue',
  'selectContent',
  'selectItem',
  'selectSurface',
  'selectViewport',
  'selectItemText',
  'selectGroup',
  'selectLabel',
  'selectSeparator',
] as const;

const COLLAPSIBLE_PARTS = ['collapsibleRoot', 'collapsibleTrigger', 'collapsibleContent'] as const;

export const DRAFT_FAMILY_COMPONENT_ENTRIES: Record<string, ComponentEntry> = {
  'liquid-glass-toggle': workspaceSource(
    liquidGlass(
      'liquid-glass-toggle',
      'Liquid Glass Toggle (workspace source)',
      'liquidGlassToggle',
      'LiquidGlassToggle'
    )
  ),
  'duostrap-field': workspaceSource(
    duostrapCompound('duostrap-field', 'Duostrap Field (workspace source)', DRAFT_FIELD_PARTS)
  ),
  'liquid-glass-field': workspaceSource(
    liquidGlassCompound(
      'liquid-glass-field',
      'LiquidGlass Field (workspace source)',
      DRAFT_FIELD_PARTS
    )
  ),
  'duostrap-label': workspaceSource(
    duostrap(
      'duostrap-label',
      'duostrap Label (workspace source)',
      'labelRoot',
      'DuostrapLabelRoot',
      {
        stylePreset: null,
      }
    )
  ),
  'liquid-glass-label': workspaceSource(
    liquidGlass(
      'liquid-glass-label',
      'liquid-glass Label (workspace source)',
      'labelRoot',
      'LiquidGlassLabelRoot',
      { stylePreset: null }
    )
  ),
  'duostrap-text': workspaceSource(
    duostrap('duostrap-text', 'Duostrap Text (workspace source)', 'textRoot', 'DuostrapTextRoot')
  ),
  'liquid-glass-text': workspaceSource(
    liquidGlass(
      'liquid-glass-text',
      'LiquidGlass Text (workspace source)',
      'textRoot',
      'LiquidGlassTextRoot'
    )
  ),
  'duostrap-accordion': workspaceSource(
    duostrapCompound('duostrap-accordion', 'duostrap Accordion (workspace source)', ACCORDION_PARTS)
  ),
  'liquid-glass-accordion': workspaceSource(
    liquidGlassCompound(
      'liquid-glass-accordion',
      'liquid-glass Accordion (workspace source)',
      ACCORDION_PARTS
    )
  ),
  'duostrap-tabs': workspaceSource(duostrapCompound('duostrap-tabs', 'Duostrap Tabs', TABS_PARTS)),
  'liquid-glass-tabs': workspaceSource(
    liquidGlassCompound('liquid-glass-tabs', 'LiquidGlass Tabs', TABS_PARTS)
  ),
  'duostrap-select': workspaceSource(
    duostrapCompound('duostrap-select', 'Duostrap Select', SELECT_PARTS)
  ),
  'liquid-glass-select': workspaceSource(
    liquidGlassCompound('liquid-glass-select', 'LiquidGlass Select', SELECT_PARTS)
  ),
  'duostrap-collapsible': workspaceSource(
    duostrapCompound('duostrap-collapsible', 'Duostrap Collapsible', COLLAPSIBLE_PARTS)
  ),
  'liquid-glass-collapsible': workspaceSource(
    liquidGlassCompound('liquid-glass-collapsible', 'LiquidGlass Collapsible', COLLAPSIBLE_PARTS)
  ),
};
