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
  asReason,
  normalizeItems,
  rejectDuplicateItems,
} from './shared';
import type { AccordionOpenRequest, AccordionRootHookResult } from './types';

export const asAccordionRoot: AsHook<AccordionRootHookResult> =
  defineAsHook<AccordionRootHookResult>({
    name: 'as-accordion-root',
    setup(def) {
      // P-BASE-ACCORDION-OWNER: protocol-neutral collection, never another Base protocol hook.
      def.anatomy.claim(ACCORDION_FAMILY, { role: 'root' });
      const props = def.props.define({
        mode: {
          type: 'enum',
          options: ['single', 'multiple'],
          default: 'single',
          empty: 'fallback',
        },
        openItems: {
          type: 'string-list',
          optional: true,
          empty: 'fallback',
        },
        defaultOpenItems: { type: 'string-list', default: [], empty: 'fallback' },
        allowEmpty: { type: 'boolean', default: true, empty: 'fallback' },
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        orientation: {
          type: 'enum',
          options: ['vertical', 'horizontal'],
          default: 'vertical',
          empty: 'fallback',
        },
        direction: {
          type: 'enum',
          options: ['ltr', 'rtl'],
          default: 'ltr',
          empty: 'fallback',
        },
        loop: { type: 'boolean', default: true, empty: 'fallback' },
      });
      const openItems = def.state.define<string[]>('openItems', {
        initialize: (read) => {
          const controlled = read.get(props.openItems);
          return normalizeItems(
            controlled.kind === 'present' ? controlled.value : read.get(props.defaultOpenItems),
            read.get(props.mode) === 'multiple'
          );
        },
      });
      // Open keys whose Item has been here. A key that no Item ever had waits for its Item.
      const registered = def.state.define<string[]>('registered', { initialize: () => [] });
      const openCount = def.derive('openCount', (read) => list.length(read.get(openItems)));
      def.context.provide(ACCORDION_CONTEXT, (read) => ({
        openItems: list.copy(read.get(openItems)),
        openCount: read.get(openCount),
        disabled: read.get(props.disabled),
        allowEmpty: read.get(props.allowEmpty),
        orientation: read.get(props.orientation),
        direction: read.get(props.direction),
        loop: read.get(props.loop),
      }));

      const reconcile = def.action('reconcile', (run: ActionContext) => {
        rejectDuplicateItems(run);
        const items = run.anatomy.order.partsOf(ACCORDION_FAMILY, 'item');
        const controlled = run.get(props.openItems);
        const baseNext = normalizeItems(
          controlled.kind === 'present' ? controlled.value : run.get(openItems),
          run.get(props.mode) === 'multiple'
        );
        const known = run.get(registered);
        const itemValues = items.values('value');
        const filtered = list.withoutAll(baseNext, list.withoutAll(known, itemValues));
        const enabled = items.where('itemDisabled', false);
        const fallback =
          enabled.length > 0 ? normalizeItems([enabled.at(0).get('value')], false) : filtered;
        const next =
          controlled.kind === 'omitted'
            ? !run.get(props.disabled) && !run.get(props.allowEmpty) && list.length(filtered) === 0
              ? fallback
              : filtered
            : baseNext;
        const present = list.retain(next, list.concat(known, itemValues));
        run.set(registered, present);
        run.set(openItems, next);
      });

      const openChange = def.expose.event<AccordionOpenRequest>('openChange');
      const requestOpen = def.action<[string, boolean, string], boolean>(
        'requestOpen',
        (run, value, open, reason: string) => {
          const target = run.anatomy.order
            .partsOf(ACCORDION_FAMILY, 'item')
            .where('value', value)
            .where('itemDisabled', false);
          const current = run.get(openItems);
          if (run.get(props.disabled) || value === '' || target.length !== 1) return false;
          if (list.contains(current, value) === open) return false;
          const next = !open
            ? list.without(current, value)
            : run.get(props.mode) === 'multiple'
              ? list.append(current, value)
              : [value];
          if (!run.get(props.allowEmpty) && list.length(next) === 0) return false;
          if (run.get(props.openItems).kind === 'omitted') {
            run.set(registered, next);
            run.set(openItems, next);
          }
          run.emit(openChange, { openItems: next, value, open, reason: asReason(reason) });
          return true;
        }
      );
      const getOpenItems = def.action('getOpenItems', (run) => list.copy(run.get(openItems)));

      def.observe([props.openItems, props.mode, props.allowEmpty, props.disabled], reconcile);
      def.anatomy.subscribeParts(ACCORDION_FAMILY, 'item', reconcile);
      def.lifecycle.onCreated(reconcile);

      def.expose.state('openCount', openCount);
      def.expose.action('getOpenItems', getOpenItems);
      def.expose.action('requestOpen', requestOpen);
      def.expose.action('reconcile', reconcile);
      return {
        openCount,
        orientation: props.orientation,
        direction: props.direction,
        requestOpen,
        openChange,
      };
    },
  });

const accordionRoot = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-accordion-root',
  setup() {
    asAccordionRoot();
    return (r) => r.slot();
  },
});

export default accordionRoot;
