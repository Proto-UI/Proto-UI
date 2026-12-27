import {
  asFocusable,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type ReadHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { HOVER_CARD_CONTEXT, HOVER_CARD_FAMILY } from './shared';

export type HoverCardTriggerHookResult = {
  disabled: StateHandle<boolean>;
  hovered: StateHandle<boolean>;
  focused: ReadHandle<boolean>;
  focusVisible: ReadHandle<boolean>;
};

export const asHoverCardTrigger: AsHook<HoverCardTriggerHookResult> =
  defineAsHook<HoverCardTriggerHookResult>({
    name: 'as-hover-card-trigger',
    setup(def) {
      // P-BASE-HOVER-CARD-TRIGGER-ROLE, P-BASE-HOVER-CARD-TRIGGER-NO-BUTTON-DEPENDENCY
      def.anatomy.claim(HOVER_CARD_FAMILY, { role: 'trigger' });
      const props = def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
      });
      const rootContext = def.context.consumeOptional(HOVER_CARD_CONTEXT);
      const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
      const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
      const partId = def.state.define<string>('interactionPartId', { initialize: () => '' });
      const rootPartId = def.state.define<string>('rootPartId', { initialize: () => '' });
      const focus = asFocusable();
      focus.configure({ disabled });

      const markRootTriggerHover = (run: ActionContext, id: string, flag: boolean): void => {
        const roots = run.anatomy.order.partsOf(HOVER_CARD_FAMILY, 'root');
        if (roots.length === 0) return;
        const root = roots.at(0);
        const rootId = root.id();
        if (run.get(rootPartId) !== rootId) run.set(rootPartId, rootId);
        root.call('__markTriggerHover', id, flag);
      };
      const markRootTriggerFocus = (run: ActionContext, id: string, flag: boolean): void => {
        const roots = run.anatomy.order.partsOf(HOVER_CARD_FAMILY, 'root');
        if (roots.length === 0) return;
        const root = roots.at(0);
        const rootId = root.id();
        if (run.get(rootPartId) !== rootId) run.set(rootPartId, rootId);
        root.call('__markTriggerFocus', id, flag);
      };
      const clearRootTrigger = (run: ActionContext, id: string): void => {
        const roots = run.anatomy.order.partsOf(HOVER_CARD_FAMILY, 'root');
        if (roots.length === 0) return;
        const root = roots.at(0);
        const rootId = root.id();
        if (run.get(rootPartId) !== rootId) run.set(rootPartId, rootId);
        root.call('__clearTrigger', id);
      };
      const withdrawRootTrigger = (run: ActionContext): void => {
        const known = run.get(rootPartId);
        if (known === '') return;
        const roots = run.anatomy.order.partsOf(HOVER_CARD_FAMILY, 'root');
        if (roots.length === 0) return;
        const root = roots.at(0);
        if (root.id() !== known) return;
        root.call('__withdrawTrigger', run.get(partId));
      };

      const applyDisabled = (run: ActionContext): void => {
        // P-BASE-HOVER-CARD-TRIGGER-DISABLED
        const facts = run.get(rootContext);
        const rootDisabled = facts.kind === 'some' && facts.value.disabled;
        const nextDisabled = run.get(props.disabled) || rootDisabled;
        run.set(disabled, nextDisabled);
        if (!nextDisabled) return;
        run.set(hovered, false);
        if (facts.kind === 'some' && (facts.value.triggerHovered || facts.value.triggerFocused)) {
          clearRootTrigger(run, run.get(partId));
        }
      };
      const syncDisabled = def.action('syncDisabled', applyDisabled);

      const claimIdentity = def.action('claimIdentity', (run) => {
        const pid = run.anatomy.order.idOfSelf(HOVER_CARD_FAMILY);
        run.set(partId, pid);
        applyDisabled(run);
      });

      def.observe([props.disabled, rootContext], syncDisabled);
      def.lifecycle.onCreated(claimIdentity);

      const onFocus = def.action('focusChanged', (run) => {
        if (run.get(disabled)) return;
        markRootTriggerFocus(run, run.get(partId), run.get(focus.focused));
      });
      def.observe(focus.focused, onFocus);

      // P-BASE-HOVER-CARD-TRIGGER-INTERACTION
      def.event.on(
        'pointer.enter',
        def.action('pointerEnter', (run) => {
          if (run.get(disabled)) return;
          run.set(hovered, true);
          markRootTriggerHover(run, run.get(partId), true);
        })
      );
      def.event.on(
        'pointer.leave',
        def.action('pointerLeave', (run) => {
          if (run.get(disabled)) return;
          run.set(hovered, false);
          markRootTriggerHover(run, run.get(partId), false);
        })
      );

      const release = def.action('releaseInteraction', (run) => {
        run.set(hovered, false);
        withdrawRootTrigger(run);
      });
      def.lifecycle.onUnmounted(release);

      def.expose.state('disabled', disabled);
      def.expose.state('hovered', hovered);
      def.expose.state('focused', focus.focused);
      def.expose.state('focusVisible', focus.focusVisible);
      def.expose.method('focusSelf', focus.focusSelf);

      return {
        disabled,
        hovered,
        focused: focus.focused,
        focusVisible: focus.focusVisible,
      };
    },
  });

/*
 * P-BASE-HOVER-CARD-TRIGGER-NO-ACTIVATION: no click/press action is authored;
 * an application-provided link keeps ownership of navigation activation.
 */

const hoverCardTrigger = definePrototype({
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
  name: 'base-hover-card-trigger',
  setup() {
    asHoverCardTrigger();
    return (r) => r.slot();
  },
});

export default hoverCardTrigger;
