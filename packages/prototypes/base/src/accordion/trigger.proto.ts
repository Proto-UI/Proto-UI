import {
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type KeyFacts,
  type PressCommitFacts,
} from '@proto.ui/core/authoring';
import {
  ACCORDION_CONTEXT,
  ACCORDION_FAMILY,
  ACCORDION_ITEM_CONTEXT,
  ACCORDION_ITEM_FAMILY,
} from './shared';
import type { AccordionReason, AccordionTriggerHookResult } from './types';

/** Where a key moves among the headers: 0 stays, 1 and -1 step, 2 and -2 jump to an end. */
function headerMove(key: string, horizontal: boolean, rtl: boolean): number {
  if (key === 'Home') return -2;
  if (key === 'End') return 2;
  if (!horizontal) return key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
  if (key === 'ArrowRight') return rtl ? -1 : 1;
  if (key === 'ArrowLeft') return rtl ? 1 : -1;
  return 0;
}

export const asAccordionTrigger: AsHook<AccordionTriggerHookResult> =
  defineAsHook<AccordionTriggerHookResult>({
    name: 'as-accordion-trigger',
    setup(def) {
      def.anatomy.claim(ACCORDION_FAMILY, { role: 'trigger' });
      def.anatomy.claim(ACCORDION_ITEM_FAMILY, { role: 'trigger' });
      asTrigger();
      const group = def.context.consumeOptional(ACCORDION_CONTEXT);
      const item = def.context.consumeOptional(ACCORDION_ITEM_CONTEXT);
      const expanded = def.derive('expanded', (read) => {
        const own = read.get(item);
        return own.kind === 'some' && own.value.open;
      });
      const collapseBlocked = def.derive('collapseBlocked', (read) => {
        const own = read.get(item);
        return own.kind === 'some' && own.value.collapseBlocked;
      });
      const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
      const horizontal = def.state.define<boolean>('horizontal', { initialize: () => false });
      const rtl = def.state.define<boolean>('rtl', { initialize: () => false });
      const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
      const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
      // Enter that is held down repeats. Only its first press counts.
      const repeating = def.state.define<boolean>('repeating', { initialize: () => false });
      const focus = asFocusable();
      focus.configure({ disabled });

      const clear = def.action('clearTransient', (run) => {
        run.set(hovered, false);
        run.set(pressed, false);
      });
      const sync = def.action('syncContext', (run) => {
        const root = run.get(group);
        run.set(horizontal, root.kind === 'some' && root.value.orientation === 'horizontal');
        run.set(rtl, root.kind === 'some' && root.value.direction === 'rtl');
        const own = run.get(item);
        run.set(disabled, own.kind === 'some' && own.value.disabled);
        if (!run.get(disabled)) return;
        run.set(hovered, false);
        run.set(pressed, false);
      });
      def.observe([group, item], sync);
      def.lifecycle.onCreated(sync);
      def.lifecycle.onUnmounted(clear);

      const request = (run: ActionContext, reason: AccordionReason) => {
        const own = run.get(item);
        if (own.kind === 'none' || run.get(group).kind === 'none') return;
        run.anatomy.order
          .partsOf(ACCORDION_FAMILY, 'root')
          .at(0)
          .call('requestOpen', own.value.value, !own.value.open, reason);
      };
      const commit = def.action<[PressCommitFacts], void>('commit', (run, event) => {
        run.set(pressed, false);
        if (
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          (event.key === 'Enter' && run.get(repeating))
        )
          return;
        request(run, event.key === '' ? 'pointer' : 'keyboard');
      });
      const activate = def.action('activate', (run) => request(run, 'programmatic'));
      const move = def.action<[KeyFacts], void>('moveFocus', (run, event) => {
        run.set(repeating, event.repeat);
        const root = run.get(group);
        const delta = headerMove(event.key, run.get(horizontal), run.get(rtl));
        if (
          delta === 0 ||
          root.kind === 'none' ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey
        )
          return;
        if (run.get(disabled) || !run.get(focus.focused)) return;
        const headers = run.anatomy.order
          .partsOf(ACCORDION_FAMILY, 'trigger')
          .where('disabled', false);
        const next =
          delta === -2
            ? 0
            : delta === 2
              ? headers.length - 1
              : headers.step(headers.indexOfState('focused', true), delta, root.value.loop);
        if (next >= 0) headers.at(next).focusSelf({ reason: 'keyboard' });
      });

      const accessible = asAccessible();
      accessible.role('button');
      accessible.nameFromContent();
      accessible.part(ACCORDION_ITEM_FAMILY, { key: 'panel' });
      accessible.relation('controls', {
        target: { kind: 'part', family: ACCORDION_ITEM_FAMILY, role: 'content', key: 'panel' },
      });
      accessible.state('expanded', expanded);
      accessible.state(
        'disabled',
        def.derive('unavailable', (read) => read.get(disabled) || read.get(collapseBlocked))
      );
      accessible.action('activate', activate);

      def.event.on('press.commit', commit);
      def.event.on('key.down', move, {
        preventDefault: (read, event) =>
          !read.get(disabled) &&
          read.get(focus.focused) &&
          !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) &&
          (event.key === ' ' || headerMove(event.key, read.get(horizontal), read.get(rtl)) !== 0),
      });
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

      def.expose.state('expanded', expanded);
      def.expose.state('disabled', disabled);
      def.expose.state('collapseBlocked', collapseBlocked);
      def.expose.state('hovered', hovered);
      def.expose.state('pressed', pressed);
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.method('focusSelf', focus.focusSelf);
      return {
        expanded,
        disabled,
        collapseBlocked,
        rtl,
        hovered,
        pressed,
        focused: focus.focused,
        focusVisible: focus.focusVisible,
      };
    },
  });

const accordionTrigger = definePrototype({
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
  name: 'base-accordion-trigger',
  setup() {
    asAccordionTrigger();
    return (r) => r.slot();
  },
});

export default accordionTrigger;
