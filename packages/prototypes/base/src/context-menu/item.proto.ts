import { defineAsHook, definePrototype, type DefHandle } from '@proto.ui/core';
import { asAccessible, asCollectionItem } from '@proto.ui/hooks';
import { setupContextMenuCommand } from './command';
import {
  CONTEXT_MENU_CONTEXT,
  CONTEXT_MENU_EXTENSIONS,
  CONTEXT_MENU_FAMILY,
  requestContextMenuOpen,
  type ContextMenuFocusReason,
} from './shared';
import type {
  ContextMenuItemAsHookContract,
  ContextMenuItemExposes,
  ContextMenuItemProps,
} from './types';

function setupContextMenuItem(def: DefHandle<ContextMenuItemProps, ContextMenuItemExposes>): void {
  const accessible = asAccessible();

  const command = setupContextMenuCommand(def, 'contextMenu item', { focusableWhenDisabled: true });
  const active = def.state.bool('active', false);
  const collectionItem = asCollectionItem();
  collectionItem.configure({
    family: CONTEXT_MENU_FAMILY,
    getMeta: (run) => {
      const props = run.props.get();
      return {
        value: props.value ?? '',
        textValue: props.textValue ?? '',
        disabled: !!props.disabled,
      };
    },
  });

  def.props.define({
    disabled: { type: 'boolean', empty: 'fallback' },
    value: { type: 'string', empty: 'fallback' },
    textValue: { type: 'string', empty: 'fallback' },
    closeOnCommit: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({ disabled: false, value: '', textValue: '' });

  accessible.role('menuitem');
  accessible.nameFromContent();
  accessible.state('disabled', command.disabled);
  accessible.action('activate', { event: 'select' });
  def.expose.state('active', active);
  def.expose.event('select', { payload: 'json' });

  let currentRun: any = null;
  const readContextMenuContext = (run: any) => {
    try {
      return run.context.read(CONTEXT_MENU_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  const updateContextMenuContext = (run: any, updater: (prev: any) => any) => {
    try {
      run.context.update(CONTEXT_MENU_CONTEXT, updater);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return;
      throw error;
    }
  };
  const readSub = (run: any) => {
    try {
      return run.context.tryRead(CONTEXT_MENU_EXTENSIONS.subContext);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  (def.expose.method as (name: string, fn: () => string) => void)('__subOwnerId', () =>
    currentRun ? (readSub(currentRun)?.subId ?? '') : ''
  );

  const isLevelOpen = (run: any, ctx: { open?: boolean }) => {
    const subCtx = readSub(run);
    return subCtx ? subCtx.open && subCtx.parentOpen : ctx.open !== false;
  };

  const syncDisabled = (run: any) => {
    currentRun = run;
    const ctx = readContextMenuContext(run);
    const subCtx = readSub(run);
    command.syncDisabled(!!run.props.get().disabled || !!ctx?.disabled || !!subCtx?.disabled);
    command.setNavParticipation(ctx && isLevelOpen(run, ctx) ? 'auto' : 'none');
  };
  const syncActive = (
    run: any,
    ctx: { open?: boolean; activeValue?: string } | null,
    ownValue: string
  ) => {
    const nextActive =
      !!ctx &&
      isLevelOpen(run, ctx) &&
      (command.focused.get() || (!!ownValue && ownValue === (ctx.activeValue ?? '')));
    active.set(nextActive, 'reason: contextMenu active sync');
    command.setRovingStatus({ active: nextActive });
  };
  def.context.subscribe(CONTEXT_MENU_CONTEXT, (run, next) => {
    syncDisabled(run);
    syncActive(run, next, run.props.get().value ?? '');
  });
  def.context.trySubscribe(CONTEXT_MENU_EXTENSIONS.subContext, (run) => {
    syncDisabled(run);
    syncActive(run, readContextMenuContext(run), run.props.get().value ?? '');
  });
  const syncFromCurrent = (run: any) => {
    syncDisabled(run);
    syncActive(run, readContextMenuContext(run), run.props.get().value ?? '');
  };
  def.lifecycle.onMounted(syncFromCurrent);
  def.lifecycle.onUpdated(syncFromCurrent);
  def.lifecycle.onUnmounted(() => {
    currentRun = null;
  });
  def.props.watch(['value', 'disabled'], (run, next) => {
    syncDisabled(run);
    syncActive(run, readContextMenuContext(run), next.value ?? '');
  });

  const updateActiveValue = (run: any) => {
    const ownValue = run.props.get().value ?? '';
    if (!ownValue) return;
    active.set(true, 'reason: contextMenu item interaction => active');
    command.setRovingStatus({ active: true });
    updateContextMenuContext(run, (prev: any) =>
      prev.activeValue === ownValue ? prev : { ...prev, activeValue: ownValue }
    );
  };

  def.event.on('press.commit', (run, ev) => {
    if (command.disabled.get()) return;
    const ctx = readContextMenuContext(run);
    if (!ctx || !isLevelOpen(run, ctx)) return;
    const reason: ContextMenuFocusReason = ev?.key ? 'keyboard' : 'pointer';
    const value = run.props.get().value ?? '';
    updateActiveValue(run);
    run.expose.emit('select', { value, reason });
    const closeOnCommit = run.props.isProvided('closeOnCommit')
      ? !!run.props.get().closeOnCommit
      : ctx.closeOnItemCommit;
    if (closeOnCommit) requestContextMenuOpen(run, false, 'item.select', reason);
  });

  command.focused.watch((run, event) => {
    if (event.type !== 'next') return;
    if (event.next) {
      // Disabled items are intentionally included in menu focus navigation.
      const ownValue = (run.props.get() as Readonly<ContextMenuItemProps>).value ?? '';
      if (ownValue) {
        updateActiveValue(run);
      } else {
        updateContextMenuContext(run, (prev) =>
          prev.activeValue ? { ...prev, activeValue: '' } : prev
        );
        syncActive(run, readContextMenuContext(run), ownValue);
      }
      return;
    }
    const currentRun = run as any;
    syncActive(currentRun, readContextMenuContext(currentRun), currentRun.props.get().value ?? '');
  });
  def.event.on('pointer.move', (run, event) => {
    const ctx = readContextMenuContext(run);
    if (
      !ctx ||
      !isLevelOpen(run, ctx) ||
      ctx.disabled ||
      run.props.get().disabled ||
      command.disabled.get()
    )
      return;
    // Hand off the shared Focus owner on confirmed mouse hover so the previously
    // focused item blurs and clears its active highlight cleanly.
    if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
    command.focusSelf({ reason: 'pointer', preventScroll: true });
  });
}

export const asContextMenuItem = defineAsHook<
  ContextMenuItemProps,
  ContextMenuItemExposes,
  ContextMenuItemAsHookContract
>({
  name: 'as-context-menu-item',
  setup: setupContextMenuItem,
});

const contextMenuItem = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-context-menu-item',
  setup: setupContextMenuItem,
});

export default contextMenuItem;
