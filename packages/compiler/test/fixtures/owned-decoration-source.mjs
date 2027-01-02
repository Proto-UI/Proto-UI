export const withLeaves = (render) => `
  import { definePrototype, tw } from '@proto.ui/core/authoring';
  export default definePrototype({
    name: 'live-owned-decoration',
    setup(def) {
      const props = def.props.define({ active: { type: 'boolean', default: false } });
      const first = def.declareDecoration();
      const second = def.declareDecoration();
      def.rule({ when: () => true, style: tw('bg-white') });
      def.rule({ target: first, when: () => true, style: tw('bg-red-500 opacity-50') });
      def.rule({ target: second, when: () => true, style: tw('bg-green-500') });
      def.rule({ target: first, when: read => read.get(props.active), style: tw('bg-blue-500 opacity-100') });
      ${render}
    }
  });
`;
export const decorationSource = withLeaves(
  `return r => r.el('div', {}, [r.slot(), r.decoration(first), r.decoration(second)]);`
);
