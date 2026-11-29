export const SHARED_BASE_FAMILY_IDS = [
  'button',
  'toggle',
  'switch',
  'tabs',
  'hover-card',
  'dropdown-menu',
  'select',
  'dialog',
  'separator',
  'textarea',
] as const;

export type SharedBaseFamilyId = (typeof SHARED_BASE_FAMILY_IDS)[number];
export type ProjectionComponentId =
  | SharedBaseFamilyId
  | 'collapsible'
  | 'accordion'
  | 'field'
  | 'label'
  | 'text'
  | 'surface'
  | 'checkbox'
  | 'input'
  | 'radio-group'
  | 'live-region'
  | 'async-region'
  | 'badge'
  | 'image'
  | 'card'
  | 'skeleton'
  | 'spinner'
  | 'scroll-area'
  | 'tooltip'
  | 'transition'
  | 'popover';
export type ProjectionFamilyId = 'shadcn' | 'brutalist' | 'duostrap' | 'liquid-glass';

export type ProjectionPartManifest = Readonly<{
  /**
   * The cataloged Base identity represented by this part. Layout-only
   * anatomy helpers that have no Base Prototype declare `null` explicitly.
   */
  basePrototypeId: string | null;
  prototypeId: string;
}>;

export type ProjectionComponentFamilyManifest = Readonly<{
  baseFamilyId: string | null;
  recipeId: string;
  recipePrototypeIds: readonly string[];
  auxiliaryPrototypes?: readonly ProjectionPartManifest[];
  parts: Readonly<Record<string, ProjectionPartManifest>>;
}>;

export type ProjectionFamilyManifest = Readonly<{
  projectionFamilyId: string;
  themeArtifactId: string;
  themeInputId: string;
  families: Readonly<Record<string, ProjectionComponentFamilyManifest>>;
}>;

export type ProjectionFamilyManifestRegistry = Readonly<Record<string, ProjectionFamilyManifest>>;

const REQUIRED_PART_IDS: Readonly<Record<ProjectionComponentId, readonly string[]>> = {
  collapsible: ['root', 'trigger', 'content'],
  accordion: ['root', 'item', 'heading', 'trigger', 'content'],
  field: ['root', 'label', 'control', 'description', 'error', 'validity'],
  label: ['root'],
  text: ['root'],
  surface: ['root'],
  button: ['root'],
  toggle: ['root'],
  switch: ['root', 'thumb'],
  tabs: ['root', 'list', 'trigger', 'content'],
  'hover-card': ['root', 'trigger', 'content'],
  'dropdown-menu': [
    'root',
    'trigger',
    'content',
    'item',
    'group',
    'label',
    'separator',
    'shortcut',
  ],
  select: ['root', 'trigger', 'value', 'content', 'item'],
  dialog: [
    'root',
    'trigger',
    'mask',
    'content',
    'title',
    'description',
    'close',
    'closeIcon',
    'header',
    'footer',
  ],
  popover: ['root', 'trigger', 'content', 'title', 'description', 'close'],
  separator: ['root'],
  textarea: ['root'],
  input: ['root'],
  checkbox: ['root', 'indicator'],
  'radio-group': ['root', 'item', 'indicator'],
  'live-region': ['root'],
  'async-region': ['root'],
  badge: ['root'],
  image: ['root'],
  card: ['root', 'header', 'content', 'footer'],
  skeleton: ['root'],
  spinner: ['root'],
  'scroll-area': ['root', 'viewport', 'scrollbar', 'thumb'],
  tooltip: ['group', 'root', 'trigger', 'content'],
  transition: ['root'],
};

