import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asImageRoot } from '@proto.ui/prototypes-base/image/proto';

export type DuostrapImageRootProps = {
  appearance?: 'default' | 'rounded' | 'polaroid' | 'circle';
};

export const imageRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'img' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-image-root',
  setup(def) {
    const appearance = def.props.define({
      appearance: {
        type: 'enum',
        empty: 'fallback',
        options: ['default', 'rounded', 'polaroid', 'circle'],
        default: 'default',
      },
    });
    asImageRoot();
    def.rule({ when: () => true, style: tw('max-w-full h-auto align-middle') });
    def.rule({
      when: (read) => read.get(appearance.appearance) !== 'polaroid',
      style: tw('border-0'),
    });
    def.rule({
      when: (read) => read.get(appearance.appearance) === 'rounded',
      style: tw('rounded-[6px]'),
    });
    def.rule({
      when: (read) => read.get(appearance.appearance) === 'polaroid',
      style: tw(
        'p-[4px] bg-white border border-[rgb(0_0_0/20%)] shadow-[0_1px_3px_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(appearance.appearance) === 'circle',
      style: tw('rounded-[500px]'),
    });
    return () => null;
  },
});

export default imageRoot;
