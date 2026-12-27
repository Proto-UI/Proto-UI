import { defineAsHook, definePrototype, type DefHandle } from '@proto.ui/core';
import { asAccessible, asCollectionItem } from '@proto.ui/hooks';
import { setupDropdownCommand } from './command';
import {
  DROPDOWN_CONTEXT,
  DROPDOWN_EXTENSIONS,
  DROPDOWN_ITEM_AUTHORING_CONTEXT,
  DROPDOWN_ITEM_CONTEXT,
  DROPDOWN_FAMILY,
  requestDropdownOpen,
  type DropdownFocusReason,
} from './shared';
import type { DropdownItemAsHookContract, DropdownItemExposes, DropdownItemProps } from './types';

function setupDropdownItem(def: DefHandle<DropdownItemProps, DropdownItemExposes>): void {
  const accessible = asAccessible();
  // P-BASE-DROPDOWN-MENU-ITEM-DISABLED: disabled menu items remain focusable.
  const command = setupDropdownCommand(def, 'dropdown item', { focusableWhenDisabled: true });
  const active = def.state.bool('active', false);
  def.context.provide(DROPDOWN_ITEM_CONTEXT, { active: false, disabled: false });
  def.context.provide(DROPDOWN_ITEM_AUTHORING_CONTEXT, { active: false, disabled: false });
  const collectionItem = asCollectionItem();
  collectionItem.configure({
    family: DROPDOWN_FAMILY,
    getMeta: (run) => {
      const props = run.props.get();
      return {
        value: props.value ?? '',
        textValue: props.textValue ?? '',
        disabled: !!props.disabled,
      };
    },
  });

  def.props.define({
    disabled: { type: 'boolean', empty: 'fallback' },
    value: { type: 'string', empty: 'fallback' },
    textValue: { type: 'string', empty: 'fallback' },
    closeOnCommit: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({ disabled: false, value: '', textValue: '' });

  // P-BASE-DROPDOWN-MENU-ITEM-A11Y
  accessible.role('menuitem');
  accessible.nameFromContent();
  accessible.state('disabled', command.disabled);
  accessible.action('activate', { event: 'select' });
  def.expose.state('active', active);
  def.expose.event('select', { payload: 'json' });

  let currentRun: any = null;
  const readDropdownContext = (run: any) => {
    try {
      return run.context.read(DROPDOWN_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  const updateDropdownContext = (run: any, updater: (prev: any) => any) => {
    try {
      run.context.update(DROPDOWN_CONTEXT, updater);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return;
      throw error;
    }
  };
  const readSub = (run: any) => {
    try {
      return run.context.tryRead(DROPDOWN_EXTENSIONS.subContext);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  (def.expose.method as (name: string, fn: () => string) => void)('__subOwnerId', () =>
    currentRun ? (readSub(currentRun)?.subId ?? '') : ''
  );

  const isLevelOpen = (run: any, ctx: { open?: boolean }) => {
    const subCtx = readSub(run);
    return subCtx ? subCtx.open && subCtx.parentOpen : ctx.open !== false;
  };

  const syncDisabled = (run: any) => {
    currentRun = run;
    const ctx = readDropdownContext(run);
    const subCtx = readSub(run);
    command.syncDisabled(!!run.props.get().disabled || !!ctx?.disabled || !!subCtx?.disabled);
    command.setNavParticipation(ctx && isLevelOpen(run, ctx) ? 'auto' : 'none');
  };
  const syncActive = (
    run: any,
    ctx: { open?: boolean; activeValue?: string } | null,
    ownValue: string
  ) => {
    const nextActive =
      !!ctx &&
      isLevelOpen(run, ctx) &&
      (command.focused.get() || (!!ownValue && ownValue === (ctx.activeValue ?? '')));
    active.set(nextActive, 'reason: dropdown active sync');
    command.setRovingStatus({ active: nextActive });
    run.context.update(DROPDOWN_ITEM_CONTEXT, {
      active: nextActive,
      disabled: command.disabled.get(),
    });
    if (currentRun) {
      run.context.update(DROPDOWN_ITEM_AUTHORING_CONTEXT, {
        active: nextActive,
        disabled: command.disabled.get(),
      });
    }
  };
  def.context.subscribe(DROPDOWN_CONTEXT, (run, next) => {
    syncDisabled(run);
    syncActive(run, next, run.props.get().value ?? '');
  });
  def.context.trySubscribe(DROPDOWN_EXTENSIONS.subContext, (run) => {
    syncDisabled(run);
    syncActive(run, readDropdownContext(run), run.props.get().value ?? '');
  });
  const syncFromCurrent = (run: any) => {
    syncDisabled(run);
    syncActive(run, readDropdownContext(run), run.props.get().value ?? '');
  };
  def.lifecycle.onMounted(syncFromCurrent);
  def.lifecycle.onUpdated(syncFromCurrent);
  def.lifecycle.onUnmounted(() => {
    currentRun = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    currentRun = null;
  });
  def.props.watch(['value', 'disabled'], (run, next) => {
    syncDisabled(run);
    syncActive(run, readDropdownContext(run), next.value ?? '');
  });

  const updateActiveValue = (run: any) => {
    const ownValue = run.props.get().value ?? '';
    if (!ownValue) return;
    active.set(true, 'reason: dropdown item interaction => active');
    command.setRovingStatus({ active: true });
    updateDropdownContext(run, (prev: any) =>
      prev.activeValue === ownValue ? prev : { ...prev, activeValue: ownValue }
    );
  };

  def.event.on('press.commit', (run, ev) => {
    // P-BASE-DROPDOWN-MENU-ITEM-SELECT, P-BASE-DROPDOWN-MENU-ITEM-DISABLED
    if (command.disabled.get()) return;
    const ctx = readDropdownContext(run);
    if (!ctx || !isLevelOpen(run, ctx)) return;
    const reason: DropdownFocusReason = ev?.key ? 'keyboard' : 'pointer';
    const value = run.props.get().value ?? '';
    updateActiveValue(run);
    run.expose.emit('select', { value, reason });
    const closeOnCommit = run.props.isProvided('closeOnCommit')
      ? !!run.props.get().closeOnCommit
      : ctx.closeOnItemCommit;
    if (closeOnCommit) requestDropdownOpen(run, false, 'item.select', reason);
  });

  command.focused.watch((run, event) => {
    if (event.type !== 'next') return;
    if (event.next) {
      // Disabled items are intentionally included in menu focus navigation.
      // The shared Command observes only disabled props; this callback still
      // runs on the Item owner whose props include the optional value.
      const ownValue = (run.props.get() as Readonly<DropdownItemProps>).value ?? '';
      if (ownValue) {
        updateActiveValue(run);
      } else {
        // A value is optional. Clear the old valued navigation target and
        // publish this observed focus to passive descendants without inventing
        // a collection value or treating hover as a second focus owner.
        updateDropdownContext(run, (prev) =>
          prev.activeValue ? { ...prev, activeValue: '' } : prev
        );
        syncActive(run, readDropdownContext(run), ownValue);
      }
      return;
    }
    const currentRun = run as any;
    syncActive(currentRun, readDropdownContext(currentRun), currentRun.props.get().value ?? '');
  });
  def.event.on('pointer.move', (run, event) => {
    const ctx = readDropdownContext(run);
    if (
      !ctx ||
      !isLevelOpen(run, ctx) ||
      ctx.disabled ||
      run.props.get().disabled ||
      command.disabled.get()
    )
      return;
    // P-BASE-DROPDOWN-MENU-ITEM-POINTER-FOCUS: let the existing Focus owner
    // hand off the old row, including its family paint and passive Shortcut.
    // Repeated movement also restores pointer navigation after a keyboard move.
    if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
    command.focusSelf({ reason: 'pointer', preventScroll: true });
  });
}

// P-BASE-DROPDOWN-MENU-ITEM-AUTHORING-ENTRIES
export const asDropdownItem = defineAsHook<
  DropdownItemProps,
  DropdownItemExposes,
  DropdownItemAsHookContract
>({
  name: 'as-dropdown-item',
  setup: setupDropdownItem,
});

const dropdownItem = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-dropdown-item',
  setup: setupDropdownItem,
});

export default dropdownItem;
