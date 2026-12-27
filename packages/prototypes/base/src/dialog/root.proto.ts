import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import {
  createDialogRootId,
  DIALOG_CONTEXT,
  DIALOG_FAMILY,
  requestDialogOpen,
  type DialogContextValue,
  type DialogOpenFocusReason,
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
  const open = def.state.bool('open', false);
  let current: RunHandle<DialogRootProps> | undefined;
  def.lifecycle.onCreated((run) => {
    current = run;
    const props = run.props.get();
    open.set(run.props.isProvided('open') ? !!props.open : !!props.defaultOpen);
  });
  def.lifecycle.onMounted((run) => {
    current = run;
  });
  def.lifecycle.onBeforeDispose(() => {
    current = undefined;
  });
  def.props.watch(['open', 'disabled'], (run, next) => {
    if (run.props.isProvided('open')) open.set(!!next.open);
  });

  // 仅 Anatomy 命令传入焦点来源。公开方法仍接受任意原因字符串。
  const request = (
    next: boolean,
    reason: string,
    source: DialogOpenFocusReason = 'programmatic'
  ) => {
    if (!current || current.context.read(DIALOG_CONTEXT).disabled) return;
    requestDialogOpen(current, next, reason, source);
  };
  def.expose.state('open', open);
  def.expose.method('openDialog', (reason) =>
    request(true, reason ?? 'reason: useOpenState.openNow')
  );
  def.expose.method('close', (reason, source?: DialogOpenFocusReason) =>
    request(false, reason ?? 'reason: useOpenState.close', source)
  );
  def.expose.method('toggle', (reason, source?: DialogOpenFocusReason) => {
    if (current) request(!open.get(), reason ?? 'reason: useOpenState.toggle', source);
  });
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
      !controlled && current.requestVersion > lastRequestVersion ? current.open : open.get();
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
        open.set(current.open, 'reason: dialog open request => uncontrolled sync');
      }
      run.expose.emit('openChange', {
        open: next.requestedOpen,
        reason: next.requestReason,
        focusReason: next.requestFocusReason,
      });
      return;
    }
    if (!current.controlled) {
      open.set(current.open, 'reason: dialog context sync => open');
    }
  });

  def.lifecycle.onCreated(syncContext);

  def.props.watch(['open', 'disabled', 'alert', 'a11yLabel'], syncContext);
}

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
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-dialog-root',
  setup(def) {
    setupDialogRoot(def);
  },
});

export default dialogRoot;
