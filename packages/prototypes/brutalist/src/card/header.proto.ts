import { definePrototype, tw } from '@proto.ui/core/authoring';
import { brutalistCardHorizontalPadding, setupBrutalistCardPartVisual } from './visual';

// P-BRUTALIST-CARD-HEADER-VISUAL: child content and composed controls retain their own semantics.
export const BrutalistCardHeader = definePrototype({
  name: 'brutalist-card-header',
  setup(def) {
    const visual = setupBrutalistCardPartVisual(def);
    const { size } = visual;
    brutalistCardHorizontalPadding(def, visual);
    const props = def.props.define({
      divider: { type: 'boolean', default: false, empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw('flex items-start justify-between gap-4'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true,
      style: tw('border-b-2 border-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true && read.get(size) === 'default',
      style: tw('pb-6'),
    });
    def.rule({
      when: (read) => read.get(props.divider) === true && read.get(size) === 'sm',
      style: tw('pb-4'),
    });
    return (renderer) => renderer.el('div', {}, [renderer.slot()]);
  },
});

export default BrutalistCardHeader;
