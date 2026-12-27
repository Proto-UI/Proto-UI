import {
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type Focusable,
  type KeyFacts,
  type PressCommitFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { DROPDOWN_AUTHORING_CONTEXT, DROPDOWN_FAMILY } from './authoring';

export type DropdownTriggerHookResult = {
  disabled: StateHandle<boolean>;
  hovered: StateHandle<boolean>;
  pressed: StateHandle<boolean>;
  focused: Focusable['focused'];
  focusVisible: Focusable['focusVisible'];
};

// P-BASE-DROPDOWN-MENU-TRIGGER-AUTHORING-ENTRIES
export const asDropdownTrigger: AsHook<DropdownTriggerHookResult> =
  defineAsHook<DropdownTriggerHookResult>({
    name: 'as-dropdown-trigger',
    setup(def) {
      // P-BASE-DROPDOWN-MENU-TRIGGER-COMMAND
      def.anatomy.claim(DROPDOWN_FAMILY, { role: 'trigger' });
      asTrigger();
      const props = def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
      });
      const disabled = def.state.define<boolean>('disabled', {
        initialize: (read) => read.get(props.disabled),
      });
      const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
      const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
      const expanded = def.state.define<boolean>('expanded', { initialize: () => false });
      const contentId = def.state.define<string>('contentId', { initialize: () => '' });
      const hasPopup = def.state.define<'menu'>('hasPopup', { initialize: () => 'menu' });
      const focus = asFocusable();
      focus.configure({ disabled });

      const context = def.context.consumeOptional(DROPDOWN_AUTHORING_CONTEXT);
      const sync = def.action('syncContext', (run) => {
        const menu = run.get(context);
        run.set(expanded, menu.kind === 'some' && menu.value.open);
        run.set(contentId, menu.kind === 'some' ? menu.value.contentId : '');
        run.set(disabled, run.get(props.disabled) || (menu.kind === 'some' && menu.value.disabled));
        if (run.get(disabled)) {
          run.set(hovered, false);
          run.set(pressed, false);
        }
      });
      def.observe([context, props.disabled], sync);
      def.lifecycle.onCreated(sync);

      const request = (
        run: ActionContext,
        open: boolean,
        reason: string,
        source: 'keyboard' | 'pointer',
        entry: '' | 'first' | 'last'
      ) => {
        const roots = run.anatomy.order.partsOf(DROPDOWN_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('requestFromTrigger', open, reason, source, entry);
      };
      // P-BASE-DROPDOWN-MENU-TRIGGER-REQUEST, P-BASE-DROPDOWN-MENU-TRIGGER-DISABLED
      const activate = def.action('activate', (run) => {
        run.set(pressed, false);
        const menu = run.get(context);
        if (run.get(disabled) || menu.kind === 'none') return;
        request(run, !menu.value.open, 'trigger.press', 'pointer', '');
      });
      const onCommit = def.action<[PressCommitFacts], void>('onPressCommit', (run, press) => {
        run.set(pressed, false);
        const menu = run.get(context);
        if (run.get(disabled) || menu.kind === 'none') return;
        if (press.key === 'Enter' || press.key === ' ')
          request(run, true, 'trigger.press', 'keyboard', 'first');
        else
          request(
            run,
            !menu.value.open,
            'trigger.press',
            press.key === '' ? 'pointer' : 'keyboard',
            ''
          );
      });
      // P-BASE-DROPDOWN-MENU-TRIGGER-A11Y
      const accessible = asAccessible();
      accessible.role('button');
      accessible.nameFromContent();
      accessible.state('disabled', disabled);
      accessible.state('expanded', expanded);
      accessible.state('hasPopup', hasPopup);
      accessible.relation('controls', { target: contentId });
      accessible.action('activate', activate);
      def.event.on('press.commit', onCommit);

      const onKeyDown = def.action<[KeyFacts], void>('onKeyDown', (run, event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        const menu = run.get(context);
        if (run.get(disabled) || menu.kind === 'none') return;
        const first = event.key === 'ArrowDown';
        if (!menu.value.open) {
          if (first) request(run, true, 'trigger.ArrowDown', 'keyboard', 'first');
          else request(run, true, 'trigger.ArrowUp', 'keyboard', 'last');
          return;
        }
        if (menu.value.activeValue !== '') return;
        const contents = run.anatomy.order.partsOf(DROPDOWN_FAMILY, 'content');
        if (contents.length === 0) return;
        if (first) contents.at(0).call('focusFirst');
        else contents.at(0).call('focusLast');
      });
      def.event.on('key.down', onKeyDown, {
        preventDefault: (read, event) =>
          !read.get(disabled) &&
          (event.key === 'ArrowDown' ||
            event.key === 'ArrowUp' ||
            (event.key === ' ' && read.get(focus.focused))),
      });

      const onFocus = def.action('onFocus', (run) => {
        const menu = run.get(context);
        if (!run.get(focus.focused) || menu.kind === 'none') return;
        if (!menu.value.open || menu.value.activeValue === '') return;
        const roots = run.anatomy.order.partsOf(DROPDOWN_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('clearActive');
      });
      def.observe(focus.focused, onFocus);

      // P-BASE-DROPDOWN-MENU-TRIGGER-TRANSIENT-CLEANUP
      const clear = def.action('clearTransient', (run) => {
        run.set(hovered, false);
        run.set(pressed, false);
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
      def.lifecycle.onUnmounted(clear);

      def.expose.state('disabled', disabled);
      def.expose.state('hovered', hovered);
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.state('pressed', pressed);
      def.expose.method('focusSelf', focus.focusSelf);
      return {
        disabled,
        hovered,
        pressed,
        focused: focus.focused,
        focusVisible: focus.focusVisible,
      };
    },
  });

const dropdownTrigger = definePrototype({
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
  name: 'base-dropdown-trigger',
  setup() {
    asDropdownTrigger();
    return (r) => r.slot();
  },
});

export default dropdownTrigger;
