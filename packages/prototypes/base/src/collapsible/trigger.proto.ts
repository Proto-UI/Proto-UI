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
  rejectDuplicateCollapsibleTrigger,
  requestCollapsibleOpen,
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
      const lastSource = def.state.define<'pointer' | 'keyboard'>('lastSource', {
        initialize: () => 'pointer',
      });
      const suppressCommit = def.state.define<boolean>('suppressCommit', {
        initialize: () => false,
      });
      const focus = asFocusable();
      focus.configure({ disabled });
      const context = def.context.consumeOptional(COLLAPSIBLE_CONTEXT);
      const sync = def.action('syncContext', (run) => {
        rejectDuplicateCollapsibleTrigger(run);
        const next = run.get(context);
        const nextOpen = next.kind === 'some' ? next.value.open : false;
        const nextDisabled = next.kind === 'some' ? next.value.disabled : false;
        run.set(expanded, nextOpen);
        run.set(disabled, nextDisabled || run.get(props.disabled));
        if (run.get(disabled)) {
          run.set(hovered, false);
          run.set(pressed, false);
        }
      });
      def.observe([context, props.disabled], sync);
      def.lifecycle.onCreated(sync);
      const activate = def.action('activate', (run) => {
        run.set(pressed, false);
        if (run.get(suppressCommit)) {
          run.set(suppressCommit, false);
          run.set(lastSource, 'pointer');
          return;
        }
        if (run.get(disabled)) {
          run.set(lastSource, 'pointer');
          return;
        }
        const next = run.get(context);
        if (next.kind === 'none') {
          run.set(lastSource, 'pointer');
          return;
        }
        const reason = run.get(lastSource);
        run.set(lastSource, 'pointer');
        requestCollapsibleOpen(run, !next.value.open, reason);
      });
      const onKeyDown = def.action<[KeyFacts], void>('onKeyDown', (run, event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
          run.set(suppressCommit, true);
          return;
        }
        run.set(suppressCommit, false);
        run.set(lastSource, 'keyboard');
      });
      const clear = def.action('clearTransient', (run) => {
        run.set(hovered, false);
        run.set(pressed, false);
        run.set(lastSource, 'pointer');
        run.set(suppressCommit, false);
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
      def.event.on('key.down', onKeyDown);
      def.event.onGlobal(
        'key.down',
        def.action('onGlobalKeyDown', () => {}),
        {
          preventDefault: (read, event) =>
            !read.get(disabled) &&
            read.get(focus.focused) &&
            event.key === ' ' &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey,
        }
      );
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
          run.set(lastSource, 'pointer');
          run.set(suppressCommit, false);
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
  name: 'base-collapsible-trigger',
  setup() {
    asCollapsibleTrigger();
    return (r) => r.slot();
  },
});

export default collapsibleTrigger;
