import { asAccessible, asContextMenuInput } from '@proto.ui/hooks';
import { defineAsHook, definePrototype, type DefHandle } from '@proto.ui/core';
import { setupContextMenuCommand } from './command';
import {
  createContextMenuContentId,
  CONTEXT_MENU_CONTEXT,
  CONTEXT_MENU_FAMILY,
  requestContextMenuOpen,
  type ContextMenuContextValue,
} from './shared';
import type {
  ContextMenuTriggerAsHookContract,
  ContextMenuTriggerExposes,
  ContextMenuTriggerProps,
} from './types';

function setupContextMenuTrigger(
  def: DefHandle<ContextMenuTriggerProps, ContextMenuTriggerExposes>
): void {
  const accessible = asAccessible();

  def.anatomy.claim(CONTEXT_MENU_FAMILY, { role: 'trigger' });
  const command = setupContextMenuCommand(def, 'contextMenu trigger');

  const expanded = def.state.bool('contextMenuExpanded', false);
  const hasPopup = def.state.string('contextMenuHasPopup', 'menu');
  const controls = def.state.string('contextMenuContentId', '');

  accessible.role('group');
  accessible.nameFromContent();
  accessible.state('disabled', command.disabled);
  accessible.state('expanded', expanded);
  accessible.state('hasPopup', hasPopup);
  accessible.relation('controls', { target: controls });
  const input = asContextMenuInput<ContextMenuTriggerProps>();
  input.configure({ anatomy: CONTEXT_MENU_FAMILY, inputRole: 'trigger' });

  const readContextMenuContext = (run: any): ContextMenuContextValue | null => {
    try {
      return run.context.read(CONTEXT_MENU_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };

  const sync = (run: any, ctx: ContextMenuContextValue | null) => {
    const disabled = !!run.props.get().disabled || !!ctx?.disabled;
    command.syncDisabled(disabled);
    input.sync({ disabled });
    expanded.set(!!ctx?.open, 'reason: contextMenu trigger expanded sync');
    controls.set(
      ctx ? createContextMenuContentId(ctx.rootId) : '',
      'reason: contextMenu trigger controls sync'
    );
  };
  const syncFromCurrent = (run: any) => sync(run, readContextMenuContext(run));
  def.context.subscribe(CONTEXT_MENU_CONTEXT, (run, next) => sync(run, next));
  def.lifecycle.onCreated(syncFromCurrent);
  def.lifecycle.onMounted(syncFromCurrent);
  def.lifecycle.onUpdated(syncFromCurrent);
  def.props.watch(['disabled'], syncFromCurrent);

  command.focused.watch((run, event) => {
    if (event.type !== 'next' || !event.next) return;
    const ctx = readContextMenuContext(run);
    if (!ctx || !ctx.open || !ctx.activeValue) return;
    try {
      run.context.update(CONTEXT_MENU_CONTEXT, (prev) => ({ ...prev, activeValue: '' }));
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return;
      throw error;
    }
  });

  input.on((run, intent) => {
    if (command.disabled.get()) return false;
    return requestContextMenuOpen(
      run,
      true,
      intent.origin === 'long-press' ? 'long.press' : 'context.menu',
      intent.origin === 'keyboard' ? 'keyboard' : 'pointer',
      'first',
      intent.anchor
    );
  });
}

export const asContextMenuTrigger = defineAsHook<
  ContextMenuTriggerProps,
  ContextMenuTriggerExposes,
  ContextMenuTriggerAsHookContract
>({
  name: 'as-context-menu-trigger',
  setup: setupContextMenuTrigger,
});

const contextMenuTrigger = definePrototype({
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
  name: 'base-context-menu-trigger',
  setup: setupContextMenuTrigger,
});

export default contextMenuTrigger;
