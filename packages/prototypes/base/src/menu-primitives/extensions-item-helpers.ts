import type {
  AnatomyFamily,
  ContextKey,
  Definition,
  ActionContext,
  PointerFacts,
  ReadHandle,
  DerivedHandle,
  ConsumedContext,
  Option,
  PropHandle,
} from '@proto.ui/core/authoring';
import { asAccessible } from '@proto.ui/core/authoring';
import { collectionRow, describeRow } from './parts';
import { setupInteractiveCommand, type InteractiveCommand } from '../behaviors/command-substrate';
import type { MenuExtensionFocusReason, MenuSubContext } from './extensions-types';

export type MenuRadioGroupContext = {
  value: string;
  disabled: boolean;
};

export type MenuExtensionsEnv<ParentCtx extends Record<string, any>> = Readonly<{
  slug: string;
  family: AnatomyFamily<any>;
  parentContext: ContextKey<ParentCtx>;
  panelContext?: ContextKey<{ value: string; open: boolean }>;
  isParentOpen: (ctx: ParentCtx, panel: { value: string; open: boolean } | null) => boolean;
  isParentDisabled: (ctx: ParentCtx) => boolean;
  requestParentClose: (
    run: ActionContext,
    reason: string,
    focusReason: MenuExtensionFocusReason
  ) => void;
  useParentCollection: boolean;
  focusableWhenDisabled: boolean;
  parentHandlesSubmenuArrowRight: boolean;
  parentHandlesSubmenuArrowLeft: boolean;
  groupScopeFamily: AnatomyFamily<any>;
  radioGroupFamily: AnatomyFamily<any>;
  radioGroupContext: ContextKey<MenuRadioGroupContext>;
  subFamily: AnatomyFamily<any>;
  subContext: ContextKey<MenuSubContext>;
  requestSubOpen: (
    run: ActionContext,
    nextOpen: boolean,
    reason: string,
    focusReason: MenuExtensionFocusReason | null,
    entry?: 'first' | 'last' | null
  ) => boolean;
}>;

export function menuLevel<P extends object>(def: Definition, env: MenuExtensionsEnv<P>) {
  const parent = def.context.consumeOptional(env.parentContext);
  const panel =
    env.panelContext === undefined ? undefined : def.context.consumeOptional(env.panelContext);
  const sub = def.context.consumeOptional(env.subContext);
  const baseOpen = def.derive('parentMenuOpen', (read) => {
    const ctx = read.get(parent),
      surface = panel === undefined ? undefined : read.get(panel);
    return (
      ctx.kind === 'some' &&
      env.isParentOpen(ctx.value as P, surface?.kind === 'some' ? surface.value : null)
    );
  });
  const open = def.derive('levelOpen', (read) => {
    const level = read.get(sub);
    return (
      read.get(baseOpen) && (level.kind === 'none' || (level.value.open && level.value.parentOpen))
    );
  });
  const disabled = def.derive('levelDisabled', (read) => {
    const ctx = read.get(parent),
      level = read.get(sub);
    return (
      (ctx.kind === 'some' && env.isParentDisabled(ctx.value as P)) ||
      (level.kind === 'some' && level.value.disabled)
    );
  });
  return { open, sub, disabled };
}

export type MenuExtensionItem = InteractiveCommand & {
  open: DerivedHandle<boolean>;
  value: PropHandle<string>;
  sub: ConsumedContext<Option<MenuSubContext>>;
};

export function extensionItem<P extends object>(
  def: Definition,
  env: MenuExtensionsEnv<P>,
  role: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox',
  groupDisabled?: ReadHandle<boolean>
): MenuExtensionItem {
  const isSubTrigger = role === 'menuitem';
  const level = menuLevel(def, env);
  const open = def.derive('participates', (read) => {
    const context = read.get(level.sub);
    return isSubTrigger
      ? context.kind === 'some' && context.value.parentOpen
      : read.get(level.open);
  });
  const command = setupInteractiveCommand(def, {
    focusableWhenDisabled: env.focusableWhenDisabled,
    participates: open,
  });
  const props = def.props.define({
    value: { type: 'string', default: '', empty: 'fallback' },
    textValue: { type: 'string', default: '', empty: 'fallback' },
  });
  const { parentContext, panelContext, family } = env;
  def.anatomy.claim(family, { role: 'item' });
  const parent = def.context.consumeOptional(parentContext);
  const panel = panelContext === undefined ? undefined : def.context.consumeOptional(panelContext);
  const row = {
    value: props.value,
    textValue: props.textValue,
    disabled: command.disabledInput,
  };
  if (env.useParentCollection)
    collectionRow(
      def,
      family,
      def.derive<boolean>('insideMenu', (read) => read.get(parent).kind === 'some'),
      row
    );
  describeRow(def, {
    ...row,
    level: def.derive<string>('ownLevel', (read) => {
      const context = read.get(level.sub);
      const surface = panel === undefined ? undefined : read.get(panel);
      const above = surface !== undefined && surface.kind === 'some' ? surface.value.value : '';
      if (context.kind === 'none') return above;
      const own = isSubTrigger ? context.value.parentSubId : context.value.subId;
      return own === '' ? above : own;
    }),
  });
  const unavailable = def.derive(
    'unavailable',
    (read) =>
      read.get(level.disabled) ||
      (groupDisabled !== undefined && read.get(groupDisabled)) ||
      read.get(command.disabledInput)
  );
  const sync = def.action('syncItem', (run) => {
    run.set(command.disabled, run.get(unavailable));
    if (!run.get(open) || run.get(unavailable)) {
      run.set(command.hovered, false);
      run.set(command.pressed, false);
    }
  });
  def.observe([unavailable, open, command.disabledInput], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  const a11y = asAccessible();
  a11y.role(role);
  a11y.nameFromContent();
  a11y.state('disabled', command.disabled);
  const owner = (run: ActionContext) => {
    const sub = run.context.tryRead(env.subContext);
    return (isSubTrigger ? sub?.parentSubId : sub?.subId) ?? '';
  };
  def.expose.action(
    '__menuItem',
    def.action('readRow', (run) => ({
      menuValue:
        env.panelContext !== undefined ? (run.context.tryRead(env.panelContext)?.value ?? '') : '',
      disabled: run.get(command.disabled),
      text: run.get(props.textValue) === '' ? run.get(props.value) : run.get(props.textValue),
      inSub: owner(run) !== '',
      isSubTrigger,
    }))
  );
  def.event.on(
    'pointer.move',
    def.action('pointRow', (run, event: PointerFacts) => {
      if (
        run.get(open) &&
        !run.get(command.disabled) &&
        event.pointerType === 'mouse' &&
        event.pointerButtons === 'none'
      )
        run.focusSelf({ reason: 'pointer', preventScroll: true });
    })
  );
  return { ...command, open, value: props.value, sub: level.sub };
}
