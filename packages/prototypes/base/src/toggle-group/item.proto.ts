import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  list,
  type ActionContext,
  type AsHook,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { TOGGLE_GROUP_CONTEXT, TOGGLE_GROUP_FAMILY } from './shared';

export { TOGGLE_GROUP_FAMILY } from './shared';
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
      const ownIdState = def.state.define<string>('ownId', { initialize: () => '' });

      const focus = asFocusable();
      focus.configure({ disabled });
      focus.roving({ active: rovingActive, selected: active });

      const context = def.context.consumeOptional(TOGGLE_GROUP_CONTEXT);

      const applyContext = (run: ActionContext) => {
        const consumed = run.get(context);
        const off =
          run.get(props.disabled) || (consumed.kind === 'some' && consumed.value.disabled);
        run.set(disabled, off);
        const itemValue = run.get(props.value);
        const selected = consumed.kind === 'some' ? consumed.value.value : [];
        run.set(active, list.contains(selected, itemValue));
        const storedOwnId = run.get(ownIdState);
        const ownId =
          storedOwnId === '' && consumed.kind === 'some'
            ? run.anatomy.order.idOfSelf(TOGGLE_GROUP_FAMILY)
            : storedOwnId;
        if (storedOwnId === '' && consumed.kind === 'some' && ownId !== '')
          run.set(ownIdState, ownId);
        const isCurrent =
          consumed.kind === 'some' &&
          ownId !== '' &&
          consumed.value.current.kind === 'some' &&
          consumed.value.current.value === ownId;
        run.set(rovingActive, isCurrent);
      };

      const syncContext = def.action('syncContext', (run) => applyContext(run));

      const notifyReconcile = def.action('notifyReconcile', (run) => {
        if (run.get(ownIdState) === '') return;
        const roots = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('reconcileSelection');
      });

      const clearOwnership = (run: ActionContext) => {
        run.set(ownIdState, '');
        run.set(rovingActive, false);
      };
      const markDetached = def.action('markDetached', (run) => clearOwnership(run));

      def.observe([context, props.value, props.disabled], syncContext);
      def.observe([props.value, props.disabled], notifyReconcile);
      def.lifecycle.onCreated(syncContext);
      def.lifecycle.onUnmounted(markDetached);
      def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'item', (run, parts) => {
        if (parts.length === 0) {
          clearOwnership(run);
          return;
        }
        run.set(ownIdState, run.anatomy.order.idOfSelf(TOGGLE_GROUP_FAMILY));
        applyContext(run);
      });

      const onFocus = def.action('onFocus', (run) => {
        if (!run.get(focus.focused) || run.get(disabled)) return;
        const ownId = run.get(ownIdState);
        if (ownId === '') return;
        const roots = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('setCurrent', ownId);
      });
      def.observe(focus.focused, onFocus);

      const activate = def.action('activate', (run) => {
        if (run.get(disabled)) return;
        const value = run.get(props.value);
        if (value === '' || run.get(ownIdState) === '') return;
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
  name: 'base-toggle-group-item',
  setup() {
    asToggleGroupItem();
    return (r) => r.slot();
  },
});

export default toggleGroupItem;
