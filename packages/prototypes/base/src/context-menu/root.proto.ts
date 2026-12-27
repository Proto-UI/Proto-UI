import {
  defineAsHook,
  definePrototype,
  type DefHandle,
  type InputOriginAnchor,
} from '@proto.ui/core';
import { asCollection } from '@proto.ui/hooks';
import { useOpenState } from '../tools';
import {
  createContextMenuRootId,
  CONTEXT_MENU_CONTEXT,
  CONTEXT_MENU_FAMILY,
  type ContextMenuContextValue,
  type ContextMenuOpenRequest,
} from './shared';
import type {
  ContextMenuRootAsHookContract,
  ContextMenuRootExposes,
  ContextMenuRootProps,
} from './types';

function sameContext(a: ContextMenuContextValue, b: ContextMenuContextValue): boolean {
  return Object.keys(a).every(
    (key) => a[key as keyof ContextMenuContextValue] === b[key as keyof ContextMenuContextValue]
  );
}

function setupContextMenuRoot(def: DefHandle<ContextMenuRootProps, ContextMenuRootExposes>): void {
  def.anatomy.claim(CONTEXT_MENU_FAMILY, { role: 'root' });
  const collection = asCollection();
  collection.configure({ family: CONTEXT_MENU_FAMILY });

  def.props.define({
    open: { type: 'boolean', empty: 'fallback' },
    defaultOpen: { type: 'boolean', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    closeOnItemCommit: { type: 'boolean', empty: 'fallback' },
    openEntry: { type: 'string', empty: 'fallback' },
    openEntryValue: { type: 'string', empty: 'fallback' },
  });
  def.props.setDefaults({
    defaultOpen: false,
    disabled: false,
    closeOnItemCommit: true,
    openEntry: 'active-or-first',
    openEntryValue: '',
  });

  const initialContext: ContextMenuContextValue = {
    rootId: '',
    inputAnchorVersion: 0,
    open: false,
    controlled: false,
    disabled: false,
    activeValue: '',
    closeOnItemCommit: true,
    openEntry: 'active-or-first',
    openEntryValue: '',
    requestReason: null,
    requestFocusReason: null,
    requestEntry: null,
  };

  def.context.provide(CONTEXT_MENU_CONTEXT, initialContext);

  let submitRequest = (_run: any, _request: ContextMenuOpenRequest): boolean => false;
  const openState = useOpenState({
    exposeOpenMethodKey: 'openContextMenu',
    requestOpen(run, nextOpen, reason) {
      submitRequest(run, {
        open: nextOpen,
        reason,
        focusReason: 'programmatic',
      });
    },
  });
  const open = openState.getState?.('open');
  def.expose.event('openChange', { payload: 'json' });

  let snapshot = initialContext;
  let published = initialContext;
  let currentRun: any = null;
  let viewEpoch = 0;
  let requestSequence = 0;
  let inputAnchor: InputOriginAnchor | null = null;
  const replaceInputAnchor = (next: InputOriginAnchor | null) => {
    if (inputAnchor === next) return;
    inputAnchor = next;
    snapshot = { ...snapshot, inputAnchorVersion: snapshot.inputAnchorVersion + 1 };
  };
  // Host-owned associations are not JSON context facts. Only their version is published.
  def.expose.method('__getInputAnchor', () => inputAnchor);

  const syncContext = (run: any) => {
    const next = { ...snapshot, open: open?.get() ?? false };
    snapshot = next;
    if (sameContext(published, next)) return;
    published = next;
    run.context.update(CONTEXT_MENU_CONTEXT, next);
  };

  def.context.subscribe(CONTEXT_MENU_CONTEXT, (run, next) => {
    snapshot = next;
    published = next;
  });

  submitRequest = (run, request) => {
    if (!currentRun || currentRun !== run || snapshot.disabled) return false;
    const epoch = viewEpoch;
    const sequence = ++requestSequence;
    if (request.open) replaceInputAnchor(request.inputAnchor ?? null);
    else if (!snapshot.controlled) replaceInputAnchor(null);
    snapshot = {
      ...snapshot,
      activeValue: request.open || snapshot.controlled ? snapshot.activeValue : '',
      requestReason: request.reason,
      requestFocusReason: request.focusReason,
      requestEntry: request.open ? (request.entry ?? null) : null,
    };
    if (!snapshot.controlled) {
      open?.set(request.open, 'reason: contextMenu root accepted request');
    }
    if (currentRun !== run || viewEpoch !== epoch || requestSequence !== sequence) return true;
    syncContext(run);
    if (currentRun !== run || viewEpoch !== epoch || requestSequence !== sequence) return true;
    run.expose.emit('openChange', {
      open: request.open,
      reason: request.reason,
      focusReason: request.focusReason,
    });
    return true;
  };

  def.expose.method('requestOpen', (request) => {
    if (!currentRun) return false;
    return submitRequest(currentRun, request);
  });

  def.lifecycle.onCreated((run) => {
    currentRun = run;
    const props = run.props.get();
    snapshot = {
      ...snapshot,
      rootId: createContextMenuRootId(),
      controlled: run.props.isProvided('open'),
      disabled: !!props.disabled,
      closeOnItemCommit: props.closeOnItemCommit !== false,
      openEntry: (props.openEntry as ContextMenuRootProps['openEntry']) ?? 'active-or-first',
      openEntryValue: props.openEntryValue ?? '',
    };
    syncContext(run);
  });

  def.lifecycle.onMounted((run) => {
    currentRun = run;
  });

  def.lifecycle.onUnmounted(() => {
    viewEpoch++;
    requestSequence++;
    currentRun = null;
    inputAnchor = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    viewEpoch++;
    requestSequence++;
    currentRun = null;
  });

  def.props.watch(
    ['open', 'disabled', 'closeOnItemCommit', 'openEntry', 'openEntryValue'],
    (run, next) => {
      if (next.disabled) replaceInputAnchor(null);
      snapshot = {
        ...snapshot,
        controlled: run.props.isProvided('open'),
        disabled: !!next.disabled,
        closeOnItemCommit: next.closeOnItemCommit !== false,
        openEntry: (next.openEntry as ContextMenuRootProps['openEntry']) ?? 'active-or-first',
        openEntryValue: next.openEntryValue ?? '',
      };
      syncContext(run);
    }
  );

  open?.watch((run, event) => {
    if (event.type !== 'next') return;
    if (!event.next) {
      replaceInputAnchor(null);
      snapshot = { ...snapshot, activeValue: '', requestEntry: null };
    }
    syncContext(run);
  });
}

export const asContextMenuRoot = defineAsHook<
  ContextMenuRootProps,
  ContextMenuRootExposes,
  ContextMenuRootAsHookContract
>({
  name: 'as-context-menu-root',
  setup: setupContextMenuRoot,
});

const contextMenuRoot = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-context-menu-root',
  setup: setupContextMenuRoot,
});

export default contextMenuRoot;
