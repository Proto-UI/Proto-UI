import { defineAsHook, definePrototype, tw } from '@proto.ui/core';
import {
  tableRoot as baseTableRoot,
  type TableRootProps,
  type TableRootExposes,
} from '@proto.ui/prototypes-base/table';
import type { DuostrapTableRootExposes, DuostrapTableRootProps } from './types';

// Base Table intentionally has no public asTable* entries. The public authored
// hook mechanism preserves its exact setup, modules, domain and anonymous slot.
const asTableRoot = defineAsHook<TableRootProps, TableRootExposes, {}>({
  ...baseTableRoot,
  name: 'as-duostrap-table-root-base',
});

export const tableRoot = definePrototype<DuostrapTableRootProps, DuostrapTableRootExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'table' },
    layout: {
      kind: 'explicit',
      targets: { react: 'table', vue3: 'table', vue2: 'table', 'web-components': 'table' },
    },
  },
  name: 'duostrap-table-root',
  modules: asTableRoot.modules,
  setup(def) {
    const behavior = asTableRoot();
    def.props.define({
      bordered: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ bordered: false });
    // Bootstrap v2.3.2 less/tables.less: baseline .table plus optional .table-bordered frame.
    def.feedback.style.use(
      tw(
        'table w-full max-w-full mb-[20px] border-collapse border-spacing-0 bg-transparent text-[14px] leading-[20px] text-foreground'
      )
    );
    def.rule({
      when: (w) => w.prop('bordered').eq(true),
      intent: (i) => i.feedback.style.use(tw('border border-border rounded-[4px]')),
    });
    return behavior.render;
  },
});

export default tableRoot;
