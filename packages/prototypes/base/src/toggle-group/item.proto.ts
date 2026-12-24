import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type AsHook,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { TOGGLE_GROUP_CONTEXT, TOGGLE_GROUP_FAMILY } from './shared';
import type { ToggleGroupItemHookResult } from './types';

export const asToggleGroupItem: AsHook<ToggleGroupItemHookResult> =
  defineAsHook<ToggleGroupItemHookResult>({
    name: 'as-toggle-group-item',
    setup(def) {
      def.anatomy.claim(TOGGLE_GROUP_FAMILY, { role: 'item' });
      asTrigger();
      const props = def.props.define({
        value: { type: 'string', default: '', empty: 'fallback' },
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
      });

      const disabled = def.state.define<boolean>('disabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const active = def.state.define<boolean>('active', { initialize: () => false });
      const rovingActive = def.state.define<boolean>('rovingActive', {
        initialize: () => false,
      });

      const focus = asFocusable();
      focus.configure({ disabled });
      focus.roving({ active: rovingActive, selected: active });

      const context = def.context.consumeOptional(TOGGLE_GROUP_CONTEXT);

      const syncContext = def.action('syncContext', (run) => {
        const consumed = run.get(context);
        const off = run.get(props.disabled) || (consumed.kind === 'some' && consumed.value.disabled);
        run.set(disabled, off);
        run.set(
          active,
          consumed.kind === 'some' && consumed.value.value.includes(run.get(props.value))
        );
        const ownId = run.anatomy.order.idOfSelf(TOGGLE_GROUP_FAMILY);
        const isCurrent =
          consumed.kind === 'some' &&
          ownId !== '' &&
          consumed.value.current.kind === 'some' &&
          consumed.value.current.value === ownId;
        run.set(rovingActive, isCurrent);
      });

      const notifyReconcile = def.action('notifyReconcile', (run) => {
        const roots = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('reconcileSelection');
      });

      def.observe([context, props.value, props.disabled], syncContext);
      def.observe([props.value, props.disabled], notifyReconcile);
      def.lifecycle.onCreated(syncContext);

      const onFocus = def.action('onFocus', (run) => {
        if (!run.get(focus.focused) || run.get(disabled)) return;
        const ownId = run.anatomy.order.idOfSelf(TOGGLE_GROUP_FAMILY);
        if (ownId === '') return;
        const roots = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('setCurrent', ownId);
      });
      def.observe(focus.focused, onFocus);

      const activate = def.action('activate', (run) => {
        if (run.get(disabled)) return;
        const value = run.get(props.value);
        if (value === '') return;
        const roots = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'root');
        if (roots.length === 0) return;
        roots.at(0).call('requestToggle', value);
      });

      const accessible = asAccessible();
      accessible.role('button');
      accessible.nameFromContent();
      accessible.state('pressed', active);
      accessible.state('disabled', disabled);
      accessible.action('activate', activate);
      asControlLabel().target(activate);

      def.event.onGlobal(
        'key.down',
        def.action<[KeyFacts], void>('onKeyDown', () => {}),
        {
          preventDefault: (read, event) =>
            !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
        }
      );
      def.event.on('press.commit', activate);

      def.expose.state('active', active);
      def.expose.state('disabled', disabled);
      def.expose.state('value', props.value);
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.method('focusSelf', focus.focusSelf);

      return {
        active,
        disabled,
        focused: focus.focused,
        focusVisible: focus.focusVisible,
        focusSelf: focus.focusSelf,
      };
    },
  });

const toggleGroupItem = definePrototype({
  name: 'base-toggle-group-item',
  setup() {
    asToggleGroupItem();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toggleGroupItem;
