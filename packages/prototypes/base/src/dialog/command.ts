import {
  asAccessible,
  asFocusable,
  asTrigger,
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
  type ActionContext,
  type Definition,
  type Focusable,
  type PressCommitFacts,
  type StateHandle,
  type ReadHandle,
} from '@proto.ui/core/authoring';

// P-BASE-DIALOG-ANATOMY
export const DIALOG_FAMILY = createAnatomyFamily('base-dialog', {
  roles: {
    root: { actions: { toggle: ['string', 'string'], close: ['string', 'string'] } },
    trigger: {},
    mask: {},
    content: {},
    title: {},
    description: {},
    header: {},
    footer: {},
    close: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    trigger: { min: 0, max: 100 },
    mask: { min: 0, max: 1 },
    content: { min: 0, max: 1 },
    title: { min: 0, max: 1 },
    description: { min: 0, max: 1 },
    header: { min: 0, max: 1 },
    footer: { min: 0, max: 1 },
    close: { min: 0, max: 100 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'trigger' },
    { kind: 'contains', parent: 'root', child: 'mask' },
    { kind: 'contains', parent: 'root', child: 'content' },
    { kind: 'contains', parent: 'content', child: 'title' },
    { kind: 'contains', parent: 'content', child: 'description' },
    { kind: 'contains', parent: 'content', child: 'header' },
    { kind: 'contains', parent: 'content', child: 'footer' },
    { kind: 'contains', parent: 'content', child: 'close' },
  ],
});

export type DialogFamily = typeof DIALOG_FAMILY extends AnatomyFamily<infer R> ? R : never;

// 只读取命令和展示所需的 Root 字段，与完整的上下文共用同一把键。
export const DIALOG_CONTEXT = createContextKey<{
  rootId: string;
  open: boolean;
  disabled: boolean;
}>('base-dialog');

export type DialogCommand = {
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
};

// P-BASE-DIALOG-TRIGGER-NO-BUTTON-DEPENDENCY, P-BASE-DIALOG-CLOSE-NO-BUTTON-DEPENDENCY
// 两种命令共用交互状态，只有 Root 可以决定是否接受打开或关闭请求。
export function setupDialogCommand(def: Definition, role: 'trigger' | 'close'): DialogCommand {
  def.anatomy.claim(DIALOG_FAMILY, { role });
  asTrigger();
  const accessible = asAccessible();
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const context = def.context.consumeOptional(DIALOG_CONTEXT);
  const disabled = def.state.define<boolean>('disabled', {
    initialize: (read) => read.get(props.disabled),
  });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const focus = asFocusable();
  focus.configure({ disabled });
  const focused = focus.focused;
  const focusVisible = focus.focusVisible;
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.method('focusSelf', focus.focusSelf);
  accessible.role('button');
  accessible.nameFromContent();
  accessible.state('disabled', disabled);

  const isTrigger = role === 'trigger';
  if (isTrigger) {
    const expanded = def.derive<boolean>('dialogExpanded', (read) => {
      const owner = read.get(context);
      return owner.kind === 'some' && owner.value.open;
    });
    const controls = def.derive<string>('dialogContentId', (read) => {
      const owner = read.get(context);
      return owner.kind === 'some' ? owner.value.rootId + '-content' : '';
    });
    const popup = def.derive<'dialog'>('dialogHasPopup', () => 'dialog');
    accessible.state('expanded', expanded);
    accessible.state('hasPopup', popup);
    accessible.relation('controls', { target: controls });
  }

  const sync = def.action('syncDisabled', (run) => {
    const owner = run.get(context);
    const next = run.get(props.disabled) || (owner.kind === 'some' && owner.value.disabled);
    run.set(disabled, next);
    if (next) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
  });
  def.observe([props.disabled, context], sync);
  def.lifecycle.onCreated(sync);
  const clear = def.action('clearInteraction', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.lifecycle.onUnmounted(clear);
  def.event.on('pointer.cancel', clear);
  def.event.on('pointer.leave', clear);
  def.event.on('press.cancel', clear);
  def.event.on(
    'pointer.enter',
    def.action('hover', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on(
    'pointer.down',
    def.action('press', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('release', (run) => run.set(pressed, false))
  );
  def.event.onGlobal(
    'key.down',
    def.action('preventSpace', () => {}),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focused) && event.key === ' ',
    }
  );

  const request = (run: ActionContext, source: string) => {
    run.set(pressed, false);
    if (run.get(disabled) || run.get(context).kind === 'none') return;
    const roots = run.anatomy.order.partsOf(DIALOG_FAMILY, 'root');
    if (roots.length === 0) return;
    if (isTrigger) roots.at(0).call('toggle', 'trigger.press', source);
    else roots.at(0).call('close', 'close.press', source);
  };
  accessible.action(
    'activate',
    def.action('activate', (run) => request(run, 'pointer'))
  );
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('commit', (run, event) => {
      request(run, event.key === '' ? 'pointer' : 'keyboard');
    })
  );
  return { disabled, hovered, pressed, focused, focusVisible };
}

/** Compose dismissal onto an already-authored control. This unit creates no
 * second control policy, props, role, focus stop or physical surface. */
export function setupDialogCloseCommand(def: Definition, disabled: ReadHandle<boolean>): void {
  def.anatomy.claim(DIALOG_FAMILY, { role: 'close' });
  const context = def.context.consumeOptional(DIALOG_CONTEXT);
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('dismissDialog', (run, event) => {
      const owner = run.get(context);
      if (run.get(disabled) || owner.kind === 'none' || owner.value.disabled) return;
      const roots = run.anatomy.order.partsOf(DIALOG_FAMILY, 'root');
      if (roots.length > 0)
        roots.at(0).call('close', 'close.press', event.key === '' ? 'pointer' : 'keyboard');
    })
  );
}
