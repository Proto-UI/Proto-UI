import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupCardPartVisual04, cardHorizontalPadding04 } from './authoring';

export const ShadcnCardFooter = definePrototype({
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
  name: 'shadcn-card-footer',
  setup(def) {
    const visual = setupCardPartVisual04(def);
    const { style, size } = visual;
    cardHorizontalPadding04(def, visual);
    const props = def.props.define({
      divider: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw('flex items-center'),
    });
    def.rule({
      when: (read) => read.get(style) === 'rhea',
      style: tw('rounded-b-[min(var(--pui-radius-4xl),24px)]'),
    });
    def.rule({
      when: (read) => read.get(style) === 'luma',
      style: tw('rounded-b-[var(--pui-radius-4xl)]'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true,
      style: tw('border-t border-border'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true && read.get(style) === 'new-york-v4',
      style: tw('pt-6'),
    });
    def.rule({
      when: (read) =>
        read.get(props.divider) === true &&
        read.get(style) === 'rhea' &&
        read.get(size) === 'default',
      style: tw('pt-5'),
    });
    def.rule({
      when: (read) =>
        read.get(props.divider) === true && read.get(style) === 'rhea' && read.get(size) === 'sm',
      style: tw('pt-4'),
    });
    def.rule({
      when: (read) =>
        read.get(props.divider) === true &&
        read.get(style) === 'luma' &&
        read.get(size) === 'default',
      style: tw('pt-6'),
    });
    def.rule({
      when: (read) =>
        read.get(props.divider) === true && read.get(style) === 'luma' && read.get(size) === 'sm',
      style: tw('pt-4'),
    });
    return (r) => r.slot();
  },
});

export default ShadcnCardFooter;
