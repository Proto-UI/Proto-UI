import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { setupDrawerCommand } from './command';
import {
  DRAWER_CONTEXT,
  DRAWER_FAMILY,
  requestDrawerOpen,
  type DrawerOpenFocusReason,
} from './shared';
import type { DrawerCloseAsHookContract, DrawerCloseExposes, DrawerCloseProps } from './types';

function setupDrawerClose(def: DefHandle<DrawerCloseProps, DrawerCloseExposes>): void {
  def.anatomy.claim(DRAWER_FAMILY, { role: 'close' });
  const command = setupDrawerCommand(def, 'drawer close');

  const readRootDisabled = (run: RunHandle<DrawerCloseProps>): boolean => {
    try {
      return run.context.read(DRAWER_CONTEXT).disabled;
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
      throw error;
    }
  };

  const sync = (run: RunHandle<DrawerCloseProps>) => {
    command.syncDisabled(!!run.props.get().disabled || readRootDisabled(run));
  };

  def.context.subscribe(DRAWER_CONTEXT, (run, next) => {
    command.syncDisabled(!!run.props.get().disabled || next.disabled);
  });

  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);

  def.props.watch(['disabled'], (run, next) => {
    command.syncDisabled(!!next.disabled || readRootDisabled(run));
  });

  def.event.on('press.commit', (run, ev) => {
    if (command.disabled.get()) return;
    const returnFocusReason: DrawerOpenFocusReason = ev?.key ? 'keyboard' : 'pointer';
    requestDrawerOpen(run, false, 'close.press', returnFocusReason);
  });
}

export const asDrawerClose = defineAsHook<
  DrawerCloseProps,
  DrawerCloseExposes,
  DrawerCloseAsHookContract
>({
  name: 'as-drawer-close',
  setup: setupDrawerClose,
});

const drawerClose = definePrototype({
  name: 'base-drawer-close',
  setup: setupDrawerClose,
});

export default drawerClose;