const SHADCN_MANIFEST = {
  projectionFamilyId: 'shadcn',
  themeArtifactId: 'website-shadcn-theme',
  themeInputId: 'website-root-computed-pui-theme',
  families: {
    surface: {
      baseFamilyId: 'P-BASE-SURFACE',
      recipeId: 'demo-shadcn-surface',
      recipePrototypeIds: ['shadcn-style-scope', 'shadcn-surface-root'],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'shadcn-style-scope' }],
      parts: { root: { basePrototypeId: 'P-BASE-SURFACE', prototypeId: 'shadcn-surface-root' } },
    },
    card: {
      baseFamilyId: null,
      recipeId: 'demo-shadcn-card',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-card-root',
        'shadcn-card-header',
        'shadcn-card-content',
        'shadcn-card-footer',
        'shadcn-text-root',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: 'P-BASE-TEXT', prototypeId: 'shadcn-text-root' },
      ],
      parts: {
        root: { basePrototypeId: null, prototypeId: 'shadcn-card-root' },
        header: { basePrototypeId: null, prototypeId: 'shadcn-card-header' },
        content: { basePrototypeId: null, prototypeId: 'shadcn-card-content' },
        footer: { basePrototypeId: null, prototypeId: 'shadcn-card-footer' },
      },
    },
    field: {
      baseFamilyId: 'P-BASE-FIELD',
      recipeId: 'demo-shadcn-field',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-field-root',
        'shadcn-field-label',
        'shadcn-field-control',
        'shadcn-field-description',
        'shadcn-field-error',
        'shadcn-field-validity',
        'shadcn-button',
        'shadcn-field-textarea',
        'shadcn-field-select-trigger',
        'shadcn-field-switch',
        'shadcn-select-root',
        'shadcn-select-value',
        'shadcn-select-content',
        'shadcn-select-surface',
        'shadcn-select-viewport',
        'shadcn-select-group',
        'shadcn-select-label',
        'shadcn-select-item',
        'shadcn-select-item-text',
        'shadcn-switch-thumb',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'shadcn-button' },
        { basePrototypeId: 'P-BASE-SELECT', prototypeId: 'shadcn-select-root' },
        { basePrototypeId: 'P-BASE-SELECT-VALUE', prototypeId: 'shadcn-select-value' },
        { basePrototypeId: 'P-BASE-SELECT-CONTENT', prototypeId: 'shadcn-select-content' },
        { basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS', prototypeId: 'shadcn-select-surface' },
        { basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS', prototypeId: 'shadcn-select-viewport' },
        { basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS', prototypeId: 'shadcn-select-group' },
        { basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS', prototypeId: 'shadcn-select-label' },
        { basePrototypeId: 'P-BASE-SELECT-ITEM', prototypeId: 'shadcn-select-item' },
        {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'shadcn-select-item-text',
        },
        { basePrototypeId: 'P-BASE-SWITCH-THUMB', prototypeId: 'shadcn-switch-thumb' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-FIELD', prototypeId: 'shadcn-field-root' },
        textarea: { basePrototypeId: 'P-BASE-FIELD', prototypeId: 'shadcn-field-textarea' },
        selectTrigger: {
          basePrototypeId: 'P-BASE-FIELD',
          prototypeId: 'shadcn-field-select-trigger',
        },
        switch: { basePrototypeId: 'P-BASE-FIELD', prototypeId: 'shadcn-field-switch' },
        label: { basePrototypeId: 'P-BASE-FIELD-LABEL', prototypeId: 'shadcn-field-label' },
        control: { basePrototypeId: 'P-BASE-FIELD-CONTROL', prototypeId: 'shadcn-field-control' },
        description: {
          basePrototypeId: 'P-BASE-FIELD-DESCRIPTION',
          prototypeId: 'shadcn-field-description',
        },
        error: { basePrototypeId: 'P-BASE-FIELD-ERROR', prototypeId: 'shadcn-field-error' },
        validity: {
          basePrototypeId: 'P-BASE-FIELD-VALIDITY',
          prototypeId: 'shadcn-field-validity',
        },
      },
    },
    accordion: {
      baseFamilyId: 'P-BASE-ACCORDION',
      recipeId: 'demo-shadcn-accordion',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-accordion-root',
        'shadcn-accordion-item',
        'shadcn-accordion-heading',
        'shadcn-accordion-trigger',
        'shadcn-accordion-content',
        'shadcn-button',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'shadcn-button' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-ACCORDION', prototypeId: 'shadcn-accordion-root' },
        item: { basePrototypeId: 'P-BASE-ACCORDION-ITEM', prototypeId: 'shadcn-accordion-item' },
        heading: {
          basePrototypeId: 'P-BASE-ACCORDION-HEADING',
          prototypeId: 'shadcn-accordion-heading',
        },
        trigger: {
          basePrototypeId: 'P-BASE-ACCORDION-TRIGGER',
          prototypeId: 'shadcn-accordion-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-ACCORDION-CONTENT',
          prototypeId: 'shadcn-accordion-content',
        },
      },
    },
    collapsible: {
      baseFamilyId: 'P-BASE-COLLAPSIBLE',
      recipeId: 'demo-shadcn-collapsible',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-collapsible-root',
        'shadcn-collapsible-trigger',
        'shadcn-collapsible-content',
        'shadcn-button',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'shadcn-button' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-COLLAPSIBLE', prototypeId: 'shadcn-collapsible-root' },
        trigger: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE-TRIGGER',
          prototypeId: 'shadcn-collapsible-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE-CONTENT',
          prototypeId: 'shadcn-collapsible-content',
        },
      },
    },
    label: {
      baseFamilyId: 'P-BASE-LABEL',
      recipeId: 'demo-shadcn-label',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-label-root',
        'shadcn-checkbox-root',
        'shadcn-switch-root',
        'shadcn-radio-group-root',
        'shadcn-radio-group-item',
        'shadcn-input-root',
        'shadcn-textarea-root',
        'shadcn-checkbox-indicator',
        'shadcn-switch-thumb',
        'shadcn-radio-group-indicator',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: 'P-BASE-CHECKBOX', prototypeId: 'shadcn-checkbox-root' },
        { basePrototypeId: 'P-BASE-SWITCH', prototypeId: 'shadcn-switch-root' },
        { basePrototypeId: 'P-BASE-RADIO-GROUP', prototypeId: 'shadcn-radio-group-root' },
        { basePrototypeId: 'P-BASE-RADIO-GROUP-ITEM', prototypeId: 'shadcn-radio-group-item' },
        { basePrototypeId: 'P-BASE-INPUT', prototypeId: 'shadcn-input-root' },
        { basePrototypeId: 'P-BASE-TEXTAREA', prototypeId: 'shadcn-textarea-root' },

        { basePrototypeId: 'P-BASE-CHECKBOX-INDICATOR', prototypeId: 'shadcn-checkbox-indicator' },
        { basePrototypeId: 'P-BASE-SWITCH-THUMB', prototypeId: 'shadcn-switch-thumb' },
        {
          basePrototypeId: 'P-BASE-RADIO-GROUP-INDICATOR',
          prototypeId: 'shadcn-radio-group-indicator',
        },
      ],
      parts: { root: { basePrototypeId: 'P-BASE-LABEL', prototypeId: 'shadcn-label-root' } },
    },
    button: {
      baseFamilyId: 'P-BASE-BUTTON',
      recipeId: 'demo-shadcn-button',
      recipePrototypeIds: ['shadcn-button', 'lucide-plus-icon'],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'lucide-plus-icon' }],
      parts: {
        root: { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'shadcn-button' },
      },
    },
    toggle: {
      baseFamilyId: 'P-BASE-TOGGLE',
      recipeId: 'demo-shadcn-toggle',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-toggle',
        'lucide-bold-icon',
        'lucide-italic-icon',
        'lucide-underline-icon',
        'lucide-strikethrough-icon',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: null, prototypeId: 'lucide-bold-icon' },
        { basePrototypeId: null, prototypeId: 'lucide-italic-icon' },
        { basePrototypeId: null, prototypeId: 'lucide-underline-icon' },
        { basePrototypeId: null, prototypeId: 'lucide-strikethrough-icon' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-TOGGLE', prototypeId: 'shadcn-toggle' },
      },
    },
    switch: {
      baseFamilyId: 'P-BASE-SWITCH',
      recipeId: 'demo-shadcn-switch',
      recipePrototypeIds: ['shadcn-style-scope', 'shadcn-switch-root', 'shadcn-switch-thumb'],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'shadcn-style-scope' }],
      parts: {
        root: { basePrototypeId: 'P-BASE-SWITCH', prototypeId: 'shadcn-switch-root' },
        thumb: {
          basePrototypeId: 'P-BASE-SWITCH-THUMB',
          prototypeId: 'shadcn-switch-thumb',
        },
      },
    },
    tabs: {
      baseFamilyId: 'P-BASE-TABS',
      recipeId: 'demo-shadcn-tabs',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-tabs-root',
        'shadcn-tabs-list',
        'shadcn-tabs-trigger',
        'shadcn-tabs-content',
        'shadcn-tabs-indicator',
      ],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'shadcn-style-scope' }],
      parts: {
        root: { basePrototypeId: 'P-BASE-TABS', prototypeId: 'shadcn-tabs-root' },
        list: { basePrototypeId: 'P-BASE-TABS-LIST', prototypeId: 'shadcn-tabs-list' },
        trigger: {
          basePrototypeId: 'P-BASE-TABS-TRIGGER',
          prototypeId: 'shadcn-tabs-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-TABS-CONTENT',
          prototypeId: 'shadcn-tabs-content',
        },
        indicator: {
          basePrototypeId: 'P-BASE-TABS-INDICATOR',
          prototypeId: 'shadcn-tabs-indicator',
        },
      },
    },
    'hover-card': {
      baseFamilyId: 'P-BASE-HOVER-CARD',
      recipeId: 'demo-shadcn-hover-card',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-hover-card-root',
        'shadcn-hover-card-trigger',
        'shadcn-hover-card-content',
      ],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'shadcn-style-scope' }],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-HOVER-CARD',
          prototypeId: 'shadcn-hover-card-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-HOVER-CARD-TRIGGER',
          prototypeId: 'shadcn-hover-card-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-HOVER-CARD-CONTENT',
          prototypeId: 'shadcn-hover-card-content',
        },
      },
    },
    'dropdown-menu': {
      baseFamilyId: 'P-BASE-DROPDOWN-MENU',
      recipeId: 'demo-shadcn-dropdown-menu',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-dropdown-root',
        'shadcn-dropdown-trigger',
        'shadcn-dropdown-content',
        'shadcn-dropdown-item',
        'shadcn-dropdown-group',
        'shadcn-dropdown-label',
        'shadcn-dropdown-separator',
        'shadcn-dropdown-shortcut',
      ],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'shadcn-style-scope' }],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU',
          prototypeId: 'shadcn-dropdown-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-TRIGGER',
          prototypeId: 'shadcn-dropdown-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-CONTENT',
          prototypeId: 'shadcn-dropdown-content',
        },
        item: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-ITEM',
          prototypeId: 'shadcn-dropdown-item',
        },
        group: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-GROUP',
          prototypeId: 'shadcn-dropdown-group',
        },
        label: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-LABEL',
          prototypeId: 'shadcn-dropdown-label',
        },
        separator: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-SEPARATOR',
          prototypeId: 'shadcn-dropdown-separator',
        },
        shortcut: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-SHORTCUT',
          prototypeId: 'shadcn-dropdown-shortcut',
        },
      },
    },
    select: {
      baseFamilyId: 'P-BASE-SELECT',
      recipeId: 'demo-shadcn-select',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-select-root',
        'shadcn-select-trigger',
        'shadcn-select-value',
        'shadcn-select-content',
        'shadcn-select-surface',
        'shadcn-select-viewport',
        'shadcn-select-item-text',
        'shadcn-select-group',
        'shadcn-select-label',
        'shadcn-select-separator',
        'shadcn-select-item',
      ],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'shadcn-style-scope' }],
      parts: {
        root: { basePrototypeId: 'P-BASE-SELECT', prototypeId: 'shadcn-select-root' },
        trigger: {
          basePrototypeId: 'P-BASE-SELECT-TRIGGER',
          prototypeId: 'shadcn-select-trigger',
        },
        value: {
          basePrototypeId: 'P-BASE-SELECT-VALUE',
          prototypeId: 'shadcn-select-value',
        },
        content: {
          basePrototypeId: 'P-BASE-SELECT-CONTENT',
          prototypeId: 'shadcn-select-content',
        },
        item: {
          basePrototypeId: 'P-BASE-SELECT-ITEM',
          prototypeId: 'shadcn-select-item',
        },
        surface: {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'shadcn-select-surface',
        },
        viewport: {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'shadcn-select-viewport',
        },
        itemText: {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'shadcn-select-item-text',
        },
        group: {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'shadcn-select-group',
        },
        label: {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'shadcn-select-label',
        },
        separator: {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'shadcn-select-separator',
        },
      },
    },
    dialog: {
      baseFamilyId: 'P-BASE-DIALOG',
      recipeId: 'demo-shadcn-dialog',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-dialog-root',
        'shadcn-dialog-trigger',
        'shadcn-dialog-mask',
        'shadcn-dialog-content',
        'shadcn-dialog-title',
        'shadcn-dialog-description',
        'shadcn-dialog-close',
        'shadcn-dialog-close-icon',
        'shadcn-dialog-header',
        'shadcn-dialog-footer',
        'shadcn-button',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'shadcn-button' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-DIALOG', prototypeId: 'shadcn-dialog-root' },
        trigger: {
          basePrototypeId: 'P-BASE-DIALOG-TRIGGER',
          prototypeId: 'shadcn-dialog-trigger',
        },
        mask: {
          basePrototypeId: 'P-BASE-DIALOG-MASK',
          prototypeId: 'shadcn-dialog-mask',
        },
        content: {
          basePrototypeId: 'P-BASE-DIALOG-CONTENT',
          prototypeId: 'shadcn-dialog-content',
        },
        title: {
          basePrototypeId: 'P-BASE-DIALOG-TITLE',
          prototypeId: 'shadcn-dialog-title',
        },
        description: {
          basePrototypeId: 'P-BASE-DIALOG-DESCRIPTION',
          prototypeId: 'shadcn-dialog-description',
        },
        close: {
          basePrototypeId: 'P-BASE-DIALOG-CLOSE',
          prototypeId: 'shadcn-dialog-close',
        },
        closeIcon: {
          basePrototypeId: 'P-BASE-DIALOG-CLOSE',
          prototypeId: 'shadcn-dialog-close-icon',
        },
        header: { basePrototypeId: null, prototypeId: 'shadcn-dialog-header' },
        footer: { basePrototypeId: null, prototypeId: 'shadcn-dialog-footer' },
      },
    },
    popover: {
      baseFamilyId: 'P-BASE-POPOVER',
      recipeId: 'demo-shadcn-popover',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-button',
        'shadcn-input-root',
        'shadcn-label-root',
        'shadcn-popover-root',
        'shadcn-popover-trigger',
        'shadcn-popover-content',
        'shadcn-popover-title',
        'shadcn-popover-description',
        'shadcn-popover-close',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'shadcn-button' },
        { basePrototypeId: 'P-BASE-INPUT', prototypeId: 'shadcn-input-root' },
        { basePrototypeId: 'P-BASE-LABEL', prototypeId: 'shadcn-label-root' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-POPOVER', prototypeId: 'shadcn-popover-root' },
        trigger: {
          basePrototypeId: 'P-BASE-POPOVER-TRIGGER',
          prototypeId: 'shadcn-popover-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-POPOVER-CONTENT',
          prototypeId: 'shadcn-popover-content',
        },
        title: {
          basePrototypeId: 'P-BASE-POPOVER-TITLE',
          prototypeId: 'shadcn-popover-title',
        },
        description: {
          basePrototypeId: 'P-BASE-POPOVER-DESCRIPTION',
          prototypeId: 'shadcn-popover-description',
        },
        close: {
          basePrototypeId: 'P-BASE-POPOVER-CLOSE',
          prototypeId: 'shadcn-popover-close',
        },
      },
    },
    separator: {
      baseFamilyId: 'P-BASE-SEPARATOR',
      recipeId: 'demo-shadcn-separator',
      recipePrototypeIds: ['shadcn-style-scope', 'shadcn-separator-root'],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'shadcn-style-scope' }],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-SEPARATOR',
          prototypeId: 'shadcn-separator-root',
        },
      },
    },
    textarea: {
      baseFamilyId: 'P-BASE-TEXTAREA',
      recipeId: 'demo-shadcn-textarea',
      recipePrototypeIds: ['shadcn-style-scope', 'shadcn-textarea-root'],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'shadcn-style-scope' }],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-TEXTAREA',
          prototypeId: 'shadcn-textarea-root',
        },
      },
    },
    input: {
      baseFamilyId: 'P-BASE-INPUT',
      recipeId: 'demo-shadcn-input',
      recipePrototypeIds: ['shadcn-style-scope', 'shadcn-input-root'],
      auxiliaryPrototypes: [{ basePrototypeId: null, prototypeId: 'shadcn-style-scope' }],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-INPUT',
          prototypeId: 'shadcn-input-root',
        },
      },
    },
    checkbox: {
      baseFamilyId: 'P-BASE-CHECKBOX',
      recipeId: 'demo-shadcn-checkbox',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-checkbox-root',
        'shadcn-checkbox-indicator',
        'shadcn-label-root',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: 'P-BASE-LABEL', prototypeId: 'shadcn-label-root' },
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-CHECKBOX',
          prototypeId: 'shadcn-checkbox-root',
        },
        indicator: {
          basePrototypeId: 'P-BASE-CHECKBOX-INDICATOR',
          prototypeId: 'shadcn-checkbox-indicator',
        },
      },
    },
    'radio-group': {
      baseFamilyId: 'P-BASE-RADIO-GROUP',
      recipeId: 'demo-shadcn-radio-group',
      recipePrototypeIds: [
        'shadcn-style-scope',
        'shadcn-radio-group-root',
        'shadcn-radio-group-item',
        'shadcn-radio-group-indicator',
        'shadcn-label-root',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: null, prototypeId: 'shadcn-style-scope' },
        { basePrototypeId: 'P-BASE-LABEL', prototypeId: 'shadcn-label-root' },
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-RADIO-GROUP',
          prototypeId: 'shadcn-radio-group-root',
        },
        item: {
          basePrototypeId: 'P-BASE-RADIO-GROUP-ITEM',
          prototypeId: 'shadcn-radio-group-item',
        },
        indicator: {
          basePrototypeId: 'P-BASE-RADIO-GROUP-INDICATOR',
          prototypeId: 'shadcn-radio-group-indicator',
        },
      },
    },
  },
} as const satisfies ProjectionFamilyManifest;

