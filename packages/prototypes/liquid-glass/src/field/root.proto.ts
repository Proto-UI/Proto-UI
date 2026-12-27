import { definePrototype, tw } from '@proto.ui/core';
import { ROW } from '../content-surface';
import { fieldsetRow } from '../field-paint';
import {
  asFieldRoot,
  type FieldRootProps,
  type FieldRootExposes,
} from '@proto.ui/prototypes-base/field';

export type LiquidGlassFieldOrientation = 'vertical' | 'horizontal';
export type LiquidGlassFieldRootProps = FieldRootProps & {
  orientation?: LiquidGlassFieldOrientation;
};

export default definePrototype<LiquidGlassFieldRootProps, FieldRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-field-root',
  modules: asFieldRoot.modules,
  setup(def) {
    const inherited = asFieldRoot();
    def.props.define({
      orientation: { type: 'enum', empty: 'fallback', options: ['vertical', 'horizontal'] },
    });
    def.props.setDefaults({ orientation: 'vertical' });
    def.feedback.style.use(tw('flex w-full min-w-0 text-foreground'));
    const row = fieldsetRow(def);
    def.rule({
      when: (w) => w.all(w.prop('orientation').eq('vertical'), w.state(row).eq(false)),
      intent: (i) => i.feedback.style.use(tw('flex-col gap-2')),
    });
    def.rule({
      when: (w) => w.all(w.prop('orientation').eq('horizontal'), w.state(row).eq(false)),
      intent: (i) => i.feedback.style.use(tw('flex-row items-center justify-between gap-3')),
    });
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
    });
    def.rule({
      when: (w) => w.state(row).eq(true),
      intent: (i) => i.feedback.style.use(tw(ROW)),
    });
    return inherited.render;
  },
});
