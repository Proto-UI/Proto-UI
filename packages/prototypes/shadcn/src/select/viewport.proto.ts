import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectViewport } from '@proto.ui/prototypes-base/select/viewport/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SELECT_VISUAL_04 } from './visual-authoring';

const selectViewport = definePrototype({
  name: 'shadcn-select-viewport',
  setup(def) {
    asSelectViewport();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const visual = def.context.consume(SELECT_VISUAL_04);
    const position = def.derive<string>(
      'selectViewportPosition',
      (read) => read.get(visual).position
    );
    def.rule({
      when: () => true,
      style: tw('relative flex-1 min-h-0 overflow-hidden overflow-y-auto'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw('p-1'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4',
      style: tw('p-0'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(position) === 'popper',
      style: tw('w-full min-w-[var(--proto-ui-anchor-width)] scroll-my-1'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectViewport;