const BRUTALIST_MANIFEST = {
  projectionFamilyId: 'brutalist',
  themeArtifactId: 'prototype-brutalist-theme',
  themeInputId: 'website-brutalist-theme-mode',
  families: {
    field: {
      baseFamilyId: 'P-BASE-FIELD',
      recipeId: 'demo-brutalist-field',
      recipePrototypeIds: [
        'brutalist-field-root',
        'brutalist-field-label',
        'brutalist-field-control',
        'brutalist-field-description',
        'brutalist-field-error',
        'brutalist-field-validity',
        'brutalist-button',
      ],
      auxiliaryPrototypes: [{ basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' }],
      parts: {
        root: { basePrototypeId: 'P-BASE-FIELD', prototypeId: 'brutalist-field-root' },
        label: { basePrototypeId: 'P-BASE-FIELD-LABEL', prototypeId: 'brutalist-field-label' },
        control: {
          basePrototypeId: 'P-BASE-FIELD-CONTROL',
          prototypeId: 'brutalist-field-control',
        },
        description: {
          basePrototypeId: 'P-BASE-FIELD-DESCRIPTION',
          prototypeId: 'brutalist-field-description',
        },
        error: { basePrototypeId: 'P-BASE-FIELD-ERROR', prototypeId: 'brutalist-field-error' },
        validity: {
          basePrototypeId: 'P-BASE-FIELD-VALIDITY',
          prototypeId: 'brutalist-field-validity',
        },
      },
    },
    accordion: {
      baseFamilyId: 'P-BASE-ACCORDION',
      recipeId: 'demo-brutalist-accordion',
      recipePrototypeIds: [
        'brutalist-accordion-root',
        'brutalist-accordion-item',
        'brutalist-accordion-heading',
        'brutalist-accordion-trigger',
        'brutalist-accordion-content',
        'brutalist-button',
      ],
      auxiliaryPrototypes: [{ basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' }],
      parts: {
        root: { basePrototypeId: 'P-BASE-ACCORDION', prototypeId: 'brutalist-accordion-root' },
        item: { basePrototypeId: 'P-BASE-ACCORDION-ITEM', prototypeId: 'brutalist-accordion-item' },
        heading: {
          basePrototypeId: 'P-BASE-ACCORDION-HEADING',
          prototypeId: 'brutalist-accordion-heading',
        },
        trigger: {
          basePrototypeId: 'P-BASE-ACCORDION-TRIGGER',
          prototypeId: 'brutalist-accordion-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-ACCORDION-CONTENT',
          prototypeId: 'brutalist-accordion-content',
        },
      },
    },
    collapsible: {
      baseFamilyId: 'P-BASE-COLLAPSIBLE',
      recipeId: 'demo-brutalist-collapsible',
      recipePrototypeIds: [
        'brutalist-collapsible-root',
        'brutalist-collapsible-trigger',
        'brutalist-collapsible-content',
        'brutalist-button',
      ],
      auxiliaryPrototypes: [{ basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' }],
      parts: {
        root: { basePrototypeId: 'P-BASE-COLLAPSIBLE', prototypeId: 'brutalist-collapsible-root' },
        trigger: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE-TRIGGER',
          prototypeId: 'brutalist-collapsible-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE-CONTENT',
          prototypeId: 'brutalist-collapsible-content',
        },
      },
    },
    label: {
      baseFamilyId: 'P-BASE-LABEL',
      recipeId: 'demo-brutalist-label',
      recipePrototypeIds: [
        'brutalist-label-root',
        'brutalist-checkbox-root',
        'brutalist-switch-root',
        'brutalist-radio-group-root',
        'brutalist-radio-group-item',
        'brutalist-input-root',
        'brutalist-textarea-root',
        'brutalist-checkbox-indicator',
        'brutalist-switch-thumb',
        'brutalist-radio-group-indicator',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-CHECKBOX', prototypeId: 'brutalist-checkbox-root' },
        { basePrototypeId: 'P-BASE-SWITCH', prototypeId: 'brutalist-switch-root' },
        { basePrototypeId: 'P-BASE-RADIO-GROUP', prototypeId: 'brutalist-radio-group-root' },
        { basePrototypeId: 'P-BASE-RADIO-GROUP-ITEM', prototypeId: 'brutalist-radio-group-item' },
        { basePrototypeId: 'P-BASE-INPUT', prototypeId: 'brutalist-input-root' },
        { basePrototypeId: 'P-BASE-TEXTAREA', prototypeId: 'brutalist-textarea-root' },
        {
          basePrototypeId: 'P-BASE-CHECKBOX-INDICATOR',
          prototypeId: 'brutalist-checkbox-indicator',
        },
        { basePrototypeId: 'P-BASE-SWITCH-THUMB', prototypeId: 'brutalist-switch-thumb' },
        {
          basePrototypeId: 'P-BASE-RADIO-GROUP-INDICATOR',
          prototypeId: 'brutalist-radio-group-indicator',
        },
      ],
      parts: { root: { basePrototypeId: 'P-BASE-LABEL', prototypeId: 'brutalist-label-root' } },
    },
    button: {
      baseFamilyId: 'P-BASE-BUTTON',
      recipeId: 'demo-brutalist-button',
      recipePrototypeIds: ['brutalist-button'],
      parts: {
        root: { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' },
      },
    },
    toggle: {
      baseFamilyId: 'P-BASE-TOGGLE',
      recipeId: 'demo-brutalist-toggle',
      recipePrototypeIds: ['brutalist-toggle'],
      parts: {
        root: { basePrototypeId: 'P-BASE-TOGGLE', prototypeId: 'brutalist-toggle' },
      },
    },
    switch: {
      baseFamilyId: 'P-BASE-SWITCH',
      recipeId: 'demo-brutalist-switch',
      recipePrototypeIds: ['brutalist-switch-root', 'brutalist-switch-thumb'],
      parts: {
        root: { basePrototypeId: 'P-BASE-SWITCH', prototypeId: 'brutalist-switch-root' },
        thumb: {
          basePrototypeId: 'P-BASE-SWITCH-THUMB',
          prototypeId: 'brutalist-switch-thumb',
        },
      },
    },
    tabs: {
      baseFamilyId: 'P-BASE-TABS',
      recipeId: 'demo-brutalist-tabs',
      recipePrototypeIds: [
        'brutalist-tabs-root',
        'brutalist-tabs-list',
        'brutalist-tabs-trigger',
        'brutalist-tabs-content',
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-TABS', prototypeId: 'brutalist-tabs-root' },
        list: { basePrototypeId: 'P-BASE-TABS-LIST', prototypeId: 'brutalist-tabs-list' },
        trigger: {
          basePrototypeId: 'P-BASE-TABS-TRIGGER',
          prototypeId: 'brutalist-tabs-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-TABS-CONTENT',
          prototypeId: 'brutalist-tabs-content',
        },
      },
    },
    'hover-card': {
      baseFamilyId: 'P-BASE-HOVER-CARD',
      recipeId: 'demo-brutalist-hover-card',
      recipePrototypeIds: [
        'brutalist-hover-card-root',
        'brutalist-hover-card-trigger',
        'brutalist-hover-card-content',
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-HOVER-CARD',
          prototypeId: 'brutalist-hover-card-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-HOVER-CARD-TRIGGER',
          prototypeId: 'brutalist-hover-card-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-HOVER-CARD-CONTENT',
          prototypeId: 'brutalist-hover-card-content',
        },
      },
    },
    'dropdown-menu': {
      baseFamilyId: 'P-BASE-DROPDOWN-MENU',
      recipeId: 'demo-brutalist-dropdown-menu',
      recipePrototypeIds: [
        'brutalist-dropdown-root',
        'brutalist-dropdown-trigger',
        'brutalist-dropdown-content',
        'brutalist-dropdown-item',
        'brutalist-dropdown-group',
        'brutalist-dropdown-label',
        'brutalist-dropdown-separator',
        'brutalist-dropdown-shortcut',
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU',
          prototypeId: 'brutalist-dropdown-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-TRIGGER',
          prototypeId: 'brutalist-dropdown-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-CONTENT',
          prototypeId: 'brutalist-dropdown-content',
        },
        item: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-ITEM',
          prototypeId: 'brutalist-dropdown-item',
        },
        group: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-GROUP',
          prototypeId: 'brutalist-dropdown-group',
        },
        label: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-LABEL',
          prototypeId: 'brutalist-dropdown-label',
        },
        separator: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-SEPARATOR',
          prototypeId: 'brutalist-dropdown-separator',
        },
        shortcut: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-SHORTCUT',
          prototypeId: 'brutalist-dropdown-shortcut',
        },
      },
    },
    select: {
      baseFamilyId: 'P-BASE-SELECT',
      recipeId: 'demo-brutalist-select',
      recipePrototypeIds: [
        'brutalist-select-root',
        'brutalist-select-trigger',
        'brutalist-select-value',
        'brutalist-select-content',
        'brutalist-select-item',
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-SELECT', prototypeId: 'brutalist-select-root' },
        trigger: {
          basePrototypeId: 'P-BASE-SELECT-TRIGGER',
          prototypeId: 'brutalist-select-trigger',
        },
        value: {
          basePrototypeId: 'P-BASE-SELECT-VALUE',
          prototypeId: 'brutalist-select-value',
        },
        content: {
          basePrototypeId: 'P-BASE-SELECT-CONTENT',
          prototypeId: 'brutalist-select-content',
        },
        item: {
          basePrototypeId: 'P-BASE-SELECT-ITEM',
          prototypeId: 'brutalist-select-item',
        },
      },
    },
    dialog: {
      baseFamilyId: 'P-BASE-DIALOG',
      recipeId: 'demo-brutalist-dialog',
      recipePrototypeIds: [
        'brutalist-dialog-root',
        'brutalist-dialog-trigger',
        'brutalist-dialog-mask',
        'brutalist-dialog-content',
        'brutalist-dialog-title',
        'brutalist-dialog-description',
        'brutalist-dialog-close',
        'brutalist-dialog-close-icon',
        'brutalist-dialog-header',
        'brutalist-dialog-footer',
        'brutalist-button',
      ],
      auxiliaryPrototypes: [{ basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' }],
      parts: {
        root: { basePrototypeId: 'P-BASE-DIALOG', prototypeId: 'brutalist-dialog-root' },
        trigger: {
          basePrototypeId: 'P-BASE-DIALOG-TRIGGER',
          prototypeId: 'brutalist-dialog-trigger',
        },
        mask: {
          basePrototypeId: 'P-BASE-DIALOG-MASK',
          prototypeId: 'brutalist-dialog-mask',
        },
        content: {
          basePrototypeId: 'P-BASE-DIALOG-CONTENT',
          prototypeId: 'brutalist-dialog-content',
        },
        title: {
          basePrototypeId: 'P-BASE-DIALOG-TITLE',
          prototypeId: 'brutalist-dialog-title',
        },
        description: {
          basePrototypeId: 'P-BASE-DIALOG-DESCRIPTION',
          prototypeId: 'brutalist-dialog-description',
        },
        close: {
          basePrototypeId: 'P-BASE-DIALOG-CLOSE',
          prototypeId: 'brutalist-dialog-close',
        },
        closeIcon: {
          basePrototypeId: 'P-BASE-DIALOG-CLOSE',
          prototypeId: 'brutalist-dialog-close-icon',
        },
        header: { basePrototypeId: null, prototypeId: 'brutalist-dialog-header' },
        footer: { basePrototypeId: null, prototypeId: 'brutalist-dialog-footer' },
      },
    },
    popover: {
      baseFamilyId: 'P-BASE-POPOVER',
      recipeId: 'demo-brutalist-popover',
      recipePrototypeIds: [
        'brutalist-button',
        'brutalist-input-root',
        'brutalist-label-root',
        'brutalist-popover-root',
        'brutalist-popover-trigger',
        'brutalist-popover-content',
        'brutalist-popover-title',
        'brutalist-popover-description',
        'brutalist-popover-close',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' },
        { basePrototypeId: 'P-BASE-INPUT', prototypeId: 'brutalist-input-root' },
        { basePrototypeId: 'P-BASE-LABEL', prototypeId: 'brutalist-label-root' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-POPOVER', prototypeId: 'brutalist-popover-root' },
        trigger: {
          basePrototypeId: 'P-BASE-POPOVER-TRIGGER',
          prototypeId: 'brutalist-popover-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-POPOVER-CONTENT',
          prototypeId: 'brutalist-popover-content',
        },
        title: {
          basePrototypeId: 'P-BASE-POPOVER-TITLE',
          prototypeId: 'brutalist-popover-title',
        },
        description: {
          basePrototypeId: 'P-BASE-POPOVER-DESCRIPTION',
          prototypeId: 'brutalist-popover-description',
        },
        close: {
          basePrototypeId: 'P-BASE-POPOVER-CLOSE',
          prototypeId: 'brutalist-popover-close',
        },
      },
    },
    separator: {
      baseFamilyId: 'P-BASE-SEPARATOR',
      recipeId: 'demo-brutalist-separator',
      recipePrototypeIds: ['brutalist-separator-root'],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-SEPARATOR',
          prototypeId: 'brutalist-separator-root',
        },
      },
    },
    input: {
      baseFamilyId: 'P-BASE-INPUT',
      recipeId: 'demo-brutalist-input',
      recipePrototypeIds: ['brutalist-input-root'],
      parts: { root: { basePrototypeId: 'P-BASE-INPUT', prototypeId: 'brutalist-input-root' } },
    },
    textarea: {
      baseFamilyId: 'P-BASE-TEXTAREA',
      recipeId: 'demo-brutalist-textarea',
      recipePrototypeIds: ['brutalist-textarea-root'],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-TEXTAREA',
          prototypeId: 'brutalist-textarea-root',
        },
      },
    },
    checkbox: {
      baseFamilyId: 'P-BASE-CHECKBOX',
      recipeId: 'demo-brutalist-checkbox',
      recipePrototypeIds: ['brutalist-checkbox-root', 'brutalist-checkbox-indicator'],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-CHECKBOX',
          prototypeId: 'brutalist-checkbox-root',
        },
        indicator: {
          basePrototypeId: 'P-BASE-CHECKBOX-INDICATOR',
          prototypeId: 'brutalist-checkbox-indicator',
        },
      },
    },
    'radio-group': {
      baseFamilyId: 'P-BASE-RADIO-GROUP',
      recipeId: 'demo-brutalist-radio-group',
      recipePrototypeIds: [
        'brutalist-radio-group-root',
        'brutalist-radio-group-item',
        'brutalist-radio-group-indicator',
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-RADIO-GROUP',
          prototypeId: 'brutalist-radio-group-root',
        },
        item: {
          basePrototypeId: 'P-BASE-RADIO-GROUP-ITEM',
          prototypeId: 'brutalist-radio-group-item',
        },
        indicator: {
          basePrototypeId: 'P-BASE-RADIO-GROUP-INDICATOR',
          prototypeId: 'brutalist-radio-group-indicator',
        },
      },
    },
    'live-region': {
      baseFamilyId: 'P-BASE-LIVE-REGION',
      recipeId: 'demo-brutalist-live-region',
      recipePrototypeIds: ['brutalist-live-region-root', 'brutalist-button'],
      auxiliaryPrototypes: [{ basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' }],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-LIVE-REGION',
          prototypeId: 'brutalist-live-region-root',
        },
      },
    },
    'async-region': {
      baseFamilyId: 'P-BASE-ASYNC-REGION',
      recipeId: 'demo-brutalist-async-region',
      recipePrototypeIds: ['brutalist-async-region-root', 'brutalist-button'],
      auxiliaryPrototypes: [{ basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' }],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-ASYNC-REGION',
          prototypeId: 'brutalist-async-region-root',
        },
      },
    },
    badge: {
      baseFamilyId: null,
      recipeId: 'demo-brutalist-badge',
      recipePrototypeIds: ['brutalist-badge-root'],
      parts: {
        root: { basePrototypeId: null, prototypeId: 'brutalist-badge-root' },
      },
    },
    image: {
      baseFamilyId: 'P-BASE-IMAGE',
      recipeId: 'demo-brutalist-image',
      recipePrototypeIds: ['brutalist-image-root'],
      parts: {
        root: { basePrototypeId: 'P-BASE-IMAGE', prototypeId: 'brutalist-image-root' },
      },
    },
    card: {
      baseFamilyId: null,
      recipeId: 'demo-brutalist-card',
      recipePrototypeIds: [
        'brutalist-card-root',
        'brutalist-card-header',
        'brutalist-card-content',
        'brutalist-card-footer',
        'brutalist-button',
      ],
      auxiliaryPrototypes: [{ basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' }],
      parts: {
        root: { basePrototypeId: null, prototypeId: 'brutalist-card-root' },
        header: { basePrototypeId: null, prototypeId: 'brutalist-card-header' },
        content: { basePrototypeId: null, prototypeId: 'brutalist-card-content' },
        footer: { basePrototypeId: null, prototypeId: 'brutalist-card-footer' },
      },
    },
    skeleton: {
      baseFamilyId: null,
      recipeId: 'demo-brutalist-skeleton',
      recipePrototypeIds: ['brutalist-skeleton-root'],
      parts: {
        root: { basePrototypeId: null, prototypeId: 'brutalist-skeleton-root' },
      },
    },
    spinner: {
      baseFamilyId: null,
      recipeId: 'demo-brutalist-spinner',
      recipePrototypeIds: ['brutalist-spinner-root', 'brutalist-button', 'base-async-region-root'],
      parts: {
        root: { basePrototypeId: null, prototypeId: 'brutalist-spinner-root' },
      },
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' },
        { basePrototypeId: 'P-BASE-ASYNC-REGION', prototypeId: 'base-async-region-root' },
      ],
    },
    'scroll-area': {
      baseFamilyId: 'P-BASE-SCROLL-AREA',
      recipeId: 'demo-brutalist-scroll-area',
      recipePrototypeIds: [
        'brutalist-scroll-area-root',
        'brutalist-scroll-area-viewport',
        'brutalist-scroll-area-scrollbar',
        'brutalist-scroll-area-thumb',
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-SCROLL-AREA',
          prototypeId: 'brutalist-scroll-area-root',
        },
        viewport: {
          basePrototypeId: 'P-BASE-SCROLL-AREA-VIEWPORT',
          prototypeId: 'brutalist-scroll-area-viewport',
        },
        scrollbar: {
          basePrototypeId: 'P-BASE-SCROLL-AREA-SCROLLBAR',
          prototypeId: 'brutalist-scroll-area-scrollbar',
        },
        thumb: {
          basePrototypeId: 'P-BASE-SCROLL-AREA-THUMB',
          prototypeId: 'brutalist-scroll-area-thumb',
        },
      },
    },
    tooltip: {
      baseFamilyId: 'P-BASE-TOOLTIP',
      recipeId: 'demo-brutalist-tooltip',
      recipePrototypeIds: [
        'brutalist-tooltip-group',
        'brutalist-tooltip-root',
        'brutalist-tooltip-trigger',
        'brutalist-tooltip-content',
      ],
      parts: {
        group: {
          basePrototypeId: 'P-BASE-TOOLTIP-GROUP',
          prototypeId: 'brutalist-tooltip-group',
        },
        root: {
          basePrototypeId: 'P-BASE-TOOLTIP',
          prototypeId: 'brutalist-tooltip-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-TOOLTIP-TRIGGER',
          prototypeId: 'brutalist-tooltip-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-TOOLTIP-CONTENT',
          prototypeId: 'brutalist-tooltip-content',
        },
      },
    },
    transition: {
      baseFamilyId: 'P-BASE-TRANSITION',
      recipeId: 'demo-brutalist-transition',
      recipePrototypeIds: ['brutalist-transition', 'brutalist-button'],
      auxiliaryPrototypes: [{ basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'brutalist-button' }],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-TRANSITION',
          prototypeId: 'brutalist-transition',
        },
      },
    },
  },
} as const satisfies ProjectionFamilyManifest;

