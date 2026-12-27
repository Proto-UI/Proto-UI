import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressRoot } from '@proto.ui/prototypes-base/progress/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const PROGRESS_DIRECTIONS = ['', 'ltr', 'rtl'] as const;

const progressRoot = definePrototype({
  rootSurface: {
    'resolution': { 'kind': 'host' },
    'layout': {
      'kind': 'explicit',
      'targets': {
        'react': 'flex',
        'vue3': 'flex',
        'vue2': 'flex',
        'web-components': 'flex',
        'gpui': 'row',
        'flutter': 'row',
      },
    },
  },
  name: 'shadcn-progress-root',
  setup(def) {
    asProgressRoot();
    setupShadcnStyleScope04(def);
    const props = def.props.define({
      dir: {
        type: 'enum',
        options: PROGRESS_DIRECTIONS,
        default: '',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-wrap items-center gap-3 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.dir) === 'rtl',
      style: tw('direction-rtl'),
    });
    def.rule({
      when: (read) => read.get(props.dir) === 'ltr',
      style: tw('direction-ltr'),
    });
    return (r) => r.slot();
  },
});

export default progressRoot;
