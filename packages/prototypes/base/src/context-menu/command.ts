import {
  asAccessible,
  type ContextMenuInputIntent,
  type Definition,
} from '@proto.ui/core/authoring';
import type { InputOriginAnchor } from '@proto.ui/core';
import { setupInteractiveCommand } from '../behaviors/command-substrate';
import { menuContext, requestMenu, type ActionMenu } from '../menu-primitives/action-menu';
import { invoke, parts } from '../menu-primitives/parts';
import {
  CONTEXT_MENU_CONTEXT,
  CONTEXT_MENU_EXTENSIONS,
  CONTEXT_MENU_FAMILY,
  createContextMenuContentId,
  createContextMenuRootId,
} from './shared';

export const contextMenu: ActionMenu = {
  family: CONTEXT_MENU_FAMILY,
  context: menuContext(CONTEXT_MENU_CONTEXT, (facts, inputAnchorVersion) => ({
    ...facts,
    inputAnchorVersion,
  })),
  sub: CONTEXT_MENU_EXTENSIONS.subContext,
  rootId: createContextMenuRootId,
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
    return ctx.kind === 'some' ? createContextMenuContentId(ctx.value.rootId) : '';
  });
  const sync = def.action('syncTrigger', (run) =>
    run.set(
      command.disabled,
      run.get(command.disabledInput) || run.context.tryRead(CONTEXT_MENU_CONTEXT)?.disabled === true
    )
  );
  def.observe([context, command.disabledInput], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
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
      if (run.get(command.focused) && run.get(expanded))
        invoke(parts(run, CONTEXT_MENU_FAMILY, 'root')[0], 'clearActive');
    })
  );
  def.view.contextMenuInput({
    anatomy: CONTEXT_MENU_FAMILY,
    inputRole: 'trigger',
    disabled: command.disabled,
    onIntent: def.action('contextIntent', (run, intent: ContextMenuInputIntent) => {
      if (run.get(command.disabled)) return false;
      return requestMenu(run, CONTEXT_MENU_FAMILY, {
        open: true,
        reason: intent.origin === 'long-press' ? 'long.press' : 'context.menu',
        focusReason: intent.origin === 'keyboard' ? 'keyboard' : 'pointer',
        entry: 'first',
        inputAnchor: intent.anchor as InputOriginAnchor,
      });
    }),
  });
  return command;
}
