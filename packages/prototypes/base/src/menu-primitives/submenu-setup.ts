import {
  asAccessible,
  type ActionContext,
  type Definition,
  type KeyFacts,
  type PressCommitFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';
import {
  askSub,
  extensionItem,
  menuLevel,
  type MenuExtensionItem,
  type MenuExtensionsEnv,
} from './extensions-item-helpers';
import type { MenuExtensionFocusReason } from './extensions-types';
import { menuPanel } from './menu-content';
import { menuTypeahead } from './menu-typeahead';
import { ownId, type ActionMenuFamily } from './rows';

/** A request as the submenu reads it. */
type AskedSub = { open: boolean; reason: string; focusReason: string; entry: string };

export function setupMenuSub(
  def: Definition,
  env: MenuExtensionsEnv
): { open: StateHandle<boolean> } {
  const { family, subFamily } = env;
  def.anatomy.claim(family, { role: 'sub' });
  def.anatomy.claim(subFamily, { role: 'root' });
  const subId = ownId(def, subFamily, env.subIdPrefix);
  const props = def.props.define({
    open: { type: 'boolean', optional: true, empty: 'fallback' },
    defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  // consumeOptional 只查祖先，因此嵌套 Sub 可以使用同一个上下文键。
  const level = menuLevel(def, env);
  const parentId = def.derive<string>('parentId', (read) => {
    const ctx = read.get(level.sub);
    return ctx.kind === 'some' ? ctx.value.subId : '';
  });
  const open = def.state.define<boolean>('open', {
    initialize: (read) => {
      const input = read.get(props.open);
      return input.kind === 'present' ? input.value : read.get(props.defaultOpen);
    },
  });
  const disabled = def.derive<boolean>(
    'subDisabled',
    (read) => read.get(props.disabled) || read.get(level.disabled)
  );
  const why = def.state.define<string>('__authoring_reason', { initialize: () => '' });
  const source = def.state.define<string>('__authoring_source', { initialize: () => '' });
  const entry = def.state.define<string>('__authoring_entry', { initialize: () => '' });
  const seq = def.state.define<number>('__authoring_entrySeq', { initialize: () => 0 });
  const live = def.state.define<boolean>('__authoring_live', { initialize: () => false });
  const asked = def.state.define<boolean>('__authoring_asked', { initialize: () => false });
  // A request whose event is still to come.
  const unsaid = def.state.define<boolean>('__authoring_unsaid', { initialize: () => false });
  const revision = def.state.define<number>('__authoring_revision', { initialize: () => 0 });
  def.context.provide(env.subContext, (read) => ({
    subId: read.get(subId),
    parentSubId: read.get(parentId),
    open: read.get(open),
    controlled: read.get(props.open).kind === 'present',
    disabled: read.get(disabled),
    parentOpen: read.get(level.open),
    requestReason: read.get(why),
    requestFocusReason: read.get(source),
    requestEntry: read.get(entry),
    entrySeq: read.get(seq),
  }));
  def.expose.state('open', open);
  def.expose.state('subId', subId);
  def.expose.state('parentSubId', parentId);
  const change = def.expose.event<{
    open: boolean;
    reason: string;
    focusReason: MenuExtensionFocusReason;
  }>('openChange');
  const sync = def.action('syncSub', (run) => {
    const input = run.get(props.open);
    if (input.kind === 'present') run.set(open, input.value);
    else if (!run.get(level.open) && run.get(open)) {
      run.set(open, false);
      run.set(why, 'parent.close');
      run.set(source, '');
      run.set(entry, '');
    }
  });
  const attach = def.action('attach', (run) => run.set(live, true));
  def.lifecycle.onCreated(attach);
  def.lifecycle.onMounted(attach);
  def.lifecycle.onUnmounted(
    def.action('detach', (run) => {
      run.set(live, false);
      run.set(unsaid, false);
    })
  );
  def.observe([level.open, props.open], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  const refuses = (run: ActionContext, next: boolean, at: string): boolean =>
    !run.get(live) ||
    (next && (run.get(disabled) || !run.get(level.open))) ||
    (run.get(open) === next && at === '');
  const request = (
    run: ActionContext,
    next: boolean,
    reason: string,
    from: string,
    at: string
  ): void => {
    if (refuses(run, next, at)) return;
    const changes = run.get(open) !== next;
    run.set(why, reason);
    run.set(source, from);
    run.set(entry, next ? at : '');
    if (next) {
      if (at !== '') run.set(seq, run.get(seq) + 1);
      const beside = run.anatomy.order
        .partsOf(family, 'sub')
        .where('parentSubId', run.get(parentId))
        .where('open', true);
      if (beside.length > 0) beside.at(0).call('__yieldTo', run.get(subId));
    }
    if (run.get(props.open).kind === 'omitted') run.set(open, next);
    if (!changes) return;
    run.set(asked, next);
    run.set(unsaid, true);
    run.set(revision, run.get(revision) + 1);
  };
  def.observe(
    revision,
    def.action('notifySub', (run) => {
      if (!run.get(unsaid)) return;
      run.set(unsaid, false);
      run.emit(change, {
        open: run.get(asked),
        reason: run.get(why),
        focusReason: run.get(source) as MenuExtensionFocusReason,
      });
    })
  );
  // Each open submenu of the level passes the word on to the next one, and closes.
  def.expose.action(
    '__yieldTo',
    def.action<[string], void>('yieldTo', (run, opener) => {
      const beside = run.anatomy.order
        .partsOf(family, 'sub')
        .where('parentSubId', run.get(parentId))
        .where('open', true);
      const next = beside.indexOfState('subId', run.get(subId)) + 1;
      if (next > 0 && next < beside.length) beside.at(next).call('__yieldTo', opener);
      if (run.get(subId) !== opener) request(run, false, 'sibling.open', 'programmatic', '');
    })
  );
  def.expose.action(
    '__requestSub',
    def.action<[boolean, string, string, string], void>(
      'requestSub',
      (run, next, reason, from, at) => {
        request(run, next, reason, from, at);
      }
    )
  );
  def.expose.action(
    'requestOpen',
    def.action<[AskedSub], boolean>('requestOpen', (run, wish) => {
      const at = wish.entry === 'first' || wish.entry === 'last' ? wish.entry : '';
      if (refuses(run, wish.open, at)) return false;
      const from =
        wish.focusReason === 'keyboard' || wish.focusReason === 'pointer'
          ? wish.focusReason
          : 'programmatic';
      request(run, wish.open, wish.reason, from, at);
      return true;
    })
  );
  def.expose.action(
    'openSub',
    def.action<[reason?: string], void>('openSub', (run, reason = 'programmatic') => {
      request(run, true, reason, 'programmatic', 'first');
    })
  );
  def.expose.action(
    'close',
    def.action<[reason?: string], void>('close', (run, reason = 'programmatic') => {
      request(run, false, reason, 'programmatic', '');
    })
  );
  def.expose.action(
    'toggle',
    def.action<[reason?: string], void>('toggle', (run, reason = 'programmatic') => {
      const next = !run.get(open);
      request(run, next, reason, 'programmatic', next ? 'first' : '');
    })
  );
  return { open };
}

export function setupMenuSubTrigger(
  def: Definition,
  env: MenuExtensionsEnv
): MenuExtensionItem & { expanded: StateHandle<boolean> } {
  def.anatomy.claim(env.subFamily, { role: 'trigger' });
  const item = extensionItem(
    def,
    env,
    'menuitem',
    def.derive<boolean>('groupDisabled', () => false)
  );
  const ask = askSub(env.subFamily);
  const expanded = def.state.define<boolean>('expanded', { initialize: () => false });
  const sync = def.action('syncTrigger', (run) => {
    const ctx = run.get(item.sub);
    run.set(expanded, ctx.kind === 'some' && ctx.value.open && ctx.value.parentOpen);
  });
  def.observe(item.sub, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  const controls = def.derive<string>('controls', (read) => {
    const ctx = read.get(item.sub);
    return ctx.kind === 'some' ? ctx.value.subId + '-content' : '';
  });
  const a11y = asAccessible();
  a11y.state('expanded', expanded);
  a11y.state(
    'hasPopup',
    def.derive<'menu'>('hasPopup', () => 'menu')
  );
  a11y.relation('controls', { target: controls });
  def.expose.state('expanded', expanded);
  const enter = (run: ActionContext): void => {
    if (run.get(item.focused) && !run.get(item.disabled) && run.get(item.sub).kind === 'some')
      ask(run, true, 'arrow-right', 'keyboard', 'first');
  };
  if (env.arrowsInParent) def.expose.action('__enterSubmenu', def.action('enterSubmenu', enter));
  else
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('openSubmenu', (run, event) => {
        if (event.key === 'ArrowRight') enter(run);
      }),
      {
        preventDefault: (read, event) =>
          event.key === 'ArrowRight' && read.get(item.focused) && !read.get(item.disabled),
      }
    );
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('pressTrigger', (run, event) => {
      if (!run.get(item.disabled) && run.get(item.sub).kind === 'some')
        ask(run, true, 'trigger', event.key === '' ? 'pointer' : 'keyboard', 'first');
    })
  );
  def.event.on(
    'pointer.enter',
    def.action('hoverTrigger', (run) => {
      if (run.get(item.open) && !run.get(item.disabled)) ask(run, true, 'pointer', 'pointer', '');
    })
  );
  return { ...item, expanded };
}

export type CloseFocusedSubmenu = (run: ActionContext) => void;

/** Closes the submenu whose row has the focus. The caller knows that it is inside a menu. */
export function closeFocusedSubmenu(family: ActionMenuFamily): CloseFocusedSubmenu {
  return (run) => {
    const rows = run.anatomy.order.partsOf(family, 'item');
    const row = rows.indexOfState('focused', true);
    if (row < 0) return;
    const subs = run.anatomy.order.partsOf(family, 'sub');
    const sub = subs.indexOfState('subId', rows.at(row).get('rowLevel'));
    if (sub >= 0) subs.at(sub).call('__requestSub', false, 'arrow-left', 'keyboard', '');
  };
}

export function setupMenuSubContent(
  def: Definition,
  env: MenuExtensionsEnv
): { open: StateHandle<boolean> } {
  def.anatomy.claim(env.family, { role: 'subContent' });
  def.anatomy.claim(env.subFamily, { role: 'content' });
  const sub = def.context.consumeOptional(env.subContext);
  const open = def.state.define<boolean>('open', {
    initialize: (read) => {
      const ctx = read.get(sub);
      return ctx.kind === 'some' && ctx.value.open && ctx.value.parentOpen && !ctx.value.disabled;
    },
  });
  def.expose.state('open', open);
  const id = def.derive<string>('subId', (read) => {
    const ctx = read.get(sub);
    return ctx.kind === 'some' ? ctx.value.subId : '';
  });
  asAccessible().id(
    def.derive<string>('subContentId', (read) =>
      read.get(id) === '' ? '' : read.get(id) + '-content'
    )
  );
  const ask = askSub(env.subFamily);
  const { entry } = menuPanel(def, env.subFamily, open, {
    side: 'right',
    align: 'start',
    offset: 4,
    outside: false,
    loop: true,
    rows: env.family,
    level: id,
    skipDisabled: !env.focusableWhenDisabled,
    dismiss: (run, reason) => {
      if (reason === 'escape' && run.get(open)) ask(run, false, 'escape', 'keyboard', '');
    },
  });
  const entered = def.state.define<number>('__authoring_enteredSeq', { initialize: () => 0 });
  const handBack = def.state.define<boolean>('__authoring_handBack', { initialize: () => false });
  // A host can build the rows anew when it moves the panel, so a mounted panel asks again.
  const sync = (run: ActionContext, mount: boolean = false): void => {
    const ctx = run.get(sub);
    if (ctx.kind === 'none') {
      run.set(open, false);
      return;
    }
    const facts = ctx.value;
    const next = facts.open && facts.parentOpen && !facts.disabled;
    if (next) {
      if (facts.requestEntry !== '' && (mount || facts.entrySeq !== run.get(entered))) {
        run.set(entered, facts.entrySeq);
        entry.ask(
          run,
          facts.requestEntry === 'last',
          '',
          facts.requestFocusReason === 'pointer' ? 'pointer' : 'keyboard'
        );
      }
    } else {
      entry.cancel(run);
      if (
        run.get(open) &&
        facts.parentOpen &&
        !facts.open &&
        (facts.requestReason === 'escape' || facts.requestReason === 'arrow-left')
      )
        run.set(handBack, true);
    }
    run.set(open, next);
  };
  const follow = def.action('syncSubContent', (run) => sync(run));
  def.observe(sub, follow);
  // 等面板提交关闭并停用焦点范围后，再把键盘焦点交还给本层触发器。
  def.observe(
    open,
    def.action('restoreSubTrigger', (run) => {
      if (!run.get(handBack)) return;
      run.set(handBack, false);
      if (run.get(open) || run.get(sub).kind === 'none') return;
      const triggers = run.anatomy.order.partsOf(env.subFamily, 'trigger');
      if (triggers.length > 0) triggers.at(0).focusSelf({ reason: 'keyboard' });
    })
  );
  def.lifecycle.onCreated(follow);
  def.lifecycle.onMounted(def.action('mountSubContent', (run) => sync(run, true)));
  menuTypeahead(def, env.family, { open, level: id, skipDisabled: true });
  if (!env.arrowsInParent) {
    const close = closeFocusedSubmenu(env.family);
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('closeFocusedSub', (run, event) => {
        const ctx = run.get(sub);
        // The outermost open submenu answers for all of them, so one key closes one level.
        if (event.key === 'ArrowLeft' && run.get(open) && ctx.kind === 'some')
          if (ctx.value.parentSubId === '') close(run);
      })
    );
  }
  return { open };
}
