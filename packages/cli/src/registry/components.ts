import { BASE_COMPONENT_ENTRIES } from './entries/base.js';
import { BRUTALIST_COMPONENT_ENTRIES } from './entries/brutalist.js';
import { DRAFT_FAMILY_COMPONENT_ENTRIES } from './entries/draft-families.js';
import { SHADCN_COMPONENT_ENTRIES } from './entries/shadcn.js';
import { WORKSPACE_DELIVERY_COMPONENT_ENTRIES } from './workspace-delivery-entries.js';
import type { ComponentEntry } from './types.js';

export type { ComponentEntry, ComponentItem, ComponentPreset } from './types.js';

const CORE_COMPONENT_KEY_ORDER = [
  'liquid-glass-toggle',
  'base-field',
  'shadcn-field',
  'brutalist-field',
  'duostrap-field',
  'liquid-glass-field',
  'base-label',
  'shadcn-label',
  'brutalist-label',
  'duostrap-label',
  'liquid-glass-label',
  'base-surface',
  'shadcn-card',
  'shadcn-surface',
  'brutalist-surface',
  'duostrap-text',
  'liquid-glass-text',
  'base-text',
  'shadcn-text',
  'brutalist-text',
  'shadcn-input',
  'shadcn-button',
  'shadcn-toggle',
  'shadcn-separator',
  'shadcn-textarea',
  'shadcn-checkbox',
  'shadcn-switch',
  'shadcn-tabs',
  'shadcn-hover-card',
  'shadcn-dropdown',
  'shadcn-select',
  'shadcn-radio-group',
  'shadcn-scroll-area',
  'shadcn-tooltip',
  'shadcn-dialog',
  'brutalist-button',
  'brutalist-badge',
  'brutalist-toggle',
  'brutalist-separator',
  'brutalist-skeleton',
  'brutalist-spinner',
  'brutalist-input',
  'brutalist-textarea',
  'brutalist-async-region',
  'brutalist-image',
  'brutalist-live-region',
  'brutalist-transition',
  'brutalist-radio-group',
  'brutalist-table',
  'brutalist-card',
  'brutalist-switch',
  'brutalist-tabs',
  'brutalist-hover-card',
  'brutalist-dropdown',
  'brutalist-select',
  'brutalist-dialog',
  'brutalist-scroll-area',
  'base-button',
  'base-toggle',
  'base-transition',
  'base-textarea',
  'base-image',
  'base-table',
  'base-accordion',
  'shadcn-accordion',
  'brutalist-accordion',
  'duostrap-accordion',
  'liquid-glass-accordion',
  'shadcn-collapsible',
  'brutalist-collapsible',
  'duostrap-tabs',
  'liquid-glass-tabs',
  'duostrap-select',
  'liquid-glass-select',
  'duostrap-collapsible',
  'liquid-glass-collapsible',
  'base-collapsible',
  'base-switch',
  'base-tabs',
  'base-radio-group',
  'base-dropdown',
  'base-select',
  'base-hover-card',
  'base-separator',
  'base-live-region',
  'base-async-region',
  'base-dialog',
] as const;

function mergeOrderedEntries(
  entries: Record<string, ComponentEntry>,
  preferredOrder: readonly string[]
): Record<string, ComponentEntry> {
  const ordered: [string, ComponentEntry][] = [];
  const seen = new Set<string>();
  for (const id of preferredOrder) {
    if (id in entries) {
      ordered.push([id, entries[id]]);
      seen.add(id);
    }
  }
  for (const [id, entry] of Object.entries(entries)) {
    if (!seen.has(id)) ordered.push([id, entry]);
  }
  return Object.fromEntries(ordered);
}

const ALL_COMPONENT_ENTRIES: Record<string, ComponentEntry> = {
  ...WORKSPACE_DELIVERY_COMPONENT_ENTRIES,
  ...mergeOrderedEntries(
    {
      ...BASE_COMPONENT_ENTRIES,
      ...SHADCN_COMPONENT_ENTRIES,
      ...BRUTALIST_COMPONENT_ENTRIES,
      ...DRAFT_FAMILY_COMPONENT_ENTRIES,
    },
    CORE_COMPONENT_KEY_ORDER
  ),
};

/** Installed/public discovery must never enumerate a workspace-only package. */
export const COMPONENT_REGISTRY: Record<string, ComponentEntry> = Object.fromEntries(
  Object.entries(ALL_COMPONENT_ENTRIES).filter(([, entry]) => !entry.sourceOnly)
);
/** Explicit workspace generation retains complete draft atoms without public admission. */
export const WORKSPACE_COMPONENT_REGISTRY: Record<string, ComponentEntry> = Object.fromEntries(
  Object.entries(ALL_COMPONENT_ENTRIES).filter(([, entry]) => entry.sourceOnly)
);

export function getComponentEntry(componentId: string | undefined): ComponentEntry | null {
  if (!componentId) return null;
  if (Object.hasOwn(COMPONENT_REGISTRY, componentId)) return COMPONENT_REGISTRY[componentId];
  if (Object.hasOwn(WORKSPACE_COMPONENT_REGISTRY, componentId))
    return WORKSPACE_COMPONENT_REGISTRY[componentId];
  return null;
}

export function listComponentChoices(): { title: string; value: string }[] {
  return Object.values(COMPONENT_REGISTRY)
    .filter((entry) => !entry.sourceOnly)
    .map((entry) => ({
      title: entry.label,
      value: entry.id,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
}
