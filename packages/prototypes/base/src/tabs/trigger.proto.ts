import {
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type AsHook,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import {
  TABS_AUTHORING_CONTEXT,
  TABS_FAMILY,
  TABS_HOLD_CONTEXT,
  type TabsContextValue,
} from './shared';
import type { TabsTriggerHookResult } from './types';

export const asTabsTrigger: AsHook<TabsTriggerHookResult> = defineAsHook<TabsTriggerHookResult>({
  name: 'as-tabs-trigger',
  setup(def) {
    def.anatomy.claim(TABS_FAMILY, { role: 'trigger' });
    asTrigger();
    const props = def.props.define({
      value: { type: 'string', default: '' },
      disabled: { type: 'boolean', default: false },
    });
    const selected = def.state.define<boolean>('selected', { initialize: () => false });
    const active = def.state.define<boolean>('active', { initialize: () => false });
    const relationshipKey = def.state.define<string>('relationshipKey', {
      initialize: (read) => read.get(props.value),
    });
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
    const focus = asFocusable();
    focus.configure({ disabled: props.disabled });
    const context = def.context.consume(TABS_AUTHORING_CONTEXT);
    const hand = def.context.consumeOptional(TABS_HOLD_CONTEXT);
    const click = def.expose.event<void>('click');
    const sync = def.action('syncContext', (run) => {
      const next: TabsContextValue = run.get(context);
      const own = run.get(props.value);
      const isDisabled = run.get(props.disabled);
      const currentActive = next.activeValue === '' ? next.value : next.activeValue;
      run.set(relationshipKey, own);
      run.set(selected, own !== '' && own === next.value);
      run.set(disabled, isDisabled);
      run.set(active, own !== '' && own === currentActive && !isDisabled);
      if (isDisabled) {
        run.set(hovered, false);
        run.set(pressed, false);
      }
    });
    const notifyValidation = def.action('notifyValidation', (run) => {
      const roots = run.anatomy.order.partsOf(TABS_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('validateSelection');
    });
    def.observe([context, props.value, props.disabled], sync);
    def.observe([props.value, props.disabled], notifyValidation);
    const relabel = def.action('relabel', (run) => {
      const roots = run.anatomy.order.partsOf(TABS_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('relabel');
    });
    def.observe(props.value, relabel);
    def.lifecycle.onCreated(sync);
    focus.roving({ selected, active });

    const requestSelection = def.action('requestSelection', (run) => {
      if (run.get(disabled)) return;
      const value = run.get(props.value);
      if (value === '') return;
      const roots = run.anatomy.order.partsOf(TABS_FAMILY, 'root');
      if (roots.length === 0) return;
      run.emit(click, undefined);
      roots.at(0).call('requestValue', value);
    });
    const onFocus = def.action('onFocus', (run) => {
      if (!run.get(focus.focused) || run.get(disabled)) return;
      const next = run.get(props.value);
      if (next === '') return;
      const roots = run.anatomy.order.partsOf(TABS_FAMILY, 'root');
      if (roots.length === 0) return;
      roots.at(0).call('setActiveValue', next);
      const nextContext = run.get(context);
      // Where a press may become a drag, it selects on release, not when it brings the focus.
      const hold = run.get(hand);
      if (run.get(pressed) && hold.kind === 'some' && hold.value.draggable) return;
      if (nextContext.activationMode === 'automatic' && next !== nextContext.value) {
        roots.at(0).call('requestValue', next);
      }
    });
    def.observe(focus.focused, onFocus);

    const underHand = def.derive('underHand', (read) => {
      const hold = read.get(hand);
      return (
        hold.kind === 'some' && hold.value.over !== '' && hold.value.over === read.get(props.value)
      );
    });
    const marked = def.derive('marked', (read) => {
      const hold = read.get(hand);
      return hold.kind === 'some' && hold.value.over !== ''
        ? read.get(underHand)
        : read.get(selected);
    });

    const accessible = asAccessible();
    accessible.part(TABS_FAMILY, { key: relationshipKey });
    accessible.role('tab');
    accessible.nameFromContent();
    accessible.state('selected', selected);
    accessible.state('disabled', disabled);
    accessible.relation('controls', {
      target: { kind: 'part', family: TABS_FAMILY, role: 'content', key: relationshipKey },
    });
    accessible.action('activate', requestSelection);
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('onKeyDown', () => {}),
      {
        preventDefault: (read, event) =>
          !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
      }
    );
    def.event.on('press.commit', requestSelection);
    // The list moves the mark to the trigger under a hand, and back unless that is chosen.
    const letGo = def.action('letGo', (run) => {
      const lists = run.anatomy.order.partsOf(TABS_FAMILY, 'list');
      if (lists.length > 0) lists.at(0).call('letGo');
    });
    def.event.on('press.commit', letGo);
    def.event.on('press.cancel', letGo);
    def.event.on('pointer.cancel', letGo);
    def.event.on(
      'pointer.enter',
      def.action('pointerEnter', (run) => {
        if (!run.get(disabled)) run.set(hovered, true);
      })
    );
    const clear = def.action('clearTransient', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    });
    def.event.on('pointer.leave', clear);
    def.event.on('pointer.cancel', clear);
    def.event.on('press.cancel', clear);
    def.event.on(
      'pointer.down',
      def.action('pointerDown', (run) => {
        if (run.get(disabled)) return;
        run.set(pressed, true);
        const lists = run.anatomy.order.partsOf(TABS_FAMILY, 'list');
        if (lists.length > 0) lists.at(0).call('take', run.get(props.value));
      })
    );
    def.event.on(
      'pointer.up',
      def.action('pointerUp', (run) => run.set(pressed, false))
    );
    def.lifecycle.onUnmounted(clear);

    def.expose.state('value', props.value);
    def.expose.state('disabled', disabled);
    def.expose.state('selected', selected);
    def.expose.state('focused', focus.focused);
    def.expose.state('hovered', hovered);
    def.expose.state('pressed', pressed);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.action('activate', requestSelection);
    def.expose.method('focusSelf', focus.focusSelf);
    return {
      disabled,
      hovered,
      focused: focus.focused,
      focusVisible: focus.focusVisible,
      pressed,
      selected,
      marked,
      underHand,
      focusSelf: focus.focusSelf,
      click,
    };
  },
});

const tabsTrigger = definePrototype({
  name: 'base-tabs-trigger',
  setup() {
    asTabsTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tabsTrigger;
