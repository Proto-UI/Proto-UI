import { definePrototype, tw } from '@proto.ui/core/authoring';
import { DIALOG_FAMILY } from '@proto.ui/prototypes-base/dialog/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const dialogFooter = definePrototype({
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
  name: 'shadcn-dialog-footer',
  setup(def) {
    def.anatomy.claim(DIALOG_FAMILY, { role: 'footer' });
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('flex min-w-0 flex-wrap-reverse items-center justify-end'),
    });
    def.rule({
      when: (read) => read.get(style) === 'nova',
      style: tw('gap-2 bg-muted/50 -mx-4 -mb-4 rounded-b-xl border-t border-border p-4'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'nova',
      style: tw('gap-2'),
    });
    return (r) => r.slot();
  },
});

export default dialogFooter;