const DUOSTRAP_MANIFEST = {
  projectionFamilyId: 'duostrap',
  themeArtifactId: 'prototype-duostrap-theme',
  themeInputId: 'website-duostrap-theme-mode',
  // Partial by design: no missing kind may borrow an implementation.
  families: {
    surface: {
      baseFamilyId: 'P-BASE-SURFACE',
      recipeId: 'demo-duostrap-surface',
      recipePrototypeIds: ['duostrap-surface-root'],
      parts: {
        root: { basePrototypeId: 'P-BASE-SURFACE', prototypeId: 'duostrap-surface-root' },
      },
    },
    text: {
      baseFamilyId: 'P-BASE-TEXT',
      recipeId: 'demo-duostrap-text',
      recipePrototypeIds: ['duostrap-text-root'],
      parts: { root: { basePrototypeId: 'P-BASE-TEXT', prototypeId: 'duostrap-text-root' } },
    },
    tabs: {
      baseFamilyId: 'P-BASE-TABS',
      recipeId: 'demo-duostrap-tabs',
      recipePrototypeIds: [
        'duostrap-tabs-root',
        'duostrap-tabs-list',
        'duostrap-tabs-trigger',
        'duostrap-tabs-content',
        'duostrap-tabs-indicator',
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-TABS', prototypeId: 'duostrap-tabs-root' },
        list: { basePrototypeId: 'P-BASE-TABS-LIST', prototypeId: 'duostrap-tabs-list' },
        trigger: {
          basePrototypeId: 'P-BASE-TABS-TRIGGER',
          prototypeId: 'duostrap-tabs-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-TABS-CONTENT',
          prototypeId: 'duostrap-tabs-content',
        },
        indicator: {
          basePrototypeId: 'P-BASE-TABS-INDICATOR',
          prototypeId: 'duostrap-tabs-indicator',
        },
      },
    },
    select: {
      baseFamilyId: 'P-BASE-SELECT',
      recipeId: 'demo-duostrap-select',
      recipePrototypeIds: [
        'duostrap-select-root',
        'duostrap-select-trigger',
        'duostrap-select-value',
        'duostrap-select-content',
        'duostrap-select-item',
        'duostrap-select-surface',
        'duostrap-select-viewport',
        'duostrap-select-item-text',
        'duostrap-select-group',
        'duostrap-select-label',
        'duostrap-select-separator',
        'duostrap-button',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'duostrap-button' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-SELECT', prototypeId: 'duostrap-select-root' },
        trigger: {
          basePrototypeId: 'P-BASE-SELECT-TRIGGER',
          prototypeId: 'duostrap-select-trigger',
        },
        value: {
          basePrototypeId: 'P-BASE-SELECT-VALUE',
          prototypeId: 'duostrap-select-value',
        },
        content: {
          basePrototypeId: 'P-BASE-SELECT-CONTENT',
          prototypeId: 'duostrap-select-content',
        },
        item: { basePrototypeId: 'P-BASE-SELECT-ITEM', prototypeId: 'duostrap-select-item' },
        surface: {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'duostrap-select-surface',
        },
        viewport: {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'duostrap-select-viewport',
        },
        itemText: {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'duostrap-select-item-text',
        },
        group: {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'duostrap-select-group',
        },
        label: {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'duostrap-select-label',
        },
        separator: {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'duostrap-select-separator',
        },
      },
    },
    dialog: {
      baseFamilyId: 'P-BASE-DIALOG',
      recipeId: 'demo-duostrap-dialog',
      recipePrototypeIds: [
        'duostrap-dialog-root',
        'duostrap-dialog-trigger',
        'duostrap-dialog-mask',
        'duostrap-dialog-content',
        'duostrap-dialog-title',
        'duostrap-dialog-description',
        'duostrap-dialog-close',
        'duostrap-dialog-close-icon',
        'duostrap-dialog-header',
        'duostrap-dialog-footer',
        'duostrap-surface-root',
        'duostrap-text-root',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-SURFACE', prototypeId: 'duostrap-surface-root' },
        { basePrototypeId: 'P-BASE-TEXT', prototypeId: 'duostrap-text-root' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-DIALOG', prototypeId: 'duostrap-dialog-root' },
        trigger: {
          basePrototypeId: 'P-BASE-DIALOG-TRIGGER',
          prototypeId: 'duostrap-dialog-trigger',
        },
        mask: {
          basePrototypeId: 'P-BASE-DIALOG-MASK',
          prototypeId: 'duostrap-dialog-mask',
        },
        content: {
          basePrototypeId: 'P-BASE-DIALOG-CONTENT',
          prototypeId: 'duostrap-dialog-content',
        },
        title: {
          basePrototypeId: 'P-BASE-DIALOG-TITLE',
          prototypeId: 'duostrap-dialog-title',
        },
        description: {
          basePrototypeId: 'P-BASE-DIALOG-DESCRIPTION',
          prototypeId: 'duostrap-dialog-description',
        },
        close: {
          basePrototypeId: 'P-BASE-DIALOG-CLOSE',
          prototypeId: 'duostrap-dialog-close',
        },
        closeIcon: {
          basePrototypeId: 'P-BASE-DIALOG-CLOSE',
          prototypeId: 'duostrap-dialog-close-icon',
        },
        header: { basePrototypeId: null, prototypeId: 'duostrap-dialog-header' },
        footer: { basePrototypeId: null, prototypeId: 'duostrap-dialog-footer' },
      },
    },
    popover: {
      baseFamilyId: 'P-BASE-POPOVER',
      recipeId: 'demo-duostrap-popover',
      recipePrototypeIds: [
        'duostrap-button',
        'duostrap-input-root',
        'duostrap-label-root',
        'duostrap-popover-root',
        'duostrap-popover-trigger',
        'duostrap-popover-content',
        'duostrap-popover-title',
        'duostrap-popover-description',
        'duostrap-popover-close',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'duostrap-button' },
        { basePrototypeId: 'P-BASE-INPUT', prototypeId: 'duostrap-input-root' },
        { basePrototypeId: 'P-BASE-LABEL', prototypeId: 'duostrap-label-root' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-POPOVER', prototypeId: 'duostrap-popover-root' },
        trigger: {
          basePrototypeId: 'P-BASE-POPOVER-TRIGGER',
          prototypeId: 'duostrap-popover-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-POPOVER-CONTENT',
          prototypeId: 'duostrap-popover-content',
        },
        title: {
          basePrototypeId: 'P-BASE-POPOVER-TITLE',
          prototypeId: 'duostrap-popover-title',
        },
        description: {
          basePrototypeId: 'P-BASE-POPOVER-DESCRIPTION',
          prototypeId: 'duostrap-popover-description',
        },
        close: {
          basePrototypeId: 'P-BASE-POPOVER-CLOSE',
          prototypeId: 'duostrap-popover-close',
        },
      },
    },
    'dropdown-menu': {
      baseFamilyId: 'P-BASE-DROPDOWN-MENU',
      recipeId: 'demo-duostrap-dropdown-menu',
      recipePrototypeIds: [
        'duostrap-dropdown-root',
        'duostrap-dropdown-trigger',
        'duostrap-dropdown-content',
        'duostrap-dropdown-item',
        'duostrap-dropdown-group',
        'duostrap-dropdown-label',
        'duostrap-dropdown-separator',
        'duostrap-dropdown-shortcut',
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU',
          prototypeId: 'duostrap-dropdown-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-TRIGGER',
          prototypeId: 'duostrap-dropdown-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-CONTENT',
          prototypeId: 'duostrap-dropdown-content',
        },
        item: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-ITEM',
          prototypeId: 'duostrap-dropdown-item',
        },
        group: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-GROUP',
          prototypeId: 'duostrap-dropdown-group',
        },
        label: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-LABEL',
          prototypeId: 'duostrap-dropdown-label',
        },
        separator: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-SEPARATOR',
          prototypeId: 'duostrap-dropdown-separator',
        },
        shortcut: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-SHORTCUT',
          prototypeId: 'duostrap-dropdown-shortcut',
        },
      },
    },
    'hover-card': {
      baseFamilyId: 'P-BASE-HOVER-CARD',
      recipeId: 'demo-duostrap-hover-card',
      recipePrototypeIds: [
        'duostrap-hover-card-root',
        'duostrap-hover-card-trigger',
        'duostrap-hover-card-content',
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-HOVER-CARD',
          prototypeId: 'duostrap-hover-card-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-HOVER-CARD-TRIGGER',
          prototypeId: 'duostrap-hover-card-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-HOVER-CARD-CONTENT',
          prototypeId: 'duostrap-hover-card-content',
        },
      },
    },
    field: {
      baseFamilyId: 'P-BASE-FIELD',
      recipeId: 'demo-duostrap-field',
      recipePrototypeIds: [
        'duostrap-field-root',
        'duostrap-field-label',
        'duostrap-field-control',
        'duostrap-field-description',
        'duostrap-field-error',
        'duostrap-field-validity',
        'duostrap-button',
        'duostrap-field-textarea',
        'duostrap-field-select-trigger',
        'duostrap-field-switch',
        'duostrap-select-root',
        'duostrap-select-value',
        'duostrap-select-content',
        'duostrap-select-surface',
        'duostrap-select-viewport',
        'duostrap-select-group',
        'duostrap-select-label',
        'duostrap-select-item',
        'duostrap-select-item-text',
        'duostrap-switch-thumb',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'duostrap-button' },

        { basePrototypeId: 'P-BASE-SELECT', prototypeId: 'duostrap-select-root' },
        { basePrototypeId: 'P-BASE-SELECT-VALUE', prototypeId: 'duostrap-select-value' },
        { basePrototypeId: 'P-BASE-SELECT-CONTENT', prototypeId: 'duostrap-select-content' },
        {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'duostrap-select-surface',
        },
        {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'duostrap-select-viewport',
        },
        {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'duostrap-select-group',
        },
        {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'duostrap-select-label',
        },
        { basePrototypeId: 'P-BASE-SELECT-ITEM', prototypeId: 'duostrap-select-item' },
        {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'duostrap-select-item-text',
        },
        { basePrototypeId: 'P-BASE-SWITCH-THUMB', prototypeId: 'duostrap-switch-thumb' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-FIELD', prototypeId: 'duostrap-field-root' },
        textarea: {
          basePrototypeId: 'P-BASE-FIELD',
          prototypeId: 'duostrap-field-textarea',
        },
        selectTrigger: {
          basePrototypeId: 'P-BASE-FIELD',
          prototypeId: 'duostrap-field-select-trigger',
        },
        switch: { basePrototypeId: 'P-BASE-FIELD', prototypeId: 'duostrap-field-switch' },
        label: {
          basePrototypeId: 'P-BASE-FIELD-LABEL',
          prototypeId: 'duostrap-field-label',
        },
        control: {
          basePrototypeId: 'P-BASE-FIELD-CONTROL',
          prototypeId: 'duostrap-field-control',
        },
        description: {
          basePrototypeId: 'P-BASE-FIELD-DESCRIPTION',
          prototypeId: 'duostrap-field-description',
        },
        error: {
          basePrototypeId: 'P-BASE-FIELD-ERROR',
          prototypeId: 'duostrap-field-error',
        },
        validity: {
          basePrototypeId: 'P-BASE-FIELD-VALIDITY',
          prototypeId: 'duostrap-field-validity',
        },
      },
    },
    accordion: {
      baseFamilyId: 'P-BASE-ACCORDION',
      recipeId: 'demo-duostrap-accordion',
      recipePrototypeIds: [
        'duostrap-accordion-root',
        'duostrap-accordion-item',
        'duostrap-accordion-heading',
        'duostrap-accordion-trigger',
        'duostrap-accordion-content',
        'duostrap-button',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'duostrap-button' },
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-ACCORDION',
          prototypeId: 'duostrap-accordion-root',
        },
        item: {
          basePrototypeId: 'P-BASE-ACCORDION-ITEM',
          prototypeId: 'duostrap-accordion-item',
        },
        heading: {
          basePrototypeId: 'P-BASE-ACCORDION-HEADING',
          prototypeId: 'duostrap-accordion-heading',
        },
        trigger: {
          basePrototypeId: 'P-BASE-ACCORDION-TRIGGER',
          prototypeId: 'duostrap-accordion-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-ACCORDION-CONTENT',
          prototypeId: 'duostrap-accordion-content',
        },
      },
    },
    collapsible: {
      baseFamilyId: 'P-BASE-COLLAPSIBLE',
      recipeId: 'demo-duostrap-collapsible',
      recipePrototypeIds: [
        'duostrap-collapsible-root',
        'duostrap-collapsible-trigger',
        'duostrap-collapsible-content',
        'duostrap-button',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'duostrap-button' },
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE',
          prototypeId: 'duostrap-collapsible-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE-TRIGGER',
          prototypeId: 'duostrap-collapsible-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE-CONTENT',
          prototypeId: 'duostrap-collapsible-content',
        },
      },
    },
    label: {
      baseFamilyId: 'P-BASE-LABEL',
      recipeId: 'demo-duostrap-label',
      recipePrototypeIds: [
        'duostrap-label-root',
        'duostrap-checkbox-root',
        'duostrap-switch-root',
        'duostrap-radio-group-root',
        'duostrap-radio-group-item',
        'duostrap-input-root',
        'duostrap-textarea-root',
        'duostrap-checkbox-indicator',
        'duostrap-switch-thumb',
        'duostrap-radio-group-indicator',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-CHECKBOX', prototypeId: 'duostrap-checkbox-root' },
        { basePrototypeId: 'P-BASE-SWITCH', prototypeId: 'duostrap-switch-root' },
        { basePrototypeId: 'P-BASE-RADIO-GROUP', prototypeId: 'duostrap-radio-group-root' },
        {
          basePrototypeId: 'P-BASE-RADIO-GROUP-ITEM',
          prototypeId: 'duostrap-radio-group-item',
        },
        { basePrototypeId: 'P-BASE-INPUT', prototypeId: 'duostrap-input-root' },
        { basePrototypeId: 'P-BASE-TEXTAREA', prototypeId: 'duostrap-textarea-root' },

        {
          basePrototypeId: 'P-BASE-CHECKBOX-INDICATOR',
          prototypeId: 'duostrap-checkbox-indicator',
        },
        { basePrototypeId: 'P-BASE-SWITCH-THUMB', prototypeId: 'duostrap-switch-thumb' },
        {
          basePrototypeId: 'P-BASE-RADIO-GROUP-INDICATOR',
          prototypeId: 'duostrap-radio-group-indicator',
        },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-LABEL', prototypeId: 'duostrap-label-root' },
      },
    },
    button: {
      baseFamilyId: 'P-BASE-BUTTON',
      recipeId: 'demo-duostrap-button',
      recipePrototypeIds: ['duostrap-button'],
      parts: { root: { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'duostrap-button' } },
    },
    checkbox: {
      baseFamilyId: 'P-BASE-CHECKBOX',
      recipeId: 'demo-duostrap-checkbox',
      recipePrototypeIds: ['duostrap-checkbox-root', 'duostrap-checkbox-indicator'],
      parts: {
        root: { basePrototypeId: 'P-BASE-CHECKBOX', prototypeId: 'duostrap-checkbox-root' },
        indicator: {
          basePrototypeId: 'P-BASE-CHECKBOX-INDICATOR',
          prototypeId: 'duostrap-checkbox-indicator',
        },
      },
    },
    switch: {
      baseFamilyId: 'P-BASE-SWITCH',
      recipeId: 'demo-duostrap-switch',
      recipePrototypeIds: ['duostrap-switch-root', 'duostrap-switch-thumb'],
      parts: {
        root: { basePrototypeId: 'P-BASE-SWITCH', prototypeId: 'duostrap-switch-root' },
        thumb: {
          basePrototypeId: 'P-BASE-SWITCH-THUMB',
          prototypeId: 'duostrap-switch-thumb',
        },
      },
    },
    toggle: {
      baseFamilyId: 'P-BASE-TOGGLE',
      recipeId: 'demo-duostrap-toggle',
      recipePrototypeIds: ['duostrap-toggle'],
      parts: {
        root: { basePrototypeId: 'P-BASE-TOGGLE', prototypeId: 'duostrap-toggle' },
      },
    },
    input: {
      baseFamilyId: 'P-BASE-INPUT',
      recipeId: 'demo-duostrap-input',
      recipePrototypeIds: ['duostrap-input-root'],
      parts: {
        root: { basePrototypeId: 'P-BASE-INPUT', prototypeId: 'duostrap-input-root' },
      },
    },
    textarea: {
      baseFamilyId: 'P-BASE-TEXTAREA',
      recipeId: 'demo-duostrap-textarea',
      recipePrototypeIds: ['duostrap-textarea-root'],
      parts: {
        root: { basePrototypeId: 'P-BASE-TEXTAREA', prototypeId: 'duostrap-textarea-root' },
      },
    },
    separator: {
      baseFamilyId: 'P-BASE-SEPARATOR',
      recipeId: 'demo-duostrap-separator',
      recipePrototypeIds: ['duostrap-separator-root'],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-SEPARATOR',
          prototypeId: 'duostrap-separator-root',
        },
      },
    },
  },
} as const satisfies ProjectionFamilyManifest;

