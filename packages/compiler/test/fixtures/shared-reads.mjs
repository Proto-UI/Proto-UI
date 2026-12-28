export function sharedReads(createParts, depth, offset = false) {
  // Each node has two incoming reads through a forwarding derivation. With
  // offset, the left operand is a sum, so reusing an initial read cannot help.
  const steps = Array.from(
    { length: depth },
    (_, i) => `
    const sum${i} = def.derive('sum${i}', read =>
      ${offset ? `(read.get(level${i}) + 1)` : `read.get(level${i})`} + read.get(level${i}));
    const level${i + 1} = def.derive('level${i + 1}', read => read.get(sum${i}));`
  );
  const source = `import { definePrototype } from '@proto.ui/core/authoring';
    export default definePrototype({ name: 'shared-reads', setup(def) {
      const level0 = def.state.define<number>('level0', { initialize: () => 1 });
      def.expose.action('bump', def.action('bump', run => run.set(level0, run.get(level0) + 1)));
      ${steps.join('\n')}
      return view => view.el('div', {}, [
        view.get(level${depth}) > ${(offset ? 2 : 1) * 2 ** depth - Number(offset)} ? 'after' : 'before'
      ]);
    } });`;
  return createParts([], { 'base/shared-reads': source })('base/shared-reads', 'SharedReads');
}
