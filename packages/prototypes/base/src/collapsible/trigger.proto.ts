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
  COLLAPSIBLE_CONTEXT,
  COLLAPSIBLE_FAMILY,
  requestCollapsibleOpen,
  type CollapsibleContextValue,
} from './shared';
import type { CollapsibleTriggerHookResult } from './types';

export const asCollapsibleTrigger: AsHook<CollapsibleTriggerHookResult> =
  defineAsHook<CollapsibleTriggerHookResult>({
    name: 'as-collapsible-trigger',
    setup(def) {
      def.anatomy.claim(COLLAPSIBLE_FAMILY, { role: 'trigger' });
      asTrigger();
      const props = def.props.define({ disabled: { type: 'boolean', default: false } });
      const expanded = def.state.define<boolean>('expanded', { initialize: () => false });
      const disabled = def.state.define<boolean>('disabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
      const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
      const focus = asFocusable();
      focus.configure({ disabled });
      const context = def.context.consume(COLLAPSIBLE_CONTEXT);
      const sync = def.action('syncContext', (run) => {
        const next: CollapsibleContextValue = run.get(context);
        run.set(expanded, next.open);
        run.set(disabled, next.disabled || run.get(props.disabled));
        if (run.get(disabled)) {
          run.set(hovered, false);
          run.set(pressed, false);
        }
      });
      def.observe([context, props.disabled], sync);
      def.lifecycle.onCreated(sync);
      const activate = def.action('activate', (run) => {
        if (run.get(disabled)) return;
        run.set(pressed, false);
        requestCollapsibleOpen(run, !run.get(expanded), 'pointer');
      });
      const keyActivate = def.action<[KeyFacts], void>('keyActivate', (run, event) => {
        if (run.get(disabled) || !run.get(focus.focused) || event.key !== ' ') return;
        requestCollapsibleOpen(run, !run.get(expanded), 'keyboard');
      });
      const clear = def.action('clearTransient', (run) => {
        run.set(hovered, false);
        run.set(pressed, false);
      });
      const accessible = asAccessible();
      accessible.role('button');
      accessible.nameFromContent();
      accessible.part(COLLAPSIBLE_FAMILY, { key: 'content' });
      accessible.relation('controls', {
        target: { kind: 'part', family: COLLAPSIBLE_FAMILY, role: 'content', key: 'content' },
      });
      accessible.state('expanded', expanded);
      accessible.state('disabled', disabled);
      accessible.action('activate', activate);
      def.event.onGlobal('key.down', keyActivate, {
        preventDefault: (read, event) =>
          !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
      });
      def.event.on('press.commit', activate);
      def.event.on(
        'pointer.enter',
        def.action('pointerEnter', (run) => {
          if (!run.get(disabled)) run.set(hovered, true);
        })
      );
      def.event.on(
        'pointer.down',
        def.action('pointerDown', (run) => {
          if (!run.get(disabled)) run.set(pressed, true);
        })
      );
      def.event.on(
        'pointer.up',
        def.action('pointerUp', (run) => run.set(pressed, false))
      );
      def.event.on('pointer.leave', clear);
      def.event.on('pointer.cancel', clear);
      def.event.on('press.cancel', clear);
      def.lifecycle.onUnmounted(clear);
      def.expose.state('expanded', expanded);
      def.expose.state('disabled', disabled);
      def.expose.state('hovered', hovered);
      def.expose.state('pressed', pressed);
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.method('focusSelf', focus.focusSelf);
      return {
        expanded,
        disabled,
        hovered,
        pressed,
        focused: focus.focused,
        focusVisible: focus.focusVisible,
        focusSelf: focus.focusSelf,
      };
    },
  });

const collapsibleTrigger = definePrototype({
  name: 'base-collapsible-trigger',
  setup() {
    asCollapsibleTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default collapsibleTrigger;
