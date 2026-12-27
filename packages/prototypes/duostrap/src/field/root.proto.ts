import { definePrototype, tw } from '@proto.ui/core';
import {
  asFieldRoot,
  type FieldRootProps,
  type FieldRootExposes,
} from '@proto.ui/prototypes-base/field';

export type DuostrapFieldOrientation = 'vertical' | 'horizontal';
export type DuostrapFieldRootProps = FieldRootProps & {
  orientation?: DuostrapFieldOrientation;
};

export default definePrototype<DuostrapFieldRootProps, FieldRootExposes>({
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
  name: 'duostrap-field-root',
  modules: asFieldRoot.modules,
  setup(def) {
    const inherited = asFieldRoot();
    def.props.define({
      orientation: { type: 'enum', empty: 'fallback', options: ['vertical', 'horizontal'] },
    });
    def.props.setDefaults({ orientation: 'vertical' });
    def.feedback.style.use(tw('min-w-0 mb-[10px] text-foreground text-[14px] leading-[20px]'));
    def.rule({
      when: (w) => w.prop('orientation').eq('vertical'),
      intent: (i) => i.feedback.style.use(tw('block')),
    });
    def.rule({
      when: (w) => w.prop('orientation').eq('horizontal'),
      intent: (i) => i.feedback.style.use(tw('flex flex-row items-center justify-between gap-3')),
    });
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw('text-destructive')),
    });
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-65')),
    });
    return inherited.render;
  },
});
