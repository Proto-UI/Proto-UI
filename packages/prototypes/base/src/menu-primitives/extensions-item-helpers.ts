import {
  asAccessible,
  type ActionContext,
  type ConsumedContext,
  type ContextKey,
  type Definition,
  type DerivedHandle,
  type Option,
  type PointerFacts,
  type PropHandle,
  type ReadHandle,
} from '@proto.ui/core/authoring';
import {
  collectionRow,
  describeRow,
  type ActionMenuFamily,
  type MenuGroupFamily,
  type MenuRadioFamily,
  type MenuSubFamily,
} from './rows';
import { setupInteractiveCommand, type InteractiveCommand } from '../behaviors/command-substrate';
import type { MenuFacts } from './action-menu';
import type { MenuSubContext } from './extensions-types';

export type MenuRadioGroupContext = {
  value: string;
  disabled: boolean;
};

/** The menu around a level, as its rows and submenus see it. */
export type ParentMenu = {
  inside: ReadHandle<boolean>;
  open: ReadHandle<boolean>;
  disabled: ReadHandle<boolean>;
  /** The level of the rows that stand in no submenu. */
  level: ReadHandle<string>;
};

/** What the submenus, the checkbox rows and the radio rows of a menu need to know of it. */
export type MenuExtensionsEnv = {
  subIdPrefix: string;
  family: ActionMenuFamily;
  parent(def: Definition): ParentMenu;
  groupFamily: MenuGroupFamily;
  radioFamily: MenuRadioFamily;
  radioContext: ContextKey<MenuRadioGroupContext>;
  subFamily: MenuSubFamily;
  subContext: ContextKey<MenuSubContext>;
  /** The rows are counted by the root. */
  counted: boolean;
  focusableWhenDisabled: boolean;
  /** The menu itself moves between submenus with the arrow keys. */
  arrowsInParent: boolean;
};

/** Dropdown and Context Menu: one panel, at the empty level. */
export function actionMenuParent(def: Definition, context: ContextKey<MenuFacts>): ParentMenu {
  const parent = def.context.consumeOptional(context);
  return {
    inside: def.derive<boolean>('insideMenu', (read) => read.get(parent).kind === 'some'),
    open: def.derive<boolean>('parentMenuOpen', (read) => {
      const ctx = read.get(parent);
      return ctx.kind === 'some' && ctx.value.open;
    }),
    disabled: def.derive<boolean>('parentMenuDisabled', (read) => {
      const ctx = read.get(parent);
      return ctx.kind === 'some' && ctx.value.disabled;
    }),
    level: def.derive<string>('parentMenuLevel', () => ''),
  };
}

export type MenuLevel = {
  parent: ParentMenu;
  open: DerivedHandle<boolean>;
  disabled: DerivedHandle<boolean>;
  sub: ConsumedContext<Option<MenuSubContext>>;
};

export function menuLevel(def: Definition, env: MenuExtensionsEnv): MenuLevel {
  const parent = env.parent(def);
  const sub = def.context.consumeOptional(env.subContext);
  const open = def.derive<boolean>('levelOpen', (read) => {
    const level = read.get(sub);
    return (
      read.get(parent.open) &&
      (level.kind === 'none' || (level.value.open && level.value.parentOpen))
    );
  });
  const disabled = def.derive<boolean>('levelDisabled', (read) => {
    const level = read.get(sub);
    return read.get(parent.disabled) || (level.kind === 'some' && level.value.disabled);
  });
  return { parent, open, sub, disabled };
}

export type MenuExtensionItem = InteractiveCommand & {
  open: DerivedHandle<boolean>;
  value: PropHandle<string>;
  sub: ConsumedContext<Option<MenuSubContext>>;
};

/** A row that opens a submenu stands beside it, at the level of its parent. */
export function extensionItem(
  def: Definition,
  env: MenuExtensionsEnv,
  role: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox',
  groupDisabled: ReadHandle<boolean>
): MenuExtensionItem {
  const opensSub = role === 'menuitem';
  const { family } = env;
  const level = menuLevel(def, env);
  const open = def.derive<boolean>('participates', (read) => {
    const ctx = read.get(level.sub);
    return opensSub ? ctx.kind === 'some' && ctx.value.parentOpen : read.get(level.open);
  });
  const command = setupInteractiveCommand(def, {
    focusableWhenDisabled: env.focusableWhenDisabled,
    roving: true,
  });
  const props = def.props.define({
    value: { type: 'string', default: '', empty: 'fallback' },
    textValue: { type: 'string', default: '', empty: 'fallback' },
  });
  def.anatomy.claim(family, { role: 'item' });
  const row = {
    value: props.value,
    textValue: props.textValue,
    disabled: command.disabledInput,
  };
  if (env.counted) collectionRow(def, family, level.parent.inside, row);
  describeRow(def, {
    ...row,
    level: def.derive<string>('ownLevel', (read) => {
      const ctx = read.get(level.sub);
      const above = read.get(level.parent.level);
      if (ctx.kind === 'none') return above;
      const own = opensSub ? ctx.value.parentSubId : ctx.value.subId;
      return own === '' ? above : own;
    }),
  });
  const unavailable = def.derive<boolean>(
    'unavailable',
    (read) => read.get(level.disabled) || read.get(groupDisabled) || read.get(command.disabledInput)
  );
  const sync = def.action('syncItem', (run) => {
    run.set(command.disabled, run.get(unavailable));
    if (!run.get(open) || run.get(unavailable)) {
      run.set(command.hovered, false);
      run.set(command.pressed, false);
    }
  });
  def.observe([unavailable, open], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  const a11y = asAccessible();
  a11y.role(role);
  a11y.nameFromContent();
  a11y.state('disabled', command.disabled);
  def.event.on(
    'pointer.move',
    def.action<[PointerFacts], void>('pointRow', (run, event) => {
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

export type AskSub = (
  run: ActionContext,
  open: boolean,
  reason: string,
  source: string,
  entry: string
) => void;

/** Asks the submenu around a part. The caller knows that it is inside one. */
export function askSub(family: MenuSubFamily): AskSub {
  return (run, open, reason, source, entry) => {
    const roots = run.anatomy.order.partsOf(family, 'root');
    if (roots.length > 0) roots.at(0).call('__requestSub', open, reason, source, entry);
  };
}