const LIQUID_GLASS_MANIFEST = {
  projectionFamilyId: 'liquid-glass',
  themeArtifactId: 'prototype-liquid-glass-theme',
  themeInputId: 'website-liquid-glass-theme-mode',
  // Partial by design: no missing kind may borrow an implementation.
  families: {
    surface: {
      baseFamilyId: 'P-BASE-SURFACE',
      recipeId: 'demo-liquid-glass-surface',
      recipePrototypeIds: ['liquid-glass-surface-root'],
      parts: {
        root: { basePrototypeId: 'P-BASE-SURFACE', prototypeId: 'liquid-glass-surface-root' },
      },
    },
    text: {
      baseFamilyId: 'P-BASE-TEXT',
      recipeId: 'demo-liquid-glass-text',
      recipePrototypeIds: ['liquid-glass-text-root'],
      parts: { root: { basePrototypeId: 'P-BASE-TEXT', prototypeId: 'liquid-glass-text-root' } },
    },
    tabs: {
      baseFamilyId: 'P-BASE-TABS',
      recipeId: 'demo-liquid-glass-tabs',
      recipePrototypeIds: [
        'liquid-glass-tabs-root',
        'liquid-glass-tabs-list',
        'liquid-glass-tabs-trigger',
        'liquid-glass-tabs-content',
        'liquid-glass-tabs-indicator',
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-TABS', prototypeId: 'liquid-glass-tabs-root' },
        list: { basePrototypeId: 'P-BASE-TABS-LIST', prototypeId: 'liquid-glass-tabs-list' },
        trigger: {
          basePrototypeId: 'P-BASE-TABS-TRIGGER',
          prototypeId: 'liquid-glass-tabs-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-TABS-CONTENT',
          prototypeId: 'liquid-glass-tabs-content',
        },
        indicator: {
          basePrototypeId: 'P-BASE-TABS-INDICATOR',
          prototypeId: 'liquid-glass-tabs-indicator',
        },
      },
    },
    select: {
      baseFamilyId: 'P-BASE-SELECT',
      recipeId: 'demo-liquid-glass-select',
      recipePrototypeIds: [
        'liquid-glass-select-root',
        'liquid-glass-select-trigger',
        'liquid-glass-select-value',
        'liquid-glass-select-content',
        'liquid-glass-select-item',
        'liquid-glass-select-surface',
        'liquid-glass-select-viewport',
        'liquid-glass-select-item-text',
        'liquid-glass-select-group',
        'liquid-glass-select-label',
        'liquid-glass-select-separator',
        'liquid-glass-button',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'liquid-glass-button' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-SELECT', prototypeId: 'liquid-glass-select-root' },
        trigger: {
          basePrototypeId: 'P-BASE-SELECT-TRIGGER',
          prototypeId: 'liquid-glass-select-trigger',
        },
        value: { basePrototypeId: 'P-BASE-SELECT-VALUE', prototypeId: 'liquid-glass-select-value' },
        content: {
          basePrototypeId: 'P-BASE-SELECT-CONTENT',
          prototypeId: 'liquid-glass-select-content',
        },
        item: { basePrototypeId: 'P-BASE-SELECT-ITEM', prototypeId: 'liquid-glass-select-item' },
        surface: {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'liquid-glass-select-surface',
        },
        viewport: {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'liquid-glass-select-viewport',
        },
        itemText: {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'liquid-glass-select-item-text',
        },
        group: {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'liquid-glass-select-group',
        },
        label: {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'liquid-glass-select-label',
        },
        separator: {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'liquid-glass-select-separator',
        },
      },
    },
    field: {
      baseFamilyId: 'P-BASE-FIELD',
      recipeId: 'demo-liquid-glass-field',
      recipePrototypeIds: [
        'liquid-glass-field-root',
        'liquid-glass-field-label',
        'liquid-glass-field-control',
        'liquid-glass-field-description',
        'liquid-glass-field-error',
        'liquid-glass-field-validity',
        'liquid-glass-button',
        'liquid-glass-field-textarea',
        'liquid-glass-field-select-trigger',
        'liquid-glass-field-switch',
        'liquid-glass-select-root',
        'liquid-glass-select-value',
        'liquid-glass-select-content',
        'liquid-glass-select-surface',
        'liquid-glass-select-viewport',
        'liquid-glass-select-group',
        'liquid-glass-select-label',
        'liquid-glass-select-item',
        'liquid-glass-select-item-text',
        'liquid-glass-switch-thumb',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'liquid-glass-button' },

        { basePrototypeId: 'P-BASE-SELECT', prototypeId: 'liquid-glass-select-root' },
        { basePrototypeId: 'P-BASE-SELECT-VALUE', prototypeId: 'liquid-glass-select-value' },
        { basePrototypeId: 'P-BASE-SELECT-CONTENT', prototypeId: 'liquid-glass-select-content' },
        {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'liquid-glass-select-surface',
        },
        {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'liquid-glass-select-viewport',
        },
        {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'liquid-glass-select-group',
        },
        {
          basePrototypeId: 'P-BASE-SELECT-STRUCTURAL-PARTS',
          prototypeId: 'liquid-glass-select-label',
        },
        { basePrototypeId: 'P-BASE-SELECT-ITEM', prototypeId: 'liquid-glass-select-item' },
        {
          basePrototypeId: 'P-BASE-SELECT-ALIGNMENT-PARTS',
          prototypeId: 'liquid-glass-select-item-text',
        },
        { basePrototypeId: 'P-BASE-SWITCH-THUMB', prototypeId: 'liquid-glass-switch-thumb' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-FIELD', prototypeId: 'liquid-glass-field-root' },
        textarea: { basePrototypeId: 'P-BASE-FIELD', prototypeId: 'liquid-glass-field-textarea' },
        selectTrigger: {
          basePrototypeId: 'P-BASE-FIELD',
          prototypeId: 'liquid-glass-field-select-trigger',
        },
        switch: { basePrototypeId: 'P-BASE-FIELD', prototypeId: 'liquid-glass-field-switch' },
        label: { basePrototypeId: 'P-BASE-FIELD-LABEL', prototypeId: 'liquid-glass-field-label' },
        control: {
          basePrototypeId: 'P-BASE-FIELD-CONTROL',
          prototypeId: 'liquid-glass-field-control',
        },
        description: {
          basePrototypeId: 'P-BASE-FIELD-DESCRIPTION',
          prototypeId: 'liquid-glass-field-description',
        },
        error: { basePrototypeId: 'P-BASE-FIELD-ERROR', prototypeId: 'liquid-glass-field-error' },
        validity: {
          basePrototypeId: 'P-BASE-FIELD-VALIDITY',
          prototypeId: 'liquid-glass-field-validity',
        },
      },
    },
    accordion: {
      baseFamilyId: 'P-BASE-ACCORDION',
      recipeId: 'demo-liquid-glass-accordion',
      recipePrototypeIds: [
        'liquid-glass-accordion-root',
        'liquid-glass-accordion-item',
        'liquid-glass-accordion-heading',
        'liquid-glass-accordion-trigger',
        'liquid-glass-accordion-content',
        'liquid-glass-button',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'liquid-glass-button' },
      ],
      parts: {
        root: { basePrototypeId: 'P-BASE-ACCORDION', prototypeId: 'liquid-glass-accordion-root' },
        item: {
          basePrototypeId: 'P-BASE-ACCORDION-ITEM',
          prototypeId: 'liquid-glass-accordion-item',
        },
        heading: {
          basePrototypeId: 'P-BASE-ACCORDION-HEADING',
          prototypeId: 'liquid-glass-accordion-heading',
        },
        trigger: {
          basePrototypeId: 'P-BASE-ACCORDION-TRIGGER',
          prototypeId: 'liquid-glass-accordion-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-ACCORDION-CONTENT',
          prototypeId: 'liquid-glass-accordion-content',
        },
      },
    },
    collapsible: {
      baseFamilyId: 'P-BASE-COLLAPSIBLE',
      recipeId: 'demo-liquid-glass-collapsible',
      recipePrototypeIds: [
        'liquid-glass-collapsible-root',
        'liquid-glass-collapsible-trigger',
        'liquid-glass-collapsible-content',
        'liquid-glass-button',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'liquid-glass-button' },
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE',
          prototypeId: 'liquid-glass-collapsible-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE-TRIGGER',
          prototypeId: 'liquid-glass-collapsible-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-COLLAPSIBLE-CONTENT',
          prototypeId: 'liquid-glass-collapsible-content',
        },
      },
    },
    'dropdown-menu': {
      baseFamilyId: 'P-BASE-DROPDOWN-MENU',
      recipeId: 'demo-liquid-glass-dropdown-menu',
      recipePrototypeIds: [
        'liquid-glass-dropdown-root',
        'liquid-glass-dropdown-trigger',
        'liquid-glass-dropdown-content',
        'liquid-glass-dropdown-item',
        'liquid-glass-dropdown-group',
        'liquid-glass-dropdown-label',
        'liquid-glass-dropdown-separator',
        'liquid-glass-dropdown-shortcut',
      ],
      parts: {
        root: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU',
          prototypeId: 'liquid-glass-dropdown-root',
        },
        trigger: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-TRIGGER',
          prototypeId: 'liquid-glass-dropdown-trigger',
        },
        content: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-CONTENT',
          prototypeId: 'liquid-glass-dropdown-content',
        },
        item: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-ITEM',
          prototypeId: 'liquid-glass-dropdown-item',
        },
        group: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-GROUP',
          prototypeId: 'liquid-glass-dropdown-group',
        },
        label: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-LABEL',
          prototypeId: 'liquid-glass-dropdown-label',
        },
        separator: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-SEPARATOR',
          prototypeId: 'liquid-glass-dropdown-separator',
        },
        shortcut: {
          basePrototypeId: 'P-BASE-DROPDOWN-MENU-SHORTCUT',
          prototypeId: 'liquid-glass-dropdown-shortcut',
        },
      },
    },
    label: {
      baseFamilyId: 'P-BASE-LABEL',
      recipeId: 'demo-liquid-glass-label',
      recipePrototypeIds: [
        'liquid-glass-label-root',
        'liquid-glass-checkbox-root',
        'liquid-glass-switch-root',
        'liquid-glass-radio-group-root',
        'liquid-glass-radio-group-item',
        'liquid-glass-input-root',
        'liquid-glass-textarea-root',
        'liquid-glass-checkbox-indicator',
        'liquid-glass-switch-thumb',
        'liquid-glass-radio-group-indicator',
      ],
      auxiliaryPrototypes: [
        { basePrototypeId: 'P-BASE-CHECKBOX', prototypeId: 'liquid-glass-checkbox-root' },
        { basePrototypeId: 'P-BASE-SWITCH', prototypeId: 'liquid-glass-switch-root' },
        { basePrototypeId: 'P-BASE-RADIO-GROUP', prototypeId: 'liquid-glass-radio-group-root' },
        {
          basePrototypeId: 'P-BASE-RADIO-GROUP-ITEM',
          prototypeId: 'liquid-glass-radio-group-item',
        },
        { basePrototypeId: 'P-BASE-INPUT', prototypeId: 'liquid-glass-input-root' },
        { basePrototypeId: 'P-BASE-TEXTAREA', prototypeId: 'liquid-glass-textarea-root' },

        {
          basePrototypeId: 'P-BASE-CHECKBOX-INDICATOR',
          prototypeId: 'liquid-glass-checkbox-indicator',
        },
        { basePrototypeId: 'P-BASE-SWITCH-THUMB', prototypeId: 'liquid-glass-switch-thumb' },
        {
          basePrototypeId: 'P-BASE-RADIO-GROUP-INDICATOR',
          prototypeId: 'liquid-glass-radio-group-indicator',
        },
      ],
      parts: { root: { basePrototypeId: 'P-BASE-LABEL', prototypeId: 'liquid-glass-label-root' } },
    },
    button: {
      baseFamilyId: 'P-BASE-BUTTON',
      recipeId: 'demo-liquid-glass-button',
      recipePrototypeIds: ['liquid-glass-button'],
      parts: { root: { basePrototypeId: 'P-BASE-BUTTON', prototypeId: 'liquid-glass-button' } },
    },
    toggle: {
      baseFamilyId: 'P-BASE-TOGGLE',
      recipeId: 'demo-liquid-glass-toggle',
      recipePrototypeIds: ['liquid-glass-toggle'],
      parts: { root: { basePrototypeId: 'P-BASE-TOGGLE', prototypeId: 'liquid-glass-toggle' } },
    },
  },
} as const satisfies ProjectionFamilyManifest;

