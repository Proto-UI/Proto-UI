import {
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type KeyFacts,
} from '@proto.ui/core/authoring';
import { TOOLBAR_CONTEXT, TOOLBAR_FAMILY } from './shared';
import type { ToolbarButtonHookResult } from './types';

export const asToolbarButton: AsHook<ToolbarButtonHookResult> =
  defineAsHook<ToolbarButtonHookResult>({
    name: 'as-toolbar-button',
    setup(def) {
      def.anatomy.claim(TOOLBAR_FAMILY, { role: 'button' });
      asTrigger();

      const props = def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        value: { type: 'string', default: '', empty: 'fallback' },
      });

      const disabled = def.state.define<boolean>('disabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const active = def.state.define<boolean>('active', {
        initialize: () => false,
      });

      const focus = asFocusable();
      focus.configure({ disabled });
      focus.roving({ active });

      const context = def.context.consumeOptional(TOOLBAR_CONTEXT);
      const action = def.expose.event<{ value: string }>('action');

      const syncFromContext = (run: ActionContext) => {
        const consumed = run.get(context);
        const prevDisabled = run.get(disabled);
        if (consumed.kind === 'none') {
          run.set(disabled, run.get(props.disabled));
          run.set(active, false);
          return;
        }
        const nextDisabled = consumed.value.disabled || run.get(props.disabled);
        run.set(disabled, nextDisabled);
        const ownId = run.anatomy.order.idOfSelf(TOOLBAR_FAMILY);
        const isActive = !nextDisabled && ownId !== '' && consumed.value.current === ownId;
        run.set(active, isActive);
        if (nextDisabled !== prevDisabled || (!nextDisabled && consumed.value.current === '')) {
          const roots = run.anatomy.order.partsOf(TOOLBAR_FAMILY, 'root');
          if (roots.length > 0) roots.at(0).call('setCurrent', '');
        }
      };

      const syncContext = def.action('syncContext', (run) => {
        syncFromContext(run);
      });

      def.observe([context, props.disabled], syncContext);
      def.lifecycle.onCreated(syncContext);
      def.anatomy.subscribeParts(TOOLBAR_FAMILY, 'root', (run, parts) => {
        if (parts.length === 0) {
          run.set(active, false);
          return;
        }
        syncFromContext(run);
      });

      const onFocus = def.action('onFocus', (run) => {
        if (!run.get(focus.focused) || run.get(disabled)) return;
        const consumed = run.get(context);
        if (consumed.kind === 'none') return;
        const ownId = run.anatomy.order.idOfSelf(TOOLBAR_FAMILY);
        if (ownId === '') return;
        const roots = run.anatomy.order.partsOf(TOOLBAR_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('setCurrent', ownId);
      });
      def.observe(focus.focused, onFocus);

      const activate = def.action('activate', (run) => {
        if (run.get(disabled)) return;
        const consumed = run.get(context);
        if (consumed.kind === 'some') {
          const ownId = run.anatomy.order.idOfSelf(TOOLBAR_FAMILY);
          if (ownId !== '') {
            const roots = run.anatomy.order.partsOf(TOOLBAR_FAMILY, 'root');
            if (roots.length > 0) roots.at(0).call('setCurrent', ownId);
          }
        }
        run.emit(action, { value: run.get(props.value) });
      });

      const a11y = asAccessible();
      a11y.role('button');
      a11y.nameFromContent();
      a11y.state('disabled', disabled);
      a11y.action('activate', activate);

      def.event.onGlobal(
        'key.down',
        def.action<[KeyFacts], void>('onKeyDown', () => {}),
        {
          preventDefault: (read, event) =>
            !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
        }
      );
      def.event.on('press.commit', activate);

      def.expose.state('disabled', disabled);
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.method('focusSelf', focus.focusSelf);

      return {
        disabled,
        focused: focus.focused,
        focusVisible: focus.focusVisible,
        focusSelf: focus.focusSelf,
        action,
      };
    },
  });

const toolbarButton = definePrototype({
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
  name: 'base-toolbar-button',
  setup() {
    asToolbarButton();
    return (r) => r.slot();
  },
});

export default toolbarButton;
