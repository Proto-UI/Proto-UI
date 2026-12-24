import type {
  AnatomyFamily,
  createContextKey,
  DefHandle,
  FocusRequestOptions,
  RunHandle,
} from '@proto.ui/core';
import { asCollectionItem } from '@proto.ui/hooks';
import type { MenuExtensionFocusReason, MenuSubContext } from './extensions-types';

export type MenuRadioGroupContext = {
  value: string;
  disabled: boolean;
};

export type MenuExtensionsEnv<ParentCtx extends Record<string, any>> = Readonly<{
  slug: string;
  family: AnatomyFamily;
  parentContext: ReturnType<typeof createContextKey<ParentCtx>>;
  panelContext?: ReturnType<typeof createContextKey<{ value: string; open: boolean }>>;
  isParentOpen: (ctx: ParentCtx, panel: { value: string; open: boolean } | null) => boolean;
  isParentDisabled: (ctx: ParentCtx) => boolean;
  requestParentClose: (
    run: RunHandle<any>,
    reason: string,
    focusReason: MenuExtensionFocusReason
  ) => void;
  useParentCollection: boolean;
  focusableWhenDisabled: boolean;
  parentHandlesSubmenuArrowRight: boolean;
  parentHandlesSubmenuArrowLeft: boolean;
  groupScopeFamily: AnatomyFamily;
  radioGroupFamily: AnatomyFamily;
  radioGroupContext: ReturnType<typeof createContextKey<MenuRadioGroupContext>>;
  subFamily: AnatomyFamily;
  subContext: ReturnType<typeof createContextKey<MenuSubContext>>;
  nextSubSequence: () => number;
  readParent: (run: RunHandle<any>) => ParentCtx | null;
  readPanel: (run: RunHandle<any>) => { value: string; open: boolean } | null;
  readSub: (run: RunHandle<any>) => MenuSubContext | null;
  requestSubOpen: (
    run: RunHandle<any>,
    nextOpen: boolean,
    reason: string,
    focusReason: MenuExtensionFocusReason | null,
    entry?: 'first' | 'last' | null
  ) => boolean;
}>;

type MenuItemBaseProps = {
  value?: string;
  textValue?: string;
  disabled?: boolean;
};

export function claimMenuItemPart<
  ParentCtx extends Record<string, any>,
  P extends MenuItemBaseProps,
>(def: DefHandle<P, any>, env: MenuExtensionsEnv<ParentCtx>): void {
  if (env.useParentCollection) {
    asCollectionItem().configure({
      family: env.family,
      role: 'item',
      getMeta: (run) => {
        const p = run.props.get() as MenuItemBaseProps;
        return {
          value: p.value ?? '',
          textValue: p.textValue ?? '',
          disabled: !!p.disabled,
        };
      },
    });
  } else {
    def.anatomy.claim(env.family, { role: 'item' });
  }
}

export function exposeMenuItemMeta<
  ParentCtx extends Record<string, any>,
  P extends MenuItemBaseProps,
>(
  def: DefHandle<P, any>,
  env: MenuExtensionsEnv<ParentCtx>,
  options: {
    getRun: () => RunHandle<P> | null;
    isDisabled: () => boolean;
    isSubTrigger: boolean;
  }
): void {
  const ownerId = (sub: MenuSubContext | null) =>
    (options.isSubTrigger ? sub?.parentSubId : sub?.subId) ?? '';

  (def.expose.method as (name: string, fn: () => unknown) => void)('__menuItem', () => {
    const currentRun = options.getRun();
    const sub = currentRun ? env.readSub(currentRun) : null;
    const ownerSubId = ownerId(sub);
    return {
      menuValue: currentRun ? (env.readPanel(currentRun)?.value ?? '') : '',
      disabled: options.isDisabled(),
      text: currentRun?.props.get().textValue || currentRun?.props.get().value || '',
      inSub: !!ownerSubId,
      isSubTrigger: options.isSubTrigger,
    };
  });
  (def.expose.method as (name: string, fn: () => string) => void)('__subOwnerId', () => {
    const currentRun = options.getRun();
    return currentRun ? ownerId(env.readSub(currentRun)) : '';
  });
}

export function isLevelOpenFromContexts<ParentCtx extends Record<string, any>>(
  env: MenuExtensionsEnv<ParentCtx>,
  parentCtx: ParentCtx | null,
  panelCtx: { value: string; open: boolean } | null,
  subCtx: MenuSubContext | null
): boolean {
  return subCtx
    ? subCtx.open && subCtx.parentOpen
    : parentCtx
      ? env.isParentOpen(parentCtx, panelCtx)
      : false;
}

export function isMenuLevelOpen<ParentCtx extends Record<string, any>>(
  env: MenuExtensionsEnv<ParentCtx>,
  run: RunHandle<any>
): boolean {
  return isLevelOpenFromContexts(env, env.readParent(run), env.readPanel(run), env.readSub(run));
}

export function shouldCloseMenuItem(
  run: RunHandle<{ closeOnCommit?: boolean; closeOnSelect?: boolean }>
): boolean {
  const p = run.props.get();
  return run.props.isProvided('closeOnCommit')
    ? !!p.closeOnCommit
    : run.props.isProvided('closeOnSelect')
      ? !!p.closeOnSelect
      : false;
}

/** Exposes where the pointer is, separate from focus. A menu that opens focuses its
 * first row, so focus alone does not say that anybody points at that row. */
export function trackMenuItemPointer(def: DefHandle<any, any>): {
  /** Drops both facts when the row cannot be used or its menu is closed. */
  sync(available: boolean): void;
} {
  const hovered = def.state.bool('hovered', false);
  const pressed = def.state.bool('pressed', false);
  def.expose.state('hovered', hovered);
  def.expose.state('pressed', pressed);
  let available = false;
  const clear = (reason: string) => {
    hovered.set(false, reason);
    pressed.set(false, reason);
  };
  def.event.on('pointer.enter', () => {
    if (available) hovered.set(true, 'reason: menu item pointer.enter');
  });
  def.event.on('pointer.down', () => {
    if (available) pressed.set(true, 'reason: menu item pointer.down');
  });
  def.event.on('pointer.up', () => pressed.set(false, 'reason: menu item pointer.up'));
  def.event.on('pointer.leave', () => clear('reason: menu item pointer.leave'));
  def.event.on('pointer.cancel', () => clear('reason: menu item pointer.cancel'));
  return {
    sync(next) {
      available = next;
      if (!next) clear('reason: menu item unavailable');
    },
  };
}

export function bindMouseMoveFocus<P extends Record<string, any>>(
  def: DefHandle<P, any>,
  focus: { focusSelf(options?: FocusRequestOptions): void },
  canFocus: (run: RunHandle<P>) => boolean
): void {
  def.event.on('pointer.move', (run, event) => {
    if (!canFocus(run)) return;
    if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
    focus.focusSelf({ reason: 'pointer', preventScroll: true });
  });
}
