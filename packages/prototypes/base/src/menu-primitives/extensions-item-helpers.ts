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
import { asAccessible, asFocusable } from '@proto.ui/core/authoring';
import { collectionItem } from './parts';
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
  nextSubSequence: () => number;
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
  const command = setupInteractiveCommand(def, {
    focusableWhenDisabled: env.focusableWhenDisabled,
  });
  const props = def.props.define({
    value: { type: 'string', default: '', empty: 'fallback' },
    textValue: { type: 'string', default: '', empty: 'fallback' },
  });
  if (env.useParentCollection)
    collectionItem(def, env.family, 'item', (run) => ({
      value: run.get(props.value),
      textValue: run.get(props.textValue),
      disabled: run.get(command.disabledInput),
    }));
  else def.anatomy.claim(env.family, { role: 'item' });
  const open = def.derive('participates', (read) => {
    const context = read.get(level.sub);
    return isSubTrigger
      ? context.kind === 'some' && context.value.parentOpen
      : read.get(level.open);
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
  asFocusable().configure({
    disabled: env.focusableWhenDisabled ? false : command.disabled,
    participates: open,
  });
  const a11y = asAccessible();
  a11y.role(role);
  a11y.nameFromContent();
  a11y.state('disabled', command.disabled);
  const owner = (run: ActionContext) => {
    const sub = run.context.tryRead(env.subContext);
    return (isSubTrigger ? sub?.parentSubId : sub?.subId) ?? '';
  };
  def.expose.query('__subOwnerId', (read) => {
    const context = read.get(level.sub);
    if (context.kind === 'none') return '';
    return isSubTrigger ? context.value.parentSubId : context.value.subId;
  });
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
