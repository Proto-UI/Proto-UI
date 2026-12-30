import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export type SelectAuthoringContextValue = {
  open: boolean;
  value: string;
  textValue: string;
  disabled: boolean;
};

const SELECT_FAMILY_SPEC = {
  roles: {
    root: {
      requests: { commit: { params: ['string'], result: 'boolean' } },
      states: {
        open: 'boolean',
        value: 'string',
        textValue: 'string',
        disabled: 'boolean',
        readOnly: 'boolean',
        closeOnSelect: 'boolean',
        activeValue: 'string',
        pendingOpen: 'boolean',
        rootId: 'string',
        count: 'number',
      },
      actions: {
        __reportPlacement: ["boolean"],
        __requestOpen: ['boolean', 'string', 'string', 'string'],
        __requestValue: ['string', 'string', 'string'],
        __setCommitReason: ['string'],
        __refreshSelectedText: [],
        __setActiveValue: ['string', 'boolean'],
        __clearActiveValue: ['string'],
        __recordFocusHandoff: [],
        __retireFocusHandoff: ['number', 'string', 'boolean', 'string'],
        __pointerMove: ['string'],
        __flushEvents: ['string', 'number', 'number', 'boolean', 'string', 'number'],
        __afterValueEvent: ['number', 'number', 'boolean', 'string', 'number'],
      },
    },
    trigger: {
      states: {
        disabled: 'boolean',
        hovered: 'boolean',
        pressed: 'boolean',
        focused: 'boolean',
        focusVisible: 'boolean',
        covered: "boolean",
        placeholder: 'boolean',
        expanded: 'boolean',
        selectFieldDisabled: 'boolean',
        selectFieldReadOnly: 'boolean',
      },
      actions: {
        __fieldSelectChange: [],
        __applyFieldPolicy: ['boolean', 'boolean'],
      },
      focusSelf: true,
    },
    value: {},
    content: {
      actions: { __cancelPendingEntry: [] },
    },
    surface: {},
    viewport: {},
    'item-text': {},
    group: {},
    label: {},
    separator: {},
    item: {
      states: {
        value: 'string',
        textValue: 'string',
        disabled: 'boolean',
        hovered: 'boolean',
        pressed: 'boolean',
        focused: 'boolean',
        focusVisible: 'boolean',
        active: 'boolean',
        selected: 'boolean',
        liveValue: 'string',
        liveTextValue: 'string',
        liveDisabled: 'boolean',
        effectiveValue: 'string',
        effectiveTextValue: 'string',
        effectiveDisabled: 'boolean',
        snapshotEntry: 'string',
        alignmentEntry: 'string',
        textCount: 'number',
        collectionIndex: 'number',
        collectionTotal: 'number',
        collectionFirst: 'boolean',
        collectionLast: 'boolean',
      },
      focusSelf: true,
    },
  },
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 1 },
    value: { min: 0, max: 1 },
    content: { min: 0, max: 1 },
    surface: { min: 0, max: 1 },
    viewport: { min: 0, max: 1 },
    'item-text': { min: 0, max: '*' },
    group: { min: 0, max: 100 },
    label: { min: 0, max: 100 },
    separator: { min: 0, max: 100 },
    item: { min: 0, max: '*' },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'value' },
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'content', child: 'item' },
    { kind: 'contains', parent: 'content', child: 'surface' },
    { kind: 'contains', parent: 'surface', child: 'viewport' },
    { kind: 'contains', parent: 'item', child: 'item-text' },
    { kind: 'contains', parent: 'content', child: 'group' },
    { kind: 'contains', parent: 'group', child: 'label' },
    { kind: 'contains', parent: 'content', child: 'separator' },
  ],
  profiles: {
    'item-aligned': {
      roles: {
        trigger: { cardinality: { min: 1 } },
        value: { cardinality: { min: 1 } },
        content: { cardinality: { min: 1 } },
        surface: { cardinality: { min: 1 } },
        viewport: { cardinality: { min: 1 } },
      },
      relations: [
        { kind: 'contains', parent: 'trigger', child: 'value' },
        { kind: 'contains', parent: 'viewport', child: 'item' },
      ],
    },
  },
} as const;

export const SELECT_FAMILY = createAnatomyFamily('base-select', SELECT_FAMILY_SPEC);

export type SelectFamily = typeof SELECT_FAMILY extends AnatomyFamily<infer R> ? R : never;

/** Naming scopes only: Group owns the relation; SelectRoot is an isolation barrier. */
export const SELECT_GROUP_FAMILY = createAnatomyFamily('base-select-group-scope', {
  roles: {
    root: {},
    label: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    label: { min: 0, max: 1 },
  },
  relations: [{ kind: 'contains', parent: 'root', child: 'label' }],
});

export type SelectGroupFamily =
  typeof SELECT_GROUP_FAMILY extends AnatomyFamily<infer R> ? R : never;

export const SELECT_AUTHORING_CONTEXT =
  createContextKey<SelectAuthoringContextValue>('base-select-authoring');
