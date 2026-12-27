import {
  defineAsHook,
  definePrototype,
  list,
  type ActionContext,
  type AsHook,
} from '@proto.ui/core/authoring';
import {
  ACCORDION_CONTEXT,
  ACCORDION_FAMILY,
  ACCORDION_ITEM_CONTEXT,
  ACCORDION_ITEM_FAMILY,
  rejectDuplicateContent,
  rejectDuplicateHeading,
  rejectDuplicateTrigger,
} from './shared';
import type { AccordionItemHookResult } from './types';

export const asAccordionItem: AsHook<AccordionItemHookResult> =
  defineAsHook<AccordionItemHookResult>({
    name: 'as-accordion-item',
    setup(def) {
      def.anatomy.claim(ACCORDION_FAMILY, { role: 'item' });
      def.anatomy.claim(ACCORDION_ITEM_FAMILY, { role: 'root' });
      const props = def.props.define({
        value: { type: 'string', default: '' },
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
      });
      const group = def.context.consumeOptional(ACCORDION_CONTEXT);
      const open = def.derive('open', (read) => {
        const root = read.get(group);
        return root.kind === 'some' && list.contains(root.value.openItems, read.get(props.value));
      });
      const disabled = def.derive('disabled', (read) => {
        const root = read.get(group);
        return read.get(props.disabled) || (root.kind === 'some' && root.value.disabled);
      });
      def.context.provide(ACCORDION_ITEM_CONTEXT, (read) => {
        const root = read.get(group);
        return {
          value: read.get(props.value),
          open: read.get(open),
          disabled: read.get(disabled),
          collapseBlocked:
            read.get(open) &&
            root.kind === 'some' &&
            !root.value.allowEmpty &&
            root.value.openCount === 1,
        };
      });

      const requireValue = (run: ActionContext) => {
        if (run.get(props.value) !== '') return;
        throw Object.assign(new Error('Accordion Item requires a non-empty value.'), {
          code: 'ACCORDION_VALUE_REQUIRED',
        });
      };
      const announce = def.action('announce', (run) => {
        requireValue(run);
        if (run.get(group).kind === 'none') return;
        run.anatomy.order.partsOf(ACCORDION_FAMILY, 'root').at(0).call('reconcile');
      });
      def.lifecycle.onCreated(def.action('requireValue', requireValue));
      def.observe([props.value, props.disabled], announce);
      def.anatomy.subscribeParts(ACCORDION_ITEM_FAMILY, 'heading', (run) =>
        rejectDuplicateHeading(run)
      );
      def.anatomy.subscribeParts(ACCORDION_ITEM_FAMILY, 'trigger', (run) =>
        rejectDuplicateTrigger(run)
      );
      def.anatomy.subscribeParts(ACCORDION_ITEM_FAMILY, 'content', (run) =>
        rejectDuplicateContent(run)
      );

      def.expose.state('value', props.value);
      def.expose.state('open', open);
      def.expose.state('disabled', disabled);
      def.expose.state('itemDisabled', props.disabled);
      return { value: props.value, open, disabled };
    },
  });

const accordionItem = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-accordion-item',
  setup() {
    asAccordionItem();
    return (r) => r.slot();
  },
});

export default accordionItem;
