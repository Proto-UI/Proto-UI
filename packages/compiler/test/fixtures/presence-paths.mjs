import { resolve } from 'node:path';
import { createProtoProgram } from '../../src/frontend.ts';
import { produceComponentIR } from '../../src/producer.ts';

/** A layer with a path of two channels, and one that slides in without a layer. */
export const PATHS = `
import { definePrototype } from '@proto.ui/core/authoring';
export const Falls = definePrototype({
  name: 'falls',
  setup(def) {
    const props = def.props.define({
      open: { type: 'boolean', default: false },
      interrupt: { type: 'enum', options: ['reverse', 'wait', 'immediate'], default: 'reverse' },
    });
    def.view.overlay({ open: props.open, availableSpace: true });
    def.view.presence({
      present: props.open,
      mode: 'transition',
      duration: 200,
      interrupt: props.interrupt,
      closed: { opacity: 0, top: { px: 0, rootText: 0, containingBlock: -0.25 } },
      entered: { opacity: 0.8, top: { px: 0, rootText: 0, containingBlock: 0.1 } },
      easing: [0, 0, 1, 1],
    });
    return (view) => view.el('div', {}, [view.slot()]);
  },
});
export const Slides = definePrototype({
  name: 'slides',
  setup(def) {
    const { open } = def.props.define({ open: { type: 'boolean', default: false } });
    def.view.presence({
      present: open,
      mode: 'transition',
      duration: 200,
      closed: { translate: [{ px: 10, rootText: 0, ownBox: 1 }, { px: 0, rootText: 0, ownBox: 0 }] },
      entered: { translate: [{ px: 0, rootText: 0, ownBox: 0 }, { px: 0, rootText: 0, ownBox: 0 }] },
      easing: [0, 0, 1, 1],
    });
    return (view) => view.el('div', {}, [view.slot()]);
  },
});
`;

const root = resolve(import.meta.dirname, '../../../..');

export function authoredPath(name) {
  const file = resolve(import.meta.dirname, '../__paths_probe.proto.ts');
  const program = createProtoProgram({
    rootNames: [file],
    project: resolve(root, 'tsconfig.json'),
    sourceOverrides: { [file]: PATHS },
  });
  return produceComponentIR(program, { fileName: file, exportName: name, publicName: name });
}
