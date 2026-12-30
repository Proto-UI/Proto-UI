// PROBE ONLY (branch cyjin-yl/swarm-lg-data-04-probe, never proposed for merge).
// Natural 0.4 authoring migration of the Liquid Glass Table Caption over the
// still-0.3 Base `tableCaption` entry, used to test whether the compiler can
// produce component IR for a 0.4 wrapper whose closure reaches 0.3 Base.
import { defineAsHook, definePrototype, tw } from '@proto.ui/core/authoring';
import { tableCaption } from '@proto.ui/prototypes-base/table';

const asLiquidGlassTableCaption = defineAsHook({
  name: 'as-liquid-glass-table-caption',
  setup: tableCaption.setup as unknown as (def: never) => unknown,
});

export const liquidGlassTableCaption = definePrototype({
  name: 'liquid-glass-table-caption',
  setup(def) {
    asLiquidGlassTableCaption();
    def.rule({
      when: () => true,
      style: tw('table-caption mt-4 min-w-0 max-w-full text-start text-sm text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default liquidGlassTableCaption;
