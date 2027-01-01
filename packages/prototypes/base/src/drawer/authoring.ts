import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';
import type { OverlayFocusReason } from '../behaviors/overlay-root';
import type { DrawerSide } from './types';

export const DRAWER_FAMILY = createAnatomyFamily('base-drawer', {
  roles: {
    // `request`: open, reason and focus reason. `admit`: the id of Content and whether it can be shown.
    // `dismiss`: the reason of a pointer. The answer comes after the owner has heard it.
    root: {
      actions: { request: ['boolean', 'string', 'string'], admit: ['string', 'boolean'] },
      requests: { dismiss: { params: ['string'], result: 'boolean' } },
    },
    trigger: {},
    mask: {},
    content: {
      actions: {
        // Content belongs to another Root now.
        adopt: [],
        // Phase, total way in sizes of the panel, its speed, and the share where it was caught.
        drag: ['string', 'number', 'number', 'number'],
        snapTo: ['number', 'string'],
      },
    },
    title: {},
    description: {},
    header: {},
    footer: {},
    close: {},
    handle: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 100 },
    mask: { min: 0, max: 1 },
    content: { min: 0, max: 1 },
    title: { min: 0, max: 1 },
    description: { min: 0, max: 1 },
    header: { min: 0, max: 1 },
    footer: { min: 0, max: 1 },
    close: { min: 0, max: 100 },
    handle: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'mask' },
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'content', child: 'title' },
    { kind: 'contains', parent: 'content', child: 'description' },
    { kind: 'contains', parent: 'content', child: 'header' },
    { kind: 'contains', parent: 'content', child: 'footer' },
    { kind: 'contains', parent: 'content', child: 'close' },
    { kind: 'contains', parent: 'content', child: 'handle' },
  ],
});

export type DrawerFamily = typeof DRAWER_FAMILY extends AnatomyFamily<infer R> ? R : never;

/** What the parts read of the Drawer. */
export type DrawerContextValue = {
  open: boolean;
  /** A Content is there whose extent can be laid out. Without it nothing covers the page. */
  contentAdmitted: boolean;
  disabled: boolean;
  a11yLabel: string;
  requestReason: string;
  /** What moved the focus with the last request. */
  focusReason: OverlayFocusReason;
};

export const DRAWER_CONTEXT = createContextKey<DrawerContextValue>('base-drawer');

/** The edge that the nearest Content lies on. Root gives '', so that no Content of an outer Drawer is read. */
export const DRAWER_SIDE_CONTEXT = createContextKey<{ side: DrawerSide | '' }>('base-drawer-side');

/** What Handle reads of the panel that it moves. */
export type DrawerContentContextValue = {
  side: DrawerSide;
  intrinsic: boolean;
  /** The hand can move the panel. */
  movable: boolean;
  dismissible: boolean;
  snapPoint: number;
  points: readonly number[];
  /** A new value ends the gesture that is going on. */
  epoch: number;
};

export const DRAWER_CONTENT_CONTEXT =
  createContextKey<DrawerContentContextValue>('base-drawer-content');
