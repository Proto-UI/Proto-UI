import {
  asAccessible,
  type ContextMenuInputIntent,
  type Definition,
} from '@proto.ui/core/authoring';
import { setupInteractiveCommand } from '../behaviors/command-substrate';
import type { ActionMenu } from '../menu-primitives/action-menu';
import {
  CONTEXT_MENU_CONTEXT,
  CONTEXT_MENU_EXTENSIONS,
  CONTEXT_MENU_FAMILY,
  createContextMenuContentId,
} from './shared';

export const contextMenu: ActionMenu = {
  family: CONTEXT_MENU_FAMILY,
  context: CONTEXT_MENU_CONTEXT,
  sub: CONTEXT_MENU_EXTENSIONS.subContext,
  opensAt: 'point',
  openMethod: 'openContextMenu',
  rootIdPrefix: 'pui-contextMenu-',
  contentId: createContextMenuContentId,
};

export function setupContextMenuTrigger(def: Definition) {
  def.anatomy.claim(CONTEXT_MENU_FAMILY, { role: 'trigger' });
  const command = setupInteractiveCommand(def);
  const context = def.context.consumeOptional(CONTEXT_MENU_CONTEXT);
  const expanded = def.derive('contextMenuExpanded', (read) => {
    const ctx = read.get(context);
    return ctx.kind === 'some' && ctx.value.open;
  });
  const controls = def.derive('contextMenuContentId', (read) => {
    const ctx = read.get(context);
    return ctx.kind === 'some' ? ctx.value.contentId : '';
  });
  const sync = def.action('syncTrigger', (run) => {
    const ctx = run.get(context);
    run.set(
      command.disabled,
      run.get(command.disabledInput) || (ctx.kind === 'some' && ctx.value.disabled)
    );
  });
  def.observe([context, command.disabledInput], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  const a11y = asAccessible();
  a11y.role('group');
  a11y.nameFromContent();
  a11y.state('disabled', command.disabled);
  a11y.state('expanded', expanded);
  a11y.state(
    'hasPopup',
    def.derive<'menu'>('contextMenuHasPopup', () => 'menu')
  );
  a11y.relation('controls', { target: controls });
  def.observe(
    command.focused,
    def.action('resetActive', (run) => {
      if (!run.get(command.focused) || !run.get(expanded)) return;
      const roots = run.anatomy.order.partsOf(CONTEXT_MENU_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('clearActive');
    })
  );
  def.view.contextMenuInput({
    anatomy: CONTEXT_MENU_FAMILY,
    inputRole: 'trigger',
    disabled: command.disabled,
    onIntent: def.action<[ContextMenuInputIntent], boolean>('contextIntent', (run, intent) => {
      if (run.get(command.disabled) || run.get(context).kind === 'none') return false;
      const roots = run.anatomy.order.partsOf(CONTEXT_MENU_FAMILY, 'root');
      if (roots.length === 0) return false;
      roots
        .at(0)
        .call(
          '__requestAt',
          intent.origin === 'long-press' ? 'long.press' : 'context.menu',
          intent.origin === 'keyboard' ? 'keyboard' : 'pointer',
          'first',
          intent.x,
          intent.y,
          intent.origin !== 'keyboard'
        );
      return true;
    }),
  });
  return command;
}
