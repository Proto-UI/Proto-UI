import {
  createAnatomyFamily,
  createContextKey,
  defineAsHook,
  definePrototype,
  tw,
  type AnatomyFamily,
  type AsHookCaller,
  type DefHandle,
  type ExposeEvent,
  type ExposeMethod,
  type ExposeState,
  type FocusRequestOptions,
  type ObservedStateHandle,
  type Prototype,
  type RenderFn,
  type RunHandle,
  type State,
} from '@proto.ui/core';
import {
  asAccessible,
  asCollectionItem,
  asFocusable,
  asFocusRoving,
  asFocusScope,
  asOverlay,
  asTrigger,
} from '@proto.ui/hooks';
import { useTypeaheadNavigation } from '../behaviors';
import { asTransition } from '../tools';
import type { TransitionExposes, TransitionProps } from '../transition/types';

export type MenuExtensionFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type MenuSubContext = {
  subId: string;
  parentSubId: string;
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  parentOpen: boolean;
  requestReason: string | null;
  requestFocusReason: MenuExtensionFocusReason | null;
  requestEntry: 'first' | 'last' | null;
  entrySeq: number;
};

type MenuRadioGroupContext = {
  value: string;
  disabled: boolean;
};

export interface MenuGroupProps {
  a11yLabel?: string;
}
export type MenuGroupExposes = {};
export type MenuGroupAsHookContract = {};

export interface MenuLabelProps {}
export type MenuLabelExposes = {};
export type MenuLabelAsHookContract = {};

export interface MenuSeparatorProps {}
export type MenuSeparatorExposes = {};
export type MenuSeparatorAsHookContract = {};

export interface MenuCheckboxItemProps {
  checked?: boolean;
  defaultChecked?: boolean;
  indeterminate?: boolean;
  value?: string;
  textValue?: string;
  disabled?: boolean;
  closeOnCommit?: boolean;
  closeOnSelect?: boolean;
}
export type MenuCheckboxItemExposes = {
  checked: ExposeState<boolean>;
  indeterminate: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  checkedChange: ExposeEvent<{
    checked: boolean;
    value: string;
    reason: MenuExtensionFocusReason;
  }>;
  select: ExposeEvent<{ value: string; reason: MenuExtensionFocusReason }>;
};
export type MenuCheckboxItemAsHookContract = {
  state: {
    checked: State<boolean>;
    indeterminate: State<boolean>;
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, MenuCheckboxItemProps>;
    focusVisible: ObservedStateHandle<boolean, MenuCheckboxItemProps>;
  };
};

export interface MenuRadioGroupProps {
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  a11yLabel?: string;
}
export type MenuRadioGroupExposes = {
  value: ExposeState<string>;
  disabled: ExposeState<boolean>;
  requestValue: ExposeMethod<(value: string, reason?: string) => boolean>;
  valueChange: ExposeEvent<{ value: string; reason: string }>;
};
export type MenuRadioGroupAsHookContract = {
  state: {
    value: State<string>;
    disabled: State<boolean>;
  };
};

export interface MenuRadioItemProps {
  value: string;
  textValue?: string;
  disabled?: boolean;
  closeOnCommit?: boolean;
  closeOnSelect?: boolean;
}
export type MenuRadioItemExposes = {
  checked: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  select: ExposeEvent<{ value: string; reason: MenuExtensionFocusReason }>;
};
export type MenuRadioItemAsHookContract = {
  state: {
    checked: State<boolean>;
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, MenuRadioItemProps>;
    focusVisible: ObservedStateHandle<boolean, MenuRadioItemProps>;
  };
};

export type MenuSubOpenRequest = Readonly<{
  open: boolean;
  reason: string;
  focusReason: MenuExtensionFocusReason | null;
  entry?: 'first' | 'last' | null;
}>;

export interface MenuSubProps {
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
}
export type MenuSubExposes = {
  open: ExposeState<boolean>;
  openSub: ExposeMethod<(reason?: string) => void>;
  close: ExposeMethod<(reason?: string) => void>;
  toggle: ExposeMethod<(reason?: string) => void>;
  requestOpen: ExposeMethod<(request: MenuSubOpenRequest) => boolean>;
  openChange: ExposeEvent<{
    open: boolean;
    reason: string | null;
    focusReason: MenuExtensionFocusReason | null;
  }>;
};
export type MenuSubAsHookContract = {
  state: { open: State<boolean> };
};

export interface MenuSubTriggerProps {
  value?: string;
  textValue?: string;
  disabled?: boolean;
}
export type MenuSubTriggerExposes = {
  expanded: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};
export type MenuSubTriggerAsHookContract = {
  state: {
    expanded: State<boolean>;
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, MenuSubTriggerProps>;
    focusVisible: ObservedStateHandle<boolean, MenuSubTriggerProps>;
  };
};

export type MenuSubContentProps = TransitionProps & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number;
};
export type MenuSubContentExposes = TransitionExposes & {
  open: ExposeState<boolean>;
  focusFirst: ExposeMethod<() => void>;
  focusLast: ExposeMethod<() => void>;
  focusNext: ExposeMethod<() => void>;
  focusPrev: ExposeMethod<() => void>;
};
export type MenuSubContentAsHookContract = {
  state: { open: State<boolean> };
};

export type MenuExtensionsConfig<ParentCtx extends Record<string, any>> = {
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
  useParentCollection?: boolean;
  focusableWhenDisabled?: boolean;
  parentHandlesSubmenuArrowRight?: boolean;
};

