import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const DRAWER_FAMILY = createAnatomyFamily('base-drawer', {
  roles: {
    root: { actions: { requestFromCommand: ['boolean', 'string', 'string'] } },
    trigger: {},
    mask: {},
    content: { actions: { requestSnapPoint: ['number', 'string'] } },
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

export type DrawerOpenFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type DrawerContextValue = {
  rootId: string;
  open: boolean;
  contentAdmitted: boolean;
  openFocusReason: DrawerOpenFocusReason | null;
  returnFocusReason: DrawerOpenFocusReason | null;
  controlled: boolean;
  disabled: boolean;
  alert: boolean;
  a11yLabel: string;
  requestedOpen: boolean;
  requestReason: string | null;
  requestFocusReason: DrawerOpenFocusReason | null;
  requestVersion: number;
};

export type DrawerContentContextValue = {
  extentMode: 'intrinsic' | 'fraction';
  extentValid: boolean;
  contactRevision: number;
  side: 'top' | 'right' | 'bottom' | 'left';
  open: boolean;
  disabled: boolean;
  snapPoint: number;
  snapPoints: number[];
  dismissible: boolean;
};

export const DRAWER_CONTEXT = createContextKey<DrawerContextValue>('base-drawer');
export const DRAWER_CONTENT_CONTEXT =
  createContextKey<DrawerContentContextValue>('base-drawer-content');