export const PROJECTION_FAMILY_MANIFESTS = Object.freeze({
  shadcn: SHADCN_MANIFEST,
  brutalist: BRUTALIST_MANIFEST,
  'duostrap': DUOSTRAP_MANIFEST,
  'liquid-glass': LIQUID_GLASS_MANIFEST,
}) satisfies ProjectionFamilyManifestRegistry;

const hasOwn = (value: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

function assertExactKeys(
  actual: Readonly<Record<string, unknown>>,
  expected: readonly string[],
  context: string
): void {
  for (const key of expected) {
    if (!hasOwn(actual, key)) {
      throw new Error(`[PrototypePreviewer] ${context} is missing required ${key}.`);
    }
  }

  for (const key of Object.keys(actual)) {
    if (!expected.includes(key)) {
      throw new Error(`[PrototypePreviewer] ${context} declares unsupported ${key}.`);
    }
  }
}

function canonicalManifest(projectionFamilyId: string): ProjectionFamilyManifest {
  const manifest = (PROJECTION_FAMILY_MANIFESTS as ProjectionFamilyManifestRegistry)[
    projectionFamilyId
  ];
  if (!manifest) {
    throw new Error(
      `[PrototypePreviewer] unknown projection family "${projectionFamilyId}"; no name inference or cross-family fallback is allowed.`
    );
  }
  return manifest;
}

export function validateProjectionFamilyManifest(manifest: ProjectionFamilyManifest): void {
  const projectionFamilyId = manifest?.projectionFamilyId;
  const canonical = canonicalManifest(projectionFamilyId);

  if (manifest.themeArtifactId !== canonical.themeArtifactId) {
    throw new Error(
      `[PrototypePreviewer] projection family ${projectionFamilyId} has an invalid or missing theme artifact.`
    );
  }
  if (manifest.themeInputId !== canonical.themeInputId) {
    throw new Error(
      `[PrototypePreviewer] projection family ${projectionFamilyId} has an invalid or missing theme input.`
    );
  }

  const canonicalFamilies = canonical.families as Readonly<
    Record<string, ProjectionComponentFamilyManifest>
  >;
  assertExactKeys(
    manifest.families,
    Object.keys(canonicalFamilies),
    `projection family ${projectionFamilyId}`
  );

  for (const familyId of Object.keys(canonicalFamilies)) {
    const family = manifest.families[familyId];
    const expectedFamily = canonicalFamilies[familyId];
    if (!family || !expectedFamily) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} is missing family ${familyId}.`
      );
    }
    if (family.baseFamilyId !== expectedFamily.baseFamilyId) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has an invalid Base lineage.`
      );
    }
    if (family.recipeId !== expectedFamily.recipeId) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has an invalid recipe.`
      );
    }
    if (!Array.isArray(family.recipePrototypeIds)) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has an invalid recipe Prototype set.`
      );
    }
    const actualRecipePrototypeIds = [...family.recipePrototypeIds];
    const expectedRecipePrototypeIds = [...expectedFamily.recipePrototypeIds];
    if (
      new Set(actualRecipePrototypeIds).size !== actualRecipePrototypeIds.length ||
      actualRecipePrototypeIds.length !== expectedRecipePrototypeIds.length ||
      expectedRecipePrototypeIds.some(
        (prototypeId) => !actualRecipePrototypeIds.includes(prototypeId)
      )
    ) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has an invalid recipe Prototype set.`
      );
    }

    const commonPartIds = REQUIRED_PART_IDS[familyId as ProjectionComponentId];
    const requiredPartIds = commonPartIds && [
      ...commonPartIds,
      ...(projectionFamilyId !== 'brutalist' && familyId === 'select'
        ? ['surface', 'viewport', 'itemText', 'group', 'label', 'separator']
        : []),
      ...(projectionFamilyId !== 'brutalist' && familyId === 'tabs' ? ['indicator'] : []),
      ...(projectionFamilyId !== 'brutalist' && familyId === 'field'
        ? ['textarea', 'selectTrigger', 'switch']
        : []),
    ];
    if (!requiredPartIds) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has no declared part contract.`
      );
    }
    assertExactKeys(
      family.parts,
      requiredPartIds,
      `projection family ${projectionFamilyId} family ${familyId}`
    );

    for (const partId of requiredPartIds) {
      const part = family.parts[partId];
      const expectedPart = expectedFamily.parts[partId];
      if (!part || !expectedPart) {
        throw new Error(
          `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} is missing part ${partId}.`
        );
      }
      if (
        part.basePrototypeId !== expectedPart.basePrototypeId ||
        part.prototypeId !== expectedPart.prototypeId
      ) {
        throw new Error(
          `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} part ${partId} does not match its explicit Prototype identity.`
        );
      }
    }
    const auxiliaryPrototypes = family.auxiliaryPrototypes ?? [];
    const expectedAuxiliaryPrototypes = expectedFamily.auxiliaryPrototypes ?? [];
    const partPrototypeIds = new Set(Object.values(family.parts).map((part) => part.prototypeId));
    if (
      !Array.isArray(auxiliaryPrototypes) ||
      new Set(auxiliaryPrototypes.map((prototype) => prototype.prototypeId)).size !==
        auxiliaryPrototypes.length ||
      auxiliaryPrototypes.some(
        (prototype) =>
          !prototype ||
          typeof prototype !== 'object' ||
          typeof prototype.prototypeId !== 'string' ||
          !hasOwn(prototype, 'basePrototypeId') ||
          (prototype.basePrototypeId !== null && typeof prototype.basePrototypeId !== 'string') ||
          partPrototypeIds.has(prototype.prototypeId)
      ) ||
      auxiliaryPrototypes.length !== expectedAuxiliaryPrototypes.length ||
      expectedAuxiliaryPrototypes.some(
        (expected, index) =>
          auxiliaryPrototypes[index]?.prototypeId !== expected.prototypeId ||
          auxiliaryPrototypes[index]?.basePrototypeId !== expected.basePrototypeId
      )
    ) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has invalid auxiliary Prototype lineage.`
      );
    }
    const classifiedPrototypeIds = new Set([
      ...partPrototypeIds,
      ...auxiliaryPrototypes.map((prototype) => prototype.prototypeId),
    ]);
    if (
      classifiedPrototypeIds.size !== actualRecipePrototypeIds.length ||
      actualRecipePrototypeIds.some((prototypeId) => !classifiedPrototypeIds.has(prototypeId))
    ) {
      throw new Error(
        `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has invalid auxiliary Prototype lineage.`
      );
    }
  }
}

export function resolveProjectionPart(
  projectionFamilyId: string,
  familyId: string,
  partId: string,
  registry: ProjectionFamilyManifestRegistry = PROJECTION_FAMILY_MANIFESTS
): ProjectionPartManifest {
  const manifest = registry[projectionFamilyId];
  if (!manifest) {
    throw new Error(
      `[PrototypePreviewer] unknown projection family "${projectionFamilyId}"; no name inference or cross-family fallback is allowed.`
    );
  }
  validateProjectionFamilyManifest(manifest);

  const family = manifest.families[familyId];
  if (!family) {
    throw new Error(
      `[PrototypePreviewer] projection family ${projectionFamilyId} has no family ${familyId}; cross-family fallback is forbidden.`
    );
  }
  const part = family.parts[partId];
  if (!part) {
    throw new Error(
      `[PrototypePreviewer] projection family ${projectionFamilyId} family ${familyId} has no part ${partId}; cross-family fallback is forbidden.`
    );
  }
  return part;
}

export type ProjectionRecipeResolution = Readonly<{
  projectionFamilyId: string;
  familyId: ProjectionComponentId;
}>;

/** Try only exact manifest recipe IDs; names and prefixes carry no meaning. */
export function tryResolveProjectionRecipe(
  recipeId: string,
  registry: ProjectionFamilyManifestRegistry = PROJECTION_FAMILY_MANIFESTS
): ProjectionRecipeResolution | null {
  let match: ProjectionRecipeResolution | undefined;

  for (const [projectionFamilyId, manifest] of Object.entries(registry)) {
    validateProjectionFamilyManifest(manifest);
    for (const [familyId, family] of Object.entries(manifest.families)) {
      if (family.recipeId !== recipeId) continue;
      if (match) {
        throw new Error(`[PrototypePreviewer] projection recipe "${recipeId}" is ambiguous.`);
      }
      match = { projectionFamilyId, familyId: familyId as ProjectionComponentId };
    }
  }

  return match ?? null;
}

/** Resolve only exact manifest recipe IDs; names and prefixes carry no meaning. */
export function resolveProjectionRecipe(
  recipeId: string,
  registry: ProjectionFamilyManifestRegistry = PROJECTION_FAMILY_MANIFESTS
): ProjectionRecipeResolution {
  const match = tryResolveProjectionRecipe(recipeId, registry);

  if (!match) {
    throw new Error(
      `[PrototypePreviewer] unknown projection recipe "${recipeId}"; name inference is forbidden.`
    );
  }
  return match;
}

/** Complete public Select composition where the family declares it. */
export type ProjectionSelectParts = Readonly<
  Record<'root' | 'trigger' | 'value' | 'content' | 'item', string> &
    Partial<Record<'surface' | 'viewport' | 'itemText' | 'group' | 'label' | 'separator', string>>
>;

export function resolveProjectionSelectParts(family: ProjectionFamilyId): ProjectionSelectParts {
  const partIds = [
    'root',
    'trigger',
    'value',
    'content',
    'item',
    ...(family !== 'brutalist'
      ? ['surface', 'viewport', 'itemText', 'group', 'label', 'separator']
      : []),
  ];
  return Object.fromEntries(
    partIds.map((id) => [id, resolveProjectionPart(family, 'select', id).prototypeId])
  ) as ProjectionSelectParts;
}