export type MenuExtensionsProtocol = {
  groupScopeFamily: AnatomyFamily;
  radioGroupFamily: AnatomyFamily;
  subFamily: AnatomyFamily;
  subContext: ReturnType<typeof createContextKey<MenuSubContext>>;
  groupHook: AsHookCaller<MenuGroupProps, MenuGroupExposes, MenuGroupAsHookContract>;
  labelHook: AsHookCaller<MenuLabelProps, MenuLabelExposes, MenuLabelAsHookContract>;
  separatorHook: AsHookCaller<
    MenuSeparatorProps,
    MenuSeparatorExposes,
    MenuSeparatorAsHookContract
  >;
  checkboxItemHook: AsHookCaller<
    MenuCheckboxItemProps,
    MenuCheckboxItemExposes,
    MenuCheckboxItemAsHookContract
  >;
  radioGroupHook: AsHookCaller<
    MenuRadioGroupProps,
    MenuRadioGroupExposes,
    MenuRadioGroupAsHookContract
  >;
  radioItemHook: AsHookCaller<
    MenuRadioItemProps,
    MenuRadioItemExposes,
    MenuRadioItemAsHookContract
  >;
  subHook: AsHookCaller<MenuSubProps, MenuSubExposes, MenuSubAsHookContract>;
  subTriggerHook: AsHookCaller<
    MenuSubTriggerProps,
    MenuSubTriggerExposes,
    MenuSubTriggerAsHookContract
  >;
  subContentHook: AsHookCaller<
    MenuSubContentProps,
    MenuSubContentExposes,
    MenuSubContentAsHookContract
  >;
  group: Prototype<MenuGroupProps, MenuGroupExposes>;
  label: Prototype<MenuLabelProps, MenuLabelExposes>;
  separator: Prototype<MenuSeparatorProps, MenuSeparatorExposes>;
  checkboxItem: Prototype<MenuCheckboxItemProps, MenuCheckboxItemExposes>;
  radioGroup: Prototype<MenuRadioGroupProps, MenuRadioGroupExposes>;
  radioItem: Prototype<MenuRadioItemProps, MenuRadioItemExposes>;
  sub: Prototype<MenuSubProps, MenuSubExposes>;
  subTrigger: Prototype<MenuSubTriggerProps, MenuSubTriggerExposes>;
  subContent: Prototype<MenuSubContentProps, MenuSubContentExposes>;
};

let extensionSeq = 0;

