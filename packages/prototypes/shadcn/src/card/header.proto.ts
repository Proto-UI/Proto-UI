import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupCardPartVisual04, cardHorizontalPadding04 } from './authoring';

export const ShadcnCardHeader = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-card-header',
  setup(def) {
    const visual = setupCardPartVisual04(def);
    const { style, size } = visual;
    cardHorizontalPadding04(def, visual);
    const props = def.props.define({
      divider: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw('grid auto-rows-min grid-rows-[auto_auto] items-start'),
    });
    def.rule({
      when: (read) => read.get(style) === 'rhea',
      style: tw('rounded-t-[min(var(--pui-radius-4xl),24px)] gap-1.5'),
    });
    def.rule({
      when: (read) => read.get(style) === 'luma',
      style: tw('rounded-t-[var(--pui-radius-4xl)] gap-1.5'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('gap-2'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true,
      style: tw('border-b border-border'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true && read.get(style) === 'new-york-v4',
      style: tw('pb-6'),
    });
    def.rule({
      when: (read) =>
        read.get(props.divider) === true &&
        read.get(style) === 'rhea' &&
        read.get(size) === 'default',
      style: tw('pb-5'),
    });
    def.rule({
      when: (read) =>
        read.get(props.divider) === true && read.get(style) === 'rhea' && read.get(size) === 'sm',
      style: tw('pb-4'),
    });
    def.rule({
      when: (read) =>
        read.get(props.divider) === true &&
        read.get(style) === 'luma' &&
        read.get(size) === 'default',
      style: tw('pb-6'),
    });
    def.rule({
      when: (read) =>
        read.get(props.divider) === true && read.get(style) === 'luma' && read.get(size) === 'sm',
      style: tw('pb-4'),
    });
    return (r) => r.slot();
  },
});

export default ShadcnCardHeader;
