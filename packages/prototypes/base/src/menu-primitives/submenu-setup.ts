import {
  asAccessible,
  type ActionContext,
  type Definition,
  type KeyFacts,
  type PressCommitFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { useTypeaheadNavigation } from '../behaviors/use-typeahead-navigation';
import {
  extensionItem,
  menuLevel,
  type MenuExtensionItem,
  type MenuExtensionsEnv,
} from './extensions-item-helpers';
import type { MenuSubOpenRequest, MenuExtensionFocusReason } from './extensions-types';
import { menuPanel } from './menu-content';
import { focused, invoke, ownId, parts, restoreTrigger, type MenuPart } from './parts';

export function setupMenuSub<P extends object>(def: Definition, env: MenuExtensionsEnv<P>) {
  def.anatomy.claim(env.family, { role: 'sub' });
  def.anatomy.claim(env.subFamily, { role: 'root' });
  const subId = ownId(def, env.subFamily, 'pui-' + env.slug + '-sub-');
  const props = def.props.define({
    open: { type: 'boolean', optional: true, empty: 'fallback' },
    defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  // consumeOptional 只查祖先，因此嵌套 Sub 可以使用同一个上下文键。
  const level = menuLevel(def, env);
  const parentId = def.derive('parentId', (read) => {
    const ctx = read.get(level.sub);
    return ctx.kind === 'some' ? ctx.value.subId : '';
  });
  const open = def.state.define<boolean>('open', {
    initialize: (read) => {
      const input = read.get(props.open);
      return input.kind === 'present' ? input.value : read.get(props.defaultOpen);
    },
  });
  const disabled = def.derive(
    'subDisabled',
    (read) => read.get(props.disabled) || read.get(level.disabled)
  );
  const reason = def.state.define<string>('requestReason', { initialize: () => '' });
  const source = def.state.define<string>('requestSource', { initialize: () => '' });
  const entry = def.state.define<string>('requestEntry', { initialize: () => '' });
  const seq = def.state.define<number>('entrySeq', { initialize: () => 0 });
  def.context.provide(env.subContext, (read) => ({
    subId: read.get(subId),
    parentSubId: read.get(parentId),
    open: read.get(open),
    controlled: read.get(props.open).kind === 'present',
    disabled: read.get(disabled),
    parentOpen: read.get(level.open),
    requestReason: read.get(reason) === '' ? null : read.get(reason),
    requestFocusReason: (read.get(source) === ''
      ? null
      : read.get(source)) as MenuExtensionFocusReason | null,
    requestEntry: (read.get(entry) === '' ? null : read.get(entry)) as 'first' | 'last' | null,
    entrySeq: read.get(seq),
  }));
  def.expose.state('open', open);
  def.expose.query('__subId', (read) => read.get(subId));
  def.expose.query('__parentSubId', (read) => read.get(parentId));
  const change = def.expose.event<{
    open: boolean;
    reason: string;
    focusReason: MenuExtensionFocusReason | null;
  }>('openChange');
  let live = false;
  const sync = def.action('syncSub', (run) => {
    const input = run.get(props.open);
    if (input.kind === 'present') run.set(open, input.value);
    else if (!run.get(level.open) && run.get(open)) {
      run.set(open, false);
      run.set(reason, 'parent.close');
      run.set(source, '');
      run.set(entry, '');
    }
  });
  const attach = def.action('attach', () => {
    live = true;
  });
  const detach = def.action('detach', () => {
    live = false;
  });
  def.lifecycle.onCreated(attach);
  def.lifecycle.onMounted(attach);
  def.lifecycle.onUnmounted(detach);
  def.lifecycle.onBeforeDispose(detach);
  def.observe([level.open, props.open], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  const request = (run: ActionContext, req: MenuSubOpenRequest) => {
    const previous = run.get(open);
    if (
      !live ||
      (req.open && (run.get(disabled) || !run.get(level.open))) ||
      (previous === req.open && (req.entry ?? '') === '')
    )
      return false;
    run.set(reason, req.reason);
    run.set(source, req.focusReason ?? '');
    run.set(entry, req.open ? (req.entry ?? '') : '');
    if (req.open) {
      if (req.entry === 'first' || req.entry === 'last') run.set(seq, run.get(seq) + 1);
      const siblings = parts(run, env.family, 'sub');
      for (let index = 0; index < siblings.length; index++) {
        const part = siblings[index];
        if (
          invoke<string>(part, '__subId') === run.get(subId) ||
          invoke<string>(part, '__parentSubId') !== run.get(parentId)
        )
          continue;
        if (part.getExpose<{ get(): boolean }>('open')?.get() === true)
          invoke(part, 'close', 'sibling.open');
      }
    }
    if (run.get(props.open).kind === 'omitted') run.set(open, req.open);
    if (previous !== req.open)
      run.emit(change, { open: req.open, reason: req.reason, focusReason: req.focusReason });
    return true;
  };
  def.expose.action('requestOpen', def.action('requestOpen', request));
  const set = (run: ActionContext, next: boolean, why: string) => {
    request(run, {
      open: next,
      reason: why,
      focusReason: 'programmatic',
      entry: next ? 'first' : null,
    });
  };
  def.expose.action(
    'openSub',
    def.action('openSub', (run, why: string = 'programmatic') => set(run, true, why))
  );
  def.expose.action(
    'close',
    def.action('close', (run, why: string = 'programmatic') => set(run, false, why))
  );
  def.expose.action(
    'toggle',
    def.action('toggle', (run, why: string = 'programmatic') => set(run, !run.get(open), why))
  );
  return { open };
}

export function setupMenuSubTrigger<P extends object>(
  def: Definition,
  env: MenuExtensionsEnv<P>
): MenuExtensionItem & { expanded: StateHandle<boolean> } {
  def.anatomy.claim(env.subFamily, { role: 'trigger' });
  const item = extensionItem(def, env, 'menuitem');
  const expanded = def.state.define<boolean>('expanded', { initialize: () => false });
  const sync = def.action('syncTrigger', (run) => {
    const ctx = run.get(item.sub);
    run.set(expanded, ctx.kind === 'some' && ctx.value.open && ctx.value.parentOpen);
  });
  def.observe(item.sub, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  const controls = def.derive('controls', (read) => {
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
  const enter = (run: ActionContext) => {
    if (run.get(item.focused) && !run.get(item.disabled))
      env.requestSubOpen(run, true, 'arrow-right', 'keyboard', 'first');
  };
  if (env.parentHandlesSubmenuArrowRight)
    def.expose.action('__enterSubmenu', def.action('enterSubmenu', enter));
  else
    def.event.onGlobal(
      'key.down',
      def.action('openSubmenu', (run, event: KeyFacts) => {
        if (event.key === 'ArrowRight') enter(run);
      }),
      {
        preventDefault: (read, event) =>
          event.key === 'ArrowRight' && read.get(item.focused) && !read.get(item.disabled),
      }
    );
  def.event.on(
    'press.commit',
    def.action('pressTrigger', (run, event: PressCommitFacts) => {
      if (!run.get(item.disabled))
        env.requestSubOpen(
          run,
          true,
          'trigger',
          event.key !== '' ? 'keyboard' : 'pointer',
          'first'
        );
    })
  );
  def.event.on(
    'pointer.enter',
    def.action('hoverTrigger', (run) => {
      if (run.get(item.open) && !run.get(item.disabled))
        env.requestSubOpen(run, true, 'pointer', 'pointer');
    })
  );
  return { ...item, expanded };
}

export function closeFocusedSubmenu(
  run: ActionContext,
  family: MenuExtensionsEnv<object>['family']
) {
  const row = parts(run, family, 'item').find(focused);
  const id = invoke<string>(row, '__subOwnerId');
  if (id === undefined || id === '') return false;
  const target = parts(run, family, 'subContent').find(
    (part) => invoke<string>(part, '__subId') === id
  );
  return invoke<boolean>(target, '__closeFromArrowLeft') === true;
}

export function setupMenuSubContent<P extends object>(def: Definition, env: MenuExtensionsEnv<P>) {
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
  const id = def.derive('subId', (read) => {
    const ctx = read.get(sub);
    return ctx.kind === 'some' ? ctx.value.subId : '';
  });
  asAccessible().id(
    def.derive('subContentId', (read) => (read.get(id) !== '' ? read.get(id) + '-content' : ''))
  );
  def.expose.query('__subId', (read) => read.get(id));
  def.expose.action(
    '__closeFromArrowLeft',
    def.action(
      'closeFromArrowLeft',
      (run) => run.get(open) && env.requestSubOpen(run, false, 'arrow-left', 'keyboard')
    )
  );
  const { roving, overlay } = menuPanel(def, env.subFamily, open, {
    side: 'right',
    align: 'start',
    offset: 4,
    outside: false,
    dismiss: (run, reason) => {
      if (reason === 'escape' && run.get(open))
        env.requestSubOpen(run, false, 'escape', 'keyboard');
    },
  });
  roving.configure({ loop: true });
  let handled = 0;
  const enter = (run: ActionContext) => {
    const ctx = run.context.tryRead(env.subContext);
    if (ctx === null || ctx.requestEntry === null || ctx.entrySeq === handled) return;
    const seq = ctx.entrySeq;
    const last = ctx.requestEntry === 'last';
    const options = {
      defer: true,
      preventScroll: true,
      reason: ctx.requestFocusReason ?? 'keyboard',
    } as const;
    // 面板打开后会移入浮层，移动前得到的焦点会丢失。视图挂载前登记的回调不会送达，所以送达时才记账。
    overlay.afterViewReconciled(() => {
      if (handled === seq) return;
      handled = seq;
      if (last) roving.focusLast(options);
      else roving.focusFirst(options);
    });
  };
  const sync = def.action('syncSubContent', (run) => {
    const ctx = run.context.tryRead(env.subContext);
    const next = ctx?.open === true && ctx.parentOpen && !ctx.disabled;
    if (next && run.get(open)) enter(run);
    run.set(open, next);
  });
  def.observe(sub, sync);
  // 等面板提交打开后再进入，等面板提交关闭并停用焦点范围后再把键盘焦点交还给本层触发器。
  def.observe(
    open,
    def.action('moveSubFocus', (run) => {
      if (run.get(open)) return enter(run);
      const ctx = run.context.tryRead(env.subContext);
      if (ctx === null || !ctx.parentOpen || ctx.open) return;
      if (ctx.requestReason === 'escape' || ctx.requestReason === 'arrow-left')
        restoreTrigger(run, env.subFamily, 'keyboard');
    })
  );
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  const rows = (run: ActionContext) =>
    parts(run, env.family, 'item').filter(
      (part) => invoke<string>(part, '__subOwnerId') === run.get(id)
    );
  useTypeaheadNavigation<MenuPart>({
    isEnabled: (run) => run.get(open) && rows(run).some(focused),
    getEntries: (run) =>
      rows(run).filter((part) => part.getExpose<{ get(): boolean }>('disabled')?.get() !== true),
    getCurrentIndex: (_run, entries) => entries.findIndex(focused),
    getText: (part) => {
      const meta = invoke<{ textValue: string; value: string }>(part, 'getCollectionItem');
      const text = invoke<{ text: string }>(part, '__menuItem')?.text ?? '';
      if (text !== '') return text;
      const label = meta?.textValue ?? '';
      return label !== '' ? label : (meta?.value ?? '');
    },
    onMatch: (_run, part) => invoke(part, 'focusSelf', { reason: 'keyboard' }),
  });
  if (!env.parentHandlesSubmenuArrowLeft)
    def.event.onGlobal(
      'key.down',
      def.action('closeFocusedSub', (run, event: KeyFacts) => {
        if (
          event.key !== 'ArrowLeft' ||
          !run.get(open) ||
          (run.context.tryRead(env.subContext)?.parentSubId ?? '') !== ''
        )
          return;
        closeFocusedSubmenu(run, env.family);
      })
    );
  return { open };
}
