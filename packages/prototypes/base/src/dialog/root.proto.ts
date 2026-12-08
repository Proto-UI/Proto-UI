import { defineAsHook, definePrototype, type DefHandle } from '@proto.ui/core';
import { useOpenState } from '../tools';
import {
  createDialogRootId,
  DIALOG_CONTEXT,
  DIALOG_FAMILY,
  requestDialogOpen,
  type DialogContextValue,
} from './shared';
import type { DialogRootAsHookContract, DialogRootExposes, DialogRootProps } from './types';

function sameContext(a: DialogContextValue, b: DialogContextValue): boolean {
  return (
    a.rootId === b.rootId &&
    a.open === b.open &&
    a.openFocusReason === b.openFocusReason &&
    a.returnFocusReason === b.returnFocusReason &&
    a.controlled === b.controlled &&
    a.disabled === b.disabled &&
    a.alert === b.alert &&
    a.a11yLabel === b.a11yLabel &&
    a.requestedOpen === b.requestedOpen &&
    a.requestReason === b.requestReason &&
    a.requestFocusReason === b.requestFocusReason &&
    a.requestVersion === b.requestVersion
  );
}

function setupDialogRoot(def: DefHandle<DialogRootProps, DialogRootExposes>): void {
  // P-BASE-DIALOG-ROLE-MODAL-WINDOW, P-BASE-DIALOG-ROOT-OWNER
  def.anatomy.claim(DIALOG_FAMILY, { role: 'root' });
  const rootId = createDialogRootId();

  // P-BASE-DIALOG-PROPS
  def.props.define({
    open: { type: 'boolean', empty: 'fallback' },
    defaultOpen: { type: 'boolean', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    alert: { type: 'boolean', empty: 'fallback' },
    a11yLabel: { type: 'string', empty: 'fallback' },
  });
  def.props.setDefaults({
    defaultOpen: false,
    disabled: false,
    alert: false,
    a11yLabel: '',
  });

  // P-BASE-DIALOG-CONTEXT
  def.context.provide(DIALOG_CONTEXT, {
    rootId,
    open: false,
    openFocusReason: null,
    returnFocusReason: null,
    controlled: false,
    disabled: false,
    alert: false,
    a11yLabel: '',
    requestedOpen: false,
    requestReason: null,
    requestFocusReason: null,
    requestVersion: 0,
  });

  // P-BASE-DIALOG-OPEN-EXPOSE, P-BASE-DIALOG-CONTROLLED-OWNER
  const openState = useOpenState({
    exposeOpenMethodKey: 'openDialog',
    requestOpen(run, nextOpen, reason) {
      const ctx = run.context.read(DIALOG_CONTEXT);
      if (ctx.disabled) return;
      requestDialogOpen(run, nextOpen, reason, 'programmatic');
    },
  });
  const open = openState.getState?.('open');
  // P-BASE-DIALOG-OPEN-CHANGE
  def.expose.event('openChange', { payload: 'json' });

  let lastRequestVersion = 0;
  let consumedFocusVersion = 0;

  const syncContext = (run: any) => {
    // P-BASE-DIALOG-CONTEXT
    const current: DialogContextValue = run.context.read(DIALOG_CONTEXT);
    const props = run.props.get();
    const controlled = run.props.isProvided('open');
    const nextOpen =
      !controlled && current.requestVersion > lastRequestVersion
        ? current.open
        : (open?.get() ?? false);
    let openFocusReason = current.openFocusReason;
    let returnFocusReason = current.returnFocusReason;
    if (current.open !== nextOpen) {
      if (current.requestVersion > consumedFocusVersion && current.requestedOpen === nextOpen) {
        consumedFocusVersion = current.requestVersion;
      } else {
        openFocusReason = null;
        returnFocusReason = null;
      }
    }
    const next: DialogContextValue = {
      ...current,
      open: nextOpen,
      openFocusReason,
      returnFocusReason,
      controlled,
      disabled: !!props.disabled,
      alert: !!props.alert,
      a11yLabel: props.a11yLabel ?? '',
    };
    if (sameContext(current, next)) return;
    run.context.update(DIALOG_CONTEXT, next);
  };

  def.context.subscribe(DIALOG_CONTEXT, (run, next) => {
    // P-BASE-DIALOG-OPEN-CHANGE, P-BASE-DIALOG-CONTROLLED-OWNER
    const current = run.context.read(DIALOG_CONTEXT);
    if (next.requestVersion > lastRequestVersion) {
      lastRequestVersion = next.requestVersion;
      if (!current.controlled) {
        consumedFocusVersion = current.requestVersion;
        open?.set(current.open, 'reason: dialog open request => uncontrolled sync');
      }
      run.expose.emit('openChange', {
        open: next.requestedOpen,
        reason: next.requestReason,
        focusReason: next.requestFocusReason,
      });
      return;
    }
    if (!current.controlled) {
      open?.set(current.open, 'reason: dialog context sync => open');
    }
  });

  def.lifecycle.onCreated(syncContext);

  def.props.watch(['open', 'disabled', 'alert', 'a11yLabel'], syncContext);

  open?.watch((run, event) => {
    if (event.type !== 'next') return;
    syncContext(run);
  });
}

/*
 * P-BASE-DIALOG-PROTOCOL-INDEPENDENCE: Root consumes a protocol-neutral useOpenState helper,
 * not another Base prototype-specific authored asHook.
 */

// P-BASE-DIALOG-AUTHORING-ENTRIES
export const asDialogRoot = defineAsHook<
  DialogRootProps,
  DialogRootExposes,
  DialogRootAsHookContract
>({
  name: 'as-dialog-root',
  setup: setupDialogRoot,
});

const dialogRoot = definePrototype({
  name: 'base-dialog-root',
  setup(def) {
    setupDialogRoot(def);
  },
});

export default dialogRoot;