export function createMenuExtensions<ParentCtx extends Record<string, any>>(
  config: MenuExtensionsConfig<ParentCtx>
): MenuExtensionsProtocol {
  const {
    slug,
    family,
    parentContext,
    panelContext,
    isParentOpen,
    isParentDisabled,
    requestParentClose,
    useParentCollection = false,
    focusableWhenDisabled = true,
    parentHandlesSubmenuArrowRight = false,
  } = config;

  const groupScopeFamily = createAnatomyFamily(`base-${slug}-group-scope`, {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      label: { cardinality: { min: 0, max: 1 } },
    },
    relations: [{ kind: 'contains', parent: 'root', child: 'label' }],
  });

  const radioGroupFamily = createAnatomyFamily(`base-${slug}-radio-group`, {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      radioItem: { cardinality: { min: 0, max: '*' } },
    },
    relations: [{ kind: 'contains', parent: 'root', child: 'radioItem' }],
  });
  const radioGroupContext = createContextKey<MenuRadioGroupContext>(`base-${slug}-radio-group`);

  const subFamily = createAnatomyFamily(`base-${slug}-sub`, {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      trigger: { cardinality: { min: 0, max: 1 } },
      content: { cardinality: { min: 0, max: 1 } },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'trigger' },
      { kind: 'contains', parent: 'root', child: 'content' },
    ],
  });
  const subContext = createContextKey<MenuSubContext>(`base-${slug}-sub`);

  const readParent = (run: RunHandle<any>): ParentCtx | null => {
    try {
      return run.context.read(parentContext);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  const readPanel = (run: RunHandle<any>): { value: string; open: boolean } | null => {
    if (!panelContext) return null;
    try {
      return run.context.tryRead(panelContext);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  const readSub = (run: RunHandle<any>): MenuSubContext | null => {
    try {
      return run.context.tryRead(subContext);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  const requestSubOpen = (
    run: RunHandle<any>,
    nextOpen: boolean,
    reason: string,
    focusReason: MenuExtensionFocusReason | null,
    entry: 'first' | 'last' | null = null
  ): boolean => {
    try {
      const subRoot = run.anatomy.partsOf(subFamily, 'root')[0];
      const fn = subRoot?.getExpose('requestOpen');
      return typeof fn === 'function'
        ? !!fn({ open: nextOpen, reason, focusReason, entry: nextOpen ? entry : null })
        : false;
    } catch (error) {
      if (
        ['CONTEXT_DISCONNECTED', 'ANATOMY_CLAIM_INVALID'].includes(
          (error as { code?: string }).code ?? ''
        )
      )
        return false;
      throw error;
    }
  };

  function groupSetup(def: DefHandle<MenuGroupProps, MenuGroupExposes>): RenderFn {
    def.anatomy.claim(family, { role: 'group' });
    def.anatomy.claim(groupScopeFamily, { role: 'root' });
    def.props.define({ a11yLabel: { type: 'string', empty: 'fallback' } });
    def.props.setDefaults({ a11yLabel: '' });
    const name = def.state.string('groupName', '');
    const accessible = asAccessible();
    accessible.role('group');
    accessible.name(name);
    accessible.relation('labelledBy', {
      target: { kind: 'part', family: groupScopeFamily, role: 'label', key: 'label' },
    });
    const sync = (run: RunHandle<MenuGroupProps>) => {
      const hasLabel = run.anatomy.has(groupScopeFamily, 'label');
      name.set(
        hasLabel ? '' : (run.props.get().a11yLabel ?? ''),
        'reason: menu group fallback name'
      );
    };
    def.anatomy.subscribeParts(groupScopeFamily, 'label', sync);
    def.lifecycle.onCreated(sync);
    def.props.watch(['a11yLabel'], sync);
    return (renderer) => [renderer.r.slot()];
  }

  function labelSetup(def: DefHandle<MenuLabelProps, MenuLabelExposes>): RenderFn {
    def.anatomy.claim(family, { role: 'label' });
    def.anatomy.claim(groupScopeFamily, { role: 'label' });
    asAccessible().part(groupScopeFamily, { key: 'label' });
    return (renderer) => [renderer.r.slot()];
  }

  function separatorSetup(def: DefHandle<MenuSeparatorProps, MenuSeparatorExposes>): RenderFn {
    def.anatomy.claim(family, { role: 'separator' });
    const accessible = asAccessible();
    accessible.role('separator');
    accessible.state('orientation', def.state.string('separatorOrientation', 'horizontal'));
    return () => null;
  }

  function checkboxItemSetup(def: DefHandle<MenuCheckboxItemProps, MenuCheckboxItemExposes>): void {
    if (useParentCollection) {
      asCollectionItem().configure({
        family,
        role: 'item',
        getMeta: (run) => {
          const p = run.props.get();
          return {
            value: p.value ?? '',
            textValue: p.textValue ?? '',
            disabled: !!p.disabled,
          };
        },
      });
    } else {
      def.anatomy.claim(family, { role: 'item' });
    }
    asTrigger();
    def.props.define({
      checked: { type: 'boolean', empty: 'fallback' },
      defaultChecked: { type: 'boolean', empty: 'fallback' },
      indeterminate: { type: 'boolean', empty: 'fallback' },
      value: { type: 'string', empty: 'fallback' },
      textValue: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
      closeOnCommit: { type: 'boolean', empty: 'fallback' },
      closeOnSelect: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({
      defaultChecked: false,
      indeterminate: false,
      value: '',
      textValue: '',
      disabled: false,
    });
    const focus = asFocusable<MenuCheckboxItemProps>();
    focus.configure({ disabled: false });
    const checked = def.state.bool('checked', false);
    const indeterminate = def.state.bool('indeterminate', false);
    const checkedA11y = def.state.string('checkedA11y', 'false');
    const disabled = def.state.bool('disabled', false);
    const accessible = asAccessible();
    accessible.role('menuitemcheckbox');
    accessible.nameFromContent();
    accessible.state('checked', checkedA11y);
    accessible.state('disabled', disabled);
    def.expose.state('checked', checked);
    def.expose.state('indeterminate', indeterminate);
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', (options) => {
      if (focusableWhenDisabled || !disabled.get()) focus.focusSelf(options);
    });
    def.expose.event('checkedChange', { payload: 'json' });
    def.expose.event('select', { payload: 'json' });

    let currentRun: RunHandle<MenuCheckboxItemProps> | null = null;
    (def.expose.method as (name: string, fn: () => unknown) => void)('__menuItem', () => {
      const sub = currentRun ? readSub(currentRun) : null;
      return {
        menuValue: currentRun ? (readPanel(currentRun)?.value ?? '') : '',
        disabled: disabled.get(),
        text: currentRun?.props.get().textValue || currentRun?.props.get().value || '',
        inSub: !!sub?.subId,
        isSubTrigger: false,
      };
    });
    (def.expose.method as (name: string, fn: () => string) => void)('__subOwnerId', () =>
      currentRun ? (readSub(currentRun)?.subId ?? '') : ''
    );

    const syncCheckedA11y = () => {
      checkedA11y.set(
        indeterminate.get() ? 'mixed' : checked.get() ? 'true' : 'false',
        'reason: menu checkbox aria-checked'
      );
    };

    const sync = (run: RunHandle<MenuCheckboxItemProps>, initial = false) => {
      currentRun = run;
      const p = run.props.get();
      const parentCtx = readParent(run);
      const panelCtx = readPanel(run);
      const subCtx = readSub(run);
      if (initial || run.props.isProvided('checked')) {
        checked.set(
          run.props.isProvided('checked') ? !!p.checked : !!p.defaultChecked,
          'reason: menu checkbox checked sync'
        );
      }
      if (initial || run.props.isProvided('indeterminate')) {
        indeterminate.set(!!p.indeterminate, 'reason: menu checkbox indeterminate sync');
      }
      syncCheckedA11y();
      const parentDisabled = parentCtx ? isParentDisabled(parentCtx) : false;
      const isDisabled = !!p.disabled || parentDisabled || !!subCtx?.disabled;
      disabled.set(isDisabled, 'reason: menu checkbox disabled');
      focus.setDisabled(focusableWhenDisabled ? false : isDisabled);
      const levelOpen = subCtx
        ? subCtx.open && subCtx.parentOpen
        : parentCtx
          ? isParentOpen(parentCtx, panelCtx)
          : false;
      focus.setNavParticipation(levelOpen ? 'auto' : 'none');
    };

    def.context.subscribe(parentContext, (run) => sync(run));
    if (panelContext) def.context.trySubscribe(panelContext, (run) => sync(run));
    def.context.trySubscribe(subContext, (run) => sync(run));
    def.lifecycle.onCreated((run) => sync(run, true));
    def.lifecycle.onMounted((run) => sync(run));
    def.lifecycle.onUnmounted(() => {
      currentRun = null;
    });
    def.props.watchAll((run) => sync(run));
    def.event.onGlobal('key.down', (_run, event) => {
      if (event.key === ' ' && focus.focused.get() && !disabled.get()) {
        event.control.requestDefaultActionPrevention({
          reason: `${slug}.checkbox-item-space`,
          source: `base-${slug}-checkbox-item`,
        });
      }
    });
    def.event.on('press.commit', (run, ev) => {
      if (disabled.get()) return;
      const parentCtx = readParent(run);
      const panelCtx = readPanel(run);
      const subCtx = readSub(run);
      const levelOpen = subCtx
        ? subCtx.open && subCtx.parentOpen
        : parentCtx
          ? isParentOpen(parentCtx, panelCtx)
          : false;
      if (!levelOpen) return;
      const reason: MenuExtensionFocusReason = ev?.key ? 'keyboard' : 'pointer';
      const p = run.props.get();
      const nextChecked = indeterminate.get() ? true : !checked.get();
      if (!run.props.isProvided('checked')) {
        checked.set(nextChecked, 'reason: menu checkbox toggle');
      }
      if (!run.props.isProvided('indeterminate')) {
        indeterminate.set(false, 'reason: menu checkbox clear indeterminate');
      }
      syncCheckedA11y();
      const itemValue = p.value ?? '';
      run.expose.emit('checkedChange', { checked: nextChecked, value: itemValue, reason });
      run.expose.emit('select', { value: itemValue, reason });
      const shouldClose = run.props.isProvided('closeOnCommit')
        ? !!p.closeOnCommit
        : run.props.isProvided('closeOnSelect')
          ? !!p.closeOnSelect
          : false;
      if (shouldClose) requestParentClose(run, 'item.select', reason);
    });
    def.event.on('pointer.move', (run, event) => {
      if (disabled.get()) return;
      const parentCtx = readParent(run);
      const panelCtx = readPanel(run);
      const subCtx = readSub(run);
      const levelOpen = subCtx
        ? subCtx.open && subCtx.parentOpen
        : parentCtx
          ? isParentOpen(parentCtx, panelCtx)
          : false;
      if (!levelOpen) return;
      if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
      focus.focusSelf({ reason: 'pointer', preventScroll: true });
    });
  }

  function radioGroupSetup(def: DefHandle<MenuRadioGroupProps, MenuRadioGroupExposes>): RenderFn {
    def.anatomy.claim(family, { role: 'radioGroup' });
    def.anatomy.claim(radioGroupFamily, { role: 'root' });
    def.props.define({
      value: { type: 'string', empty: 'fallback' },
      defaultValue: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
      a11yLabel: { type: 'string', empty: 'fallback' },
    });
    def.props.setDefaults({ defaultValue: '', disabled: false, a11yLabel: '' });
    const value = def.state.string('value', '');
    const disabled = def.state.bool('disabled', false);
    const label = def.state.string('label', '');
    const accessible = asAccessible();
    accessible.role('group');
    accessible.name(label);
    accessible.state('disabled', disabled);
    def.expose.state('value', value);
    def.expose.state('disabled', disabled);
    def.expose.event('valueChange', { payload: 'json' });

    let published: MenuRadioGroupContext = { value: '', disabled: false };
    def.context.provide(radioGroupContext, published);
    let currentRun: RunHandle<MenuRadioGroupProps> | null = null;

    const publish = (run: RunHandle<MenuRadioGroupProps>) => {
      const next: MenuRadioGroupContext = { value: value.get(), disabled: disabled.get() };
      if (next.value === published.value && next.disabled === published.disabled) return;
      published = next;
      run.context.update(radioGroupContext, next);
    };

    def.expose.method('requestValue', (nextValue: string, reason = 'programmatic') => {
      const run = currentRun;
      if (!run || disabled.get() || !nextValue) return false;
      if (!run.props.isProvided('value')) {
        value.set(nextValue, 'reason: menu radio group select');
      }
      publish(run);
      run.expose.emit('valueChange', { value: nextValue, reason });
      return true;
    });

    const sync = (run: RunHandle<MenuRadioGroupProps>, initial = false) => {
      currentRun = run;
      const p = run.props.get();
      const parentCtx = readParent(run);
      if (initial || run.props.isProvided('value')) {
        value.set(
          run.props.isProvided('value') ? (p.value ?? '') : (p.defaultValue ?? ''),
          'reason: menu radio group value sync'
        );
      }
      const isDisabled = !!p.disabled || (parentCtx ? isParentDisabled(parentCtx) : false);
      disabled.set(isDisabled, 'reason: menu radio group disabled');
      label.set(p.a11yLabel ?? '', 'reason: menu radio group label');
      publish(run);
    };

    def.context.subscribe(parentContext, (run) => sync(run));
    def.lifecycle.onCreated((run) => sync(run, true));
    def.lifecycle.onMounted((run) => sync(run));
    def.lifecycle.onUnmounted(() => {
      currentRun = null;
    });
    def.props.watchAll((run) => sync(run));
    return (renderer) => [renderer.r.slot()];
  }

  function radioItemSetup(def: DefHandle<MenuRadioItemProps, MenuRadioItemExposes>): void {
    if (useParentCollection) {
      asCollectionItem().configure({
        family,
        role: 'item',
        getMeta: (run) => {
          const p = run.props.get();
          return {
            value: p.value ?? '',
            textValue: p.textValue ?? '',
            disabled: !!p.disabled,
          };
        },
      });
    } else {
      def.anatomy.claim(family, { role: 'item' });
    }
    def.anatomy.claim(radioGroupFamily, { role: 'radioItem' });
    asTrigger();
    def.props.define({
      value: { type: 'string', empty: 'fallback' },
      textValue: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
      closeOnCommit: { type: 'boolean', empty: 'fallback' },
      closeOnSelect: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ value: '', textValue: '', disabled: false });
    const focus = asFocusable<MenuRadioItemProps>();
    focus.configure({ disabled: false });
    const checked = def.state.bool('checked', false);
    const disabled = def.state.bool('disabled', false);
    const accessible = asAccessible();
    accessible.role('menuitemradio');
    accessible.nameFromContent();
    accessible.state('checked', checked);
    accessible.state('disabled', disabled);
    def.expose.state('checked', checked);
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', (options) => {
      if (focusableWhenDisabled || !disabled.get()) focus.focusSelf(options);
    });
    def.expose.event('select', { payload: 'json' });

    let currentRun: RunHandle<MenuRadioItemProps> | null = null;
    (def.expose.method as (name: string, fn: () => unknown) => void)('__menuItem', () => {
      const sub = currentRun ? readSub(currentRun) : null;
      return {
        menuValue: currentRun ? (readPanel(currentRun)?.value ?? '') : '',
        disabled: disabled.get(),
        text: currentRun?.props.get().textValue || currentRun?.props.get().value || '',
        inSub: !!sub?.subId,
        isSubTrigger: false,
      };
    });
    (def.expose.method as (name: string, fn: () => string) => void)('__subOwnerId', () =>
      currentRun ? (readSub(currentRun)?.subId ?? '') : ''
    );

    const sync = (run: RunHandle<MenuRadioItemProps>) => {
      currentRun = run;
      const p = run.props.get();
      const parentCtx = readParent(run);
      const panelCtx = readPanel(run);
      const subCtx = readSub(run);
      const groupCtx = run.context.tryRead(radioGroupContext);
      const itemVal = p.value ?? '';
      checked.set(!!itemVal && groupCtx?.value === itemVal, 'reason: menu radio item checked');
      const isDisabled =
        !!p.disabled ||
        !!groupCtx?.disabled ||
        !!subCtx?.disabled ||
        (parentCtx ? isParentDisabled(parentCtx) : false);
      disabled.set(isDisabled, 'reason: menu radio item disabled');
      focus.setDisabled(focusableWhenDisabled ? false : isDisabled);
      const levelOpen = subCtx
        ? subCtx.open && subCtx.parentOpen
        : parentCtx
          ? isParentOpen(parentCtx, panelCtx)
          : false;
      focus.setNavParticipation(levelOpen ? 'auto' : 'none');
    };

    def.context.subscribe(parentContext, sync);
    if (panelContext) def.context.trySubscribe(panelContext, sync);
    def.context.trySubscribe(subContext, sync);
    def.context.trySubscribe(radioGroupContext, sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.lifecycle.onUnmounted(() => {
      currentRun = null;
    });
    def.props.watchAll(sync);
    def.event.onGlobal('key.down', (_run, event) => {
      if (event.key === ' ' && focus.focused.get() && !disabled.get()) {
        event.control.requestDefaultActionPrevention({
          reason: `${slug}.radio-item-space`,
          source: `base-${slug}-radio-item`,
        });
      }
    });
    def.event.on('press.commit', (run, ev) => {
      if (disabled.get()) return;
      const parentCtx = readParent(run);
      const panelCtx = readPanel(run);
      const subCtx = readSub(run);
      const levelOpen = subCtx
        ? subCtx.open && subCtx.parentOpen
        : parentCtx
          ? isParentOpen(parentCtx, panelCtx)
          : false;
      if (!levelOpen) return;
      const reason: MenuExtensionFocusReason = ev?.key ? 'keyboard' : 'pointer';
      const p = run.props.get();
      const itemValue = p.value ?? '';
      const groupRoot = run.anatomy.partsOf(radioGroupFamily, 'root')[0];
      const req = groupRoot?.getExpose('requestValue');
      if (typeof req === 'function') req(itemValue, reason);
      run.expose.emit('select', { value: itemValue, reason });
      const shouldClose = run.props.isProvided('closeOnCommit')
        ? !!p.closeOnCommit
        : run.props.isProvided('closeOnSelect')
          ? !!p.closeOnSelect
          : false;
      if (shouldClose) requestParentClose(run, 'item.select', reason);
    });
    def.event.on('pointer.move', (run, event) => {
      if (disabled.get()) return;
      const parentCtx = readParent(run);
      const panelCtx = readPanel(run);
      const subCtx = readSub(run);
      const levelOpen = subCtx
        ? subCtx.open && subCtx.parentOpen
        : parentCtx
          ? isParentOpen(parentCtx, panelCtx)
          : false;
      if (!levelOpen) return;
      if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
      focus.focusSelf({ reason: 'pointer', preventScroll: true });
    });
  }

  function subSetup(def: DefHandle<MenuSubProps, MenuSubExposes>): RenderFn {
    const subId = `pui-${slug}-sub-${++extensionSeq}`;
    def.anatomy.claim(family, { role: 'sub' });
    def.anatomy.claim(subFamily, { role: 'root' });
    def.props.define({
      open: { type: 'boolean', empty: 'fallback' },
      defaultOpen: { type: 'boolean', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ defaultOpen: false, disabled: false });
    const open = def.state.bool('open', false);
    def.expose.state('open', open);
    def.expose.event('openChange', { payload: 'json' });

    let parentSubId = '';
    let lastReason: string | null = null;
    let lastFocusReason: MenuExtensionFocusReason | null = null;
    let lastEntry: 'first' | 'last' | null = null;
    let entrySeq = 0;
    let currentRun: RunHandle<MenuSubProps> | null = null;
    let published: MenuSubContext = {
      subId,
      parentSubId: '',
      open: false,
      controlled: false,
      disabled: false,
      parentOpen: false,
      requestReason: null,
      requestFocusReason: null,
      requestEntry: null,
      entrySeq: 0,
    };
    def.context.provide(subContext, published);

    (def.expose.method as (name: string, fn: () => string) => void)('__subId', () => subId);
    (def.expose.method as (name: string, fn: () => string) => void)(
      '__parentSubId',
      () => parentSubId
    );

    const effectiveParent = (run: RunHandle<MenuSubProps>) => {
      const parentCtx = readParent(run);
      const panelCtx = readPanel(run);
      const ancestorSub = run.context.tryReadAncestor(subContext);
      parentSubId = ancestorSub?.subId ?? '';
      const baseOpen = parentCtx ? isParentOpen(parentCtx, panelCtx) : false;
      const baseDisabled = parentCtx ? isParentDisabled(parentCtx) : false;
      const parentOpen = ancestorSub
        ? baseOpen && ancestorSub.open && ancestorSub.parentOpen
        : baseOpen;
      const parentDisabled = baseDisabled || !!ancestorSub?.disabled;
      return { parentOpen, parentDisabled };
    };

    const publish = (run: RunHandle<MenuSubProps>) => {
      const p = run.props.get();
      const { parentOpen, parentDisabled } = effectiveParent(run);
      const isDisabled = !!p.disabled || parentDisabled;
      const controlled = run.props.isProvided('open');
      if (!parentOpen && open.get() && !controlled) {
        open.set(false, 'reason: menu submenu parent closed');
        lastReason = 'parent.close';
        lastFocusReason = null;
        lastEntry = null;
      }
      const next: MenuSubContext = {
        subId,
        parentSubId,
        open: open.get(),
        controlled,
        disabled: isDisabled,
        parentOpen,
        requestReason: lastReason,
        requestFocusReason: lastFocusReason,
        requestEntry: lastEntry,
        entrySeq,
      };
      if (JSON.stringify(next) === JSON.stringify(published)) return;
      published = next;
      run.context.update(subContext, next);
    };

    const closeSiblingSubs = (run: RunHandle<MenuSubProps>) => {
      for (const part of run.anatomy.partsOf(family, 'sub')) {
        const getId = part.getExpose('__subId');
        const getParentId = part.getExpose('__parentSubId');
        const otherId = typeof getId === 'function' ? getId() : '';
        const otherParentId = typeof getParentId === 'function' ? getParentId() : '';
        if (!otherId || otherId === subId || otherParentId !== parentSubId) continue;
        const otherOpen = (part.getExpose('open') as { get?(): boolean } | undefined)?.get?.();
        if (otherOpen) {
          const closeFn = part.getExpose('close');
          if (typeof closeFn === 'function') closeFn('sibling.open');
        }
      }
    };

    const requestOpen = (req: MenuSubOpenRequest): boolean => {
      const run = currentRun;
      if (!run) return false;
      const p = run.props.get();
      const { parentOpen, parentDisabled } = effectiveParent(run);
      const isDisabled = !!p.disabled || parentDisabled;
      if (req.open && (isDisabled || !parentOpen)) return false;
      const alreadyOpen = open.get();
      if (req.open === alreadyOpen && !req.entry) return false;
      lastReason = req.reason;
      lastFocusReason = req.focusReason;
      lastEntry = req.open ? (req.entry ?? null) : null;
      if (req.open && req.entry) entrySeq += 1;
      if (req.open) closeSiblingSubs(run);
      if (!run.props.isProvided('open')) {
        open.set(req.open, `reason: menu submenu ${req.reason}`);
      }
      publish(run);
      if (req.open !== alreadyOpen) {
        run.expose.emit('openChange', {
          open: req.open,
          reason: req.reason,
          focusReason: req.focusReason,
        });
      }
      return true;
    };

    def.expose.method('requestOpen', requestOpen);
    def.expose.method('openSub', (reason = 'programmatic') => {
      requestOpen({ open: true, reason, focusReason: 'programmatic', entry: 'first' });
    });
    def.expose.method('close', (reason = 'programmatic') => {
      requestOpen({ open: false, reason, focusReason: 'programmatic', entry: null });
    });
    def.expose.method('toggle', (reason = 'programmatic') => {
      requestOpen({
        open: !open.get(),
        reason,
        focusReason: 'programmatic',
        entry: !open.get() ? 'first' : null,
      });
    });

    const sync = (run: RunHandle<MenuSubProps>, initial = false) => {
      currentRun = run;
      const p = run.props.get();
      if (initial || run.props.isProvided('open')) {
        open.set(
          run.props.isProvided('open') ? !!p.open : !!p.defaultOpen,
          'reason: menu submenu owner open'
        );
      }
      publish(run);
    };

    def.context.subscribe(parentContext, (run) => sync(run));
    if (panelContext) def.context.trySubscribe(panelContext, (run) => sync(run));
    def.context.trySubscribeAncestor(subContext, (run) => sync(run));
    def.lifecycle.onCreated((run) => sync(run, true));
    def.lifecycle.onMounted((run) => sync(run));
    def.lifecycle.onUnmounted(() => {
      currentRun = null;
    });
    def.props.watchAll((run) => sync(run));
    return (renderer) => [renderer.r.slot()];
  }

  function subTriggerSetup(def: DefHandle<MenuSubTriggerProps, MenuSubTriggerExposes>): void {
    if (useParentCollection) {
      asCollectionItem().configure({
        family,
        role: 'item',
        getMeta: (run) => {
          const p = run.props.get();
          return {
            value: p.value ?? '',
            textValue: p.textValue ?? '',
            disabled: !!p.disabled,
          };
        },
      });
    } else {
      def.anatomy.claim(family, { role: 'item' });
    }
    def.anatomy.claim(subFamily, { role: 'trigger' });
    asTrigger();
    def.props.define({
      value: { type: 'string', empty: 'fallback' },
      textValue: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ value: '', textValue: '', disabled: false });
    const focus = asFocusable<MenuSubTriggerProps>();
    focus.configure({ disabled: false });
    const expanded = def.state.bool('expanded', false);
    const disabled = def.state.bool('disabled', false);
    const hasPopup = def.state.string('hasPopup', 'menu');
    const controls = def.state.string('controls', '');
    const accessible = asAccessible();
    accessible.role('menuitem');
    accessible.nameFromContent();
    accessible.state('disabled', disabled);
    accessible.state('expanded', expanded);
    accessible.state('hasPopup', hasPopup);
    accessible.relation('controls', { target: controls });
    def.expose.state('expanded', expanded);
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', (options) => {
      if (focusableWhenDisabled || !disabled.get()) focus.focusSelf(options);
    });

    let currentRun: RunHandle<MenuSubTriggerProps> | null = null;
    (def.expose.method as (name: string, fn: () => unknown) => void)('__menuItem', () => {
      const sub = currentRun ? readSub(currentRun) : null;
      return {
        menuValue: currentRun ? (readPanel(currentRun)?.value ?? '') : '',
        disabled: disabled.get(),
        text: currentRun?.props.get().textValue || currentRun?.props.get().value || '',
        inSub: !!sub?.parentSubId,
        isSubTrigger: true,
      };
    });
    (def.expose.method as (name: string, fn: () => string) => void)('__subOwnerId', () =>
      currentRun ? (readSub(currentRun)?.parentSubId ?? '') : ''
    );
    if (parentHandlesSubmenuArrowRight) {
      (def.expose.method as (name: string, fn: () => void) => void)('__enterSubmenu', () => {
        if (currentRun && focus.focused.get() && !disabled.get())
          requestSubOpen(currentRun, true, 'arrow-right', 'keyboard', 'first');
      });
    }

    const sync = (run: RunHandle<MenuSubTriggerProps>) => {
      currentRun = run;
      const p = run.props.get();
      const subCtx = readSub(run);
      const isDisabled = !!p.disabled || !!subCtx?.disabled;
      disabled.set(isDisabled, 'reason: menu sub trigger disabled');
      expanded.set(!!(subCtx?.open && subCtx.parentOpen), 'reason: menu sub trigger expanded');
      controls.set(subCtx ? `${subCtx.subId}-content` : '', 'reason: menu sub trigger controls');
      focus.setDisabled(focusableWhenDisabled ? false : isDisabled);
      focus.setNavParticipation(subCtx?.parentOpen ? 'auto' : 'none');
    };

    def.context.subscribe(parentContext, sync);
    if (panelContext) def.context.trySubscribe(panelContext, sync);
    def.context.trySubscribe(subContext, sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.lifecycle.onUnmounted(() => {
      currentRun = null;
    });
    def.props.watchAll(sync);

    def.event.on('press.commit', (run, ev) => {
      if (disabled.get()) return;
      const reason: MenuExtensionFocusReason = ev?.key ? 'keyboard' : 'pointer';
      requestSubOpen(run, true, 'trigger', reason, 'first');
    });
    def.event.on('pointer.enter', (run) => {
      if (disabled.get()) return;
      const subCtx = readSub(run);
      if (!subCtx?.parentOpen) return;
      requestSubOpen(run, true, 'pointer', 'pointer', null);
    });
    def.event.on('pointer.move', (run, event) => {
      if (disabled.get()) return;
      const subCtx = readSub(run);
      if (!subCtx?.parentOpen) return;
      if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
      focus.focusSelf({ reason: 'pointer', preventScroll: true });
    });
    def.event.onGlobal('key.down', (run, event) => {
      if (!focus.focused.get() || disabled.get()) return;
      if (event.key === ' ') {
        event.control.requestDefaultActionPrevention({
          reason: `${slug}.sub-trigger-space`,
          source: `base-${slug}-sub-trigger`,
        });
      }
      if (event.key === 'ArrowRight' && !parentHandlesSubmenuArrowRight) {
        event.control.requestDefaultActionPrevention({
          reason: `${slug}.sub-trigger-open`,
          source: `base-${slug}-sub-trigger`,
        });
        requestSubOpen(run, true, 'arrow-right', 'keyboard', 'first');
      }
    });
  }

  function subContentSetup(def: DefHandle<MenuSubContentProps, MenuSubContentExposes>): void {
    def.anatomy.claim(family, { role: 'subContent' });
    def.anatomy.claim(subFamily, { role: 'content' });
    def.props.define({
      side: { type: 'enum', empty: 'fallback', options: ['top', 'right', 'bottom', 'left'] },
      align: { type: 'enum', empty: 'fallback', options: ['start', 'center', 'end'] },
      sideOffset: { type: 'number', empty: 'fallback' },
      alignOffset: { type: 'number', empty: 'fallback' },
      avoidCollisions: { type: 'boolean', empty: 'fallback' },
      collisionPadding: { type: 'number', empty: 'fallback' },
    });
    def.props.setDefaults({
      side: 'right',
      align: 'start',
      sideOffset: 4,
      alignOffset: 0,
      avoidCollisions: true,
      collisionPadding: 0,
    });
    const contentId = def.state.string('subContentId', '');
    const orientation = def.state.string('subOrientation', 'vertical');
    const open = def.state.bool('open', false);
    const accessible = asAccessible();
    accessible.id(contentId);
    accessible.role('menu');
    accessible.state('orientation', orientation);
    def.expose.state('open', open);

    const focusScope = asFocusScope<MenuSubContentProps>();
    focusScope.configure({ entry: 'manual', restore: 'none' });
    const focusRoving = asFocusRoving<MenuSubContentProps>();
    focusRoving.configure({
      navigation: 'arrow',
      orientation: 'vertical',
      entry: 'manual',
      loop: true,
    });
    def.expose.method('focusFirst', () =>
      focusRoving.focusFirst({ defer: true, preventScroll: true })
    );
    def.expose.method('focusLast', () =>
      focusRoving.focusLast({ defer: true, preventScroll: true })
    );
    def.expose.method('focusNext', () => focusRoving.focusNext());
    def.expose.method('focusPrev', () => focusRoving.focusPrev());

    const overlay = asOverlay<MenuSubContentProps>();
    overlay.configure({
      closeOnEscape: true,
      closeOnOutsidePress: false,
      closeOnFocusOutside: false,
      // A SubContent never samples pointer presses of its own. Entering the
      // Boundary stack without observing would make it the outside-press owner
      // and silently swallow every genuine outside press while a Submenu is
      // open, so the parent menu could not dismiss. The parent Content boundary
      // already classifies portaled SubContent presses as inside through linked
      // proto parents, so it stays the owner and its close cascades here.
      boundaryStack: false,
      restore: 'none',
      entry: 'manual',
      placement: 'right',
      align: 'start',
      sideOffset: 4,
      alignOffset: 0,
      anchored: true,
      strategy: 'fixed',
      avoidCollisions: true,
      collisionBoundary: 'clippingAncestors',
      collisionPadding: 0,
      portal: true,
      modal: false,
      layerRole: `${slug}-sub-content`,
    });
    const transition = asTransition();
    transition.configure({ enterDuration: 0, leaveDuration: 0 });
    overlay.bindPresence({
      enter: transition.controls.enter,
      leave: transition.controls.leave,
      present: transition.isPresent,
    });

    let mountedRun: RunHandle<MenuSubContentProps> | null = null;
    let currentSub: MenuSubContext | null = null;
    let lastHandledEntrySeq = 0;

    const getOwnedItems = (run: RunHandle<MenuSubContentProps>) => {
      const subId = currentSub?.subId ?? '';
      if (!subId) return [];
      return run.anatomy.order.partsOf(family, 'item').flatMap((part) => {
        const ownerGetter = part.getExpose('__subOwnerId');
        const ownerId = typeof ownerGetter === 'function' ? ownerGetter() : '';
        if (ownerId !== subId) return [];
        const focusedState = part.getExpose('focused') as { get?(): boolean } | undefined;
        const disabledState = part.getExpose('disabled') as { get?(): boolean } | undefined;
        const menuMetaGetter = part.getExpose('__menuItem');
        const menuMeta = typeof menuMetaGetter === 'function' ? menuMetaGetter() : null;
        const colGetter = part.getExpose('getCollectionItem');
        const colMeta = typeof colGetter === 'function' ? colGetter() : null;
        const text = String(
          (menuMeta as { text?: string } | null)?.text ||
            (colMeta as { textValue?: string; value?: string } | null)?.textValue ||
            (colMeta as { value?: string } | null)?.value ||
            ''
        );
        const focusSelf = part.getExpose('focusSelf') as
          | ((options?: { reason?: MenuExtensionFocusReason }) => void)
          | null;
        return [
          {
            part,
            focused: !!focusedState?.get?.(),
            disabled: !!disabledState?.get?.(),
            text,
            focusSelf,
          },
        ];
      });
    };

    useTypeaheadNavigation({
      isEnabled: (run) => open.get() && getOwnedItems(run).some((entry) => entry.focused),
      getEntries: (run) =>
        getOwnedItems(run).filter((entry) => !entry.disabled && !!entry.focusSelf),
      getCurrentIndex: (_run, entries) => entries.findIndex((entry) => entry.focused),
      getText: (entry) => entry.text,
      onMatch: (_run, entry) => entry.focusSelf?.({ reason: 'keyboard' }),
    });

    const focusSubTrigger = (run: RunHandle<MenuSubContentProps>) => {
      const trigger = run.anatomy.partsOf(subFamily, 'trigger')[0];
      const focusSelf = trigger?.getExpose('focusSelf');
      if (typeof focusSelf === 'function') focusSelf({ reason: 'keyboard' });
    };

    const syncPosition = (run: RunHandle<MenuSubContentProps>) => {
      const p = run.props.get();
      overlay.updatePosition({
        placement: p.side ?? 'right',
        align: p.align ?? 'start',
        sideOffset: p.sideOffset ?? 4,
        alignOffset: p.alignOffset ?? 0,
        avoidCollisions: p.avoidCollisions !== false,
        collisionPadding: p.collisionPadding ?? 0,
        strategy: 'fixed',
        collisionBoundary: 'clippingAncestors',
      });
    };

    const updateOpen = (run: RunHandle<MenuSubContentProps>, ctx: MenuSubContext | null) => {
      const wasOpen = open.get();
      currentSub = ctx;
      contentId.set(ctx ? `${ctx.subId}-content` : '', 'reason: menu sub content id');
      const nextOpen = !!(ctx?.open && ctx.parentOpen && !ctx.disabled);
      open.set(nextOpen, 'reason: menu sub content open');
      if (nextOpen) {
        overlay.openOverlay('submenu.open');
        if (!wasOpen) {
          focusScope.activate({ reason: ctx?.requestFocusReason ?? 'programmatic' });
        }
        if (ctx && ctx.requestEntry && ctx.entrySeq !== lastHandledEntrySeq) {
          lastHandledEntrySeq = ctx.entrySeq;
          if (ctx.requestEntry === 'last') {
            focusRoving.focusLast({
              defer: true,
              preventScroll: true,
              reason: ctx.requestFocusReason ?? 'keyboard',
            });
          } else {
            focusRoving.focusFirst({
              defer: true,
              preventScroll: true,
              reason: ctx.requestFocusReason ?? 'keyboard',
            });
          }
        }
        return;
      }
      if (wasOpen) focusScope.deactivate({ reason: ctx?.requestFocusReason ?? 'programmatic' });
      overlay.close('submenu.close');
      if (wasOpen && (ctx?.requestReason === 'escape' || ctx?.requestReason === 'arrow-left')) {
        focusSubTrigger(run);
      }
    };

    def.context.trySubscribe(subContext, (run, next) => updateOpen(run, next));
    def.lifecycle.onCreated((run) => {
      syncPosition(run);
      updateOpen(run, readSub(run));
    });
    def.lifecycle.onMounted((run) => {
      mountedRun = run;
      const trigger = run.anatomy.partsOf(subFamily, 'trigger')[0];
      if (trigger) overlay.registerAnchorPart(trigger);
      syncPosition(run);
      updateOpen(run, readSub(run));
    });
    def.lifecycle.onUnmounted(() => {
      mountedRun = null;
      currentSub = null;
    });
    def.props.watch(
      ['side', 'align', 'sideOffset', 'alignOffset', 'avoidCollisions', 'collisionPadding'],
      syncPosition
    );

    overlay.open.watch((_run, event) => {
      if (event.type !== 'next' || event.next || event.reason !== 'escape') return;
      const run = mountedRun;
      const ctx = currentSub;
      if (!run || !ctx?.open) return;
      requestSubOpen(run, false, 'escape', 'keyboard');
      if (currentSub?.open) overlay.openOverlay('controlled.sync');
    });

    def.event.onGlobal('key.down', (run, event) => {
      if (mountedRun !== run || !open.get() || event.key !== 'ArrowLeft') return;
      if (!getOwnedItems(run).some((entry) => entry.focused)) return;
      event.control.requestDefaultActionPrevention({
        reason: `${slug}.sub-content-close`,
        source: `base-${slug}-sub-content`,
      });
      requestSubOpen(run, false, 'arrow-left', 'keyboard');
    });

    def.rule({
      when: (w) => w.state(transition.isPresent).eq(false),
      intent: (i) => i.feedback.style.use(tw('hidden')),
    });
  }

  const groupHook = defineAsHook<MenuGroupProps, MenuGroupExposes, MenuGroupAsHookContract>({
    name: `as-${slug}-group`,
    setup: groupSetup,
  });
  const labelHook = defineAsHook<MenuLabelProps, MenuLabelExposes, MenuLabelAsHookContract>({
    name: `as-${slug}-label`,
    setup: labelSetup,
  });
  const separatorHook = defineAsHook<
    MenuSeparatorProps,
    MenuSeparatorExposes,
    MenuSeparatorAsHookContract
  >({
    name: `as-${slug}-separator`,
    setup: separatorSetup,
  });
  const checkboxItemHook = defineAsHook<
    MenuCheckboxItemProps,
    MenuCheckboxItemExposes,
    MenuCheckboxItemAsHookContract
  >({
    name: `as-${slug}-checkbox-item`,
    setup: checkboxItemSetup,
  });
  const radioGroupHook = defineAsHook<
    MenuRadioGroupProps,
    MenuRadioGroupExposes,
    MenuRadioGroupAsHookContract
  >({
    name: `as-${slug}-radio-group`,
    setup: radioGroupSetup,
  });
  const radioItemHook = defineAsHook<
    MenuRadioItemProps,
    MenuRadioItemExposes,
    MenuRadioItemAsHookContract
  >({
    name: `as-${slug}-radio-item`,
    setup: radioItemSetup,
  });
  const subHook = defineAsHook<MenuSubProps, MenuSubExposes, MenuSubAsHookContract>({
    name: `as-${slug}-sub`,
    setup: subSetup,
  });
  const subTriggerHook = defineAsHook<
    MenuSubTriggerProps,
    MenuSubTriggerExposes,
    MenuSubTriggerAsHookContract
  >({
    name: `as-${slug}-sub-trigger`,
    setup: subTriggerSetup,
  });
  const subContentHook = defineAsHook<
    MenuSubContentProps,
    MenuSubContentExposes,
    MenuSubContentAsHookContract
  >({
    name: `as-${slug}-sub-content`,
    setup: subContentSetup,
  });

  return {
    groupScopeFamily,
    radioGroupFamily,
    subFamily,
    subContext,
    groupHook,
    labelHook,
    separatorHook,
    checkboxItemHook,
    radioGroupHook,
    radioItemHook,
    subHook,
    subTriggerHook,
    subContentHook,
    group: definePrototype({ name: `base-${slug}-group`, setup: groupSetup }),
    label: definePrototype({ name: `base-${slug}-label`, setup: labelSetup }),
    separator: definePrototype({ name: `base-${slug}-separator`, setup: separatorSetup }),
    checkboxItem: definePrototype({
      name: `base-${slug}-checkbox-item`,
      setup: checkboxItemSetup,
    }),
    radioGroup: definePrototype({ name: `base-${slug}-radio-group`, setup: radioGroupSetup }),
    radioItem: definePrototype({ name: `base-${slug}-radio-item`, setup: radioItemSetup }),
    sub: definePrototype({ name: `base-${slug}-sub`, setup: subSetup }),
    subTrigger: definePrototype({ name: `base-${slug}-sub-trigger`, setup: subTriggerSetup }),
    subContent: definePrototype({
      name: `base-${slug}-sub-content`,
      setup(def) {
        subContentSetup(def);
        def.feedback.style.use(tw('absolute z-40'));
      },
    }),
  };
}
