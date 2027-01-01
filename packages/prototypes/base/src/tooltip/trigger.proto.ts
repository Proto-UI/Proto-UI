import {
  asAccessible,
  asFocusable,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type Focusable,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { TOOLTIP_CONTEXT, TOOLTIP_FAMILY } from './authoring';

export type TooltipTrigger = {
  disabled: StateHandle<boolean>;
  hovered: StateHandle<boolean>;
  focused: Focusable['focused'];
  focusVisible: Focusable['focusVisible'];
};

export const asTooltipTrigger: AsHook<TooltipTrigger> = defineAsHook<TooltipTrigger>({
  name: 'as-tooltip-trigger',
  setup(def) {
    def.anatomy.claim(TOOLTIP_FAMILY, { role: 'trigger' });
    const props = def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const context = def.context.consumeOptional(TOOLTIP_CONTEXT);
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    const contentPresent = def.state.define<boolean>('contentPresent', { initialize: () => false });
    const owner = def.state.define<string>('interactionOwner', { initialize: () => '' });
    const focus = asFocusable();
    focus.configure({ disabled });
    // The content can be there before the trigger. The subscription reports only what follows.
    def.lifecycle.onCreated(
      def.action('seekContent', (run) => {
        if (run.get(context).kind === 'none') return;
        run.set(contentPresent, run.anatomy.order.partsOf(TOOLTIP_FAMILY, 'content').length > 0);
      })
    );
    def.anatomy.subscribeParts(TOOLTIP_FAMILY, 'content', (run, parts) => {
      run.set(contentPresent, parts.length > 0);
    });
    const description = def.derive<string>('description', (read) => {
      const facts = read.get(context);
      return facts.kind === 'some' && facts.value.open && read.get(contentPresent) ? 'content' : '';
    });
    asAccessible().relation('describedBy', {
      target: { kind: 'part', family: TOOLTIP_FAMILY, role: 'content', key: description },
      mode: 'append',
    });

    const notify = (run: ActionContext, reason: string) => {
      const roots = run.anatomy.order.partsOf(TOOLTIP_FAMILY, 'root');
      if (roots.length === 0) return;
      const id = run.anatomy.order.idOfSelf(TOOLTIP_FAMILY);
      if (id === '') return;
      run.set(owner, id);
      roots.at(0).call('__updateTriggerInteraction', id, reason);
    };
    const release = (run: ActionContext) => {
      run.set(hovered, false);
      const id = run.get(owner);
      if (id === '') return;
      run.set(owner, '');
      const roots = run.anatomy.order.partsOf(TOOLTIP_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('__releaseInteraction', 'trigger', id);
    };
    def.lifecycle.onUnmounted(def.action('releaseTrigger', (run) => release(run)));
    const sync = def.action('syncDisabled', (run) => {
      const facts = run.get(context);
      const next = run.get(props.disabled) || (facts.kind === 'some' && facts.value.disabled);
      run.set(disabled, next);
      if (next) release(run);
    });
    def.observe([props.disabled, context], sync);
    def.lifecycle.onCreated(sync);
    def.event.on(
      'pointer.enter',
      def.action('pointerEnter', (run) => {
        if (run.get(disabled)) return;
        run.set(hovered, true);
        notify(run, 'trigger.pointerenter');
      })
    );
    def.event.on(
      'pointer.leave',
      def.action('pointerLeave', (run) => {
        run.set(hovered, false);
        if (!run.get(disabled)) notify(run, 'trigger.pointerleave');
      })
    );
    def.observe(
      focus.focused,
      def.action('focusChanged', (run) => {
        if (!run.get(disabled))
          notify(run, run.get(focus.focused) ? 'trigger.focus' : 'trigger.blur');
      })
    );
    def.expose.state('disabled', disabled);
    def.expose.state('hovered', hovered);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', focus.focusSelf);
    return { disabled, hovered, focused: focus.focused, focusVisible: focus.focusVisible };
  },
});

const tooltipTrigger = definePrototype({
  name: 'base-tooltip-trigger',
  setup() {
    asTooltipTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tooltipTrigger;
