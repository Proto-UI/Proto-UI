import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export type TabsOrientation = 'horizontal' | 'vertical';
export type TabsActivationMode = 'automatic' | 'manual';

/** Which side the first tab of a row is on. */
export type TabsDirection = 'ltr' | 'rtl';

/** The mark of the selected tab in a hand. `place` is the trigger it is at, in parts of one. */
export type TabsHold = {
  /** Whether a hand can take the mark along at all. */
  draggable: boolean;
  held: boolean;
  dragging: boolean;
  place: number;
  /** The value of the trigger nearest to it, and '' while no hand holds it. */
  over: string;
  direction: TabsDirection;
};

export type TabsContextValue = {
  value: string;
  activeValue: string;
  orientation: TabsOrientation;
  activationMode: TabsActivationMode;
  controlled: boolean;
  /** Counts how often a trigger changed its value. The order of the parts does not tell that. */
  relabelled: number;
};

export const TABS_FAMILY = createAnatomyFamily('base-tabs', {
  roles: {
    root: {
      states: {
        value: 'string',
        activeValue: 'string',
        orientation: 'string',
        activationMode: 'string',
      },
      actions: {
        requestValue: ['string'],
        setActiveValue: ['string'],
        validateSelection: [],
        relabel: [],
      },
    },
    list: { actions: { take: ['string'], letGo: [] } },
    trigger: {
      states: {
        value: 'string',
        disabled: 'boolean',
        selected: 'boolean',
        focused: 'boolean',
      },
      focusSelf: true,
      actions: { activate: [] },
    },
    content: { states: { value: 'string', current: 'boolean', hidden: 'boolean' } },
    indicator: { states: { value: 'string', activeValue: 'string', orientation: 'string' } },
  },
  cardinality: {
    root: { min: 1, max: 1 },
    list: { min: 0, max: 1 },
    trigger: { min: 0, max: 100 },
    content: { min: 0, max: 100 },
    indicator: { min: 0, max: '*' },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'list' },
    { kind: 'contains', parent: 'list', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'root', child: 'indicator' },
  ],
});

export type TabsFamily = typeof TABS_FAMILY extends AnatomyFamily<infer R> ? R : never;
export const TABS_AUTHORING_CONTEXT = createContextKey<TabsContextValue>('base-tabs');
export const TABS_HOLD_CONTEXT = createContextKey<TabsHold>('base-tabs-hold');
export const TABS_CONTEXT = TABS_AUTHORING_CONTEXT;
