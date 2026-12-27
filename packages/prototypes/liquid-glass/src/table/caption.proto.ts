// Neutral content projection: restrained caption typography only.
import { defineAsHook, definePrototype, tw } from '@proto.ui/core';
import {
  tableCaption,
  type TableCaptionProps,
  type TableCaptionExposes,
} from '@proto.ui/prototypes-base/table';

const asLiquidGlassTableCaption = defineAsHook<TableCaptionProps, TableCaptionExposes, {}>({
  ...tableCaption,
  name: 'as-liquid-glass-table-caption',
});

export const liquidGlassTableCaption = definePrototype<TableCaptionProps, TableCaptionExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'caption' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'table-caption',
        vue3: 'table-caption',
        vue2: 'table-caption',
        'web-components': 'table-caption',
      },
    },
  },
  name: 'liquid-glass-table-caption',
  modules: asLiquidGlassTableCaption.modules,
  setup(def) {
    const behavior = asLiquidGlassTableCaption();
    // Base owns the caption role within the nearest Table domain and the
    // authored slot. The family adds only secondary caption typography.
    def.feedback.style.use(
      tw('table-caption mt-4 min-w-0 max-w-full text-start text-sm text-muted-foreground')
    );
    return behavior.render;
  },
});

export default liquidGlassTableCaption;
