import { defineAsHook, definePrototype, list, tw, type AsHook } from '@proto.ui/core/authoring';
import { RESIZABLE_CONTEXT, RESIZABLE_FAMILY } from './authoring';
import { projectChildren } from './part';
import type { ResizablePanelHookResult } from './types';
export type { ResizablePanelProps } from './types';

export const asResizablePanel: AsHook<ResizablePanelHookResult> =
  defineAsHook<ResizablePanelHookResult>({
    name: 'as-resizable-panel',
    setup(def) {
      def.anatomy.claim(RESIZABLE_FAMILY, { role: 'panel' });
      const props = def.props.define({
        index: { type: 'number', default: 0, empty: 'fallback' },
        min: { type: 'number', default: 0, empty: 'fallback' },
        max: { type: 'number', default: 100, empty: 'fallback' },
        collapsible: { type: 'boolean', default: false, empty: 'fallback' },
        collapsedSize: { type: 'number', default: 0, empty: 'fallback' },
      });
      const context = def.context.consume(RESIZABLE_CONTEXT);
      const round = def.derive<number>('round', (read) => read.get(context).round);
      const tellLimits = def.action('tellLimits', (run) => {
        // Out of its group a Panel has nobody to tell.
        if (run.anatomy.order.indexOfSelf(RESIZABLE_FAMILY) < 0) return;
        const roots = run.anatomy.order.partsOf(RESIZABLE_FAMILY, 'root');
        if (roots.length !== 1) return;
        const closed = run.get(props.collapsedSize);
        roots.at(0).call(
          '__limitPanel',
          run.get(props.index),
          run.get(props.min),
          run.get(props.max),
          // -1 stands for no stop, so a negative size must not look like it.
          !run.get(props.collapsible) ? -1 : closed < 0 ? -2 : closed
        );
      });
      def.observe(
        [round, props.index, props.min, props.max, props.collapsible, props.collapsedSize],
        tellLimits
      );
      def.lifecycle.onMounted(tellLimits);

      const size = def.state.define<number>('size', {
        initialize: () => 50,
        constraints: { min: 0, max: 100 },
      });
      const syncSize = def.action('syncSize', (run) => {
        run.set(size, list.at(run.get(context).sizes, run.get(props.index), 0));
      });
      def.observe([context, props.index], syncSize);
      def.lifecycle.onCreated(syncSize);
      def.expose.state('size', size);
      def.rule({
        when: () => true,
        style: tw('min-w-0 min-h-0 overflow-auto shrink grow-0 basis-[calc(var(--pui-size)*1%)]'),
      });
      return { size };
    },
    projectHandle: (captured) => projectChildren(captured),
  });

const resizablePanel = definePrototype({
  name: 'base-resizable-panel',
  setup() {
    asResizablePanel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default resizablePanel;
