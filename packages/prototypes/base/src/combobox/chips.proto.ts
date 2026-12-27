import { asAccessible, defineAsHook, definePrototype, list } from '@proto.ui/core/authoring';
import { COMBOBOX_CONTEXT, COMBOBOX_FAMILY } from '../search-primitives/identities';

export const asComboboxChips = defineAsHook({
  name: 'as-combobox-chips',
  setup(def) {
    def.anatomy.claim(COMBOBOX_FAMILY, { role: 'chips' });
    const props = def.props.define({
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });
    const context = def.context.consume(COMBOBOX_CONTEXT);
    const count = def.derive('count', (read) => list.length(read.get(context).values));
    const label = def.derive('label', (read) => {
      const own = read.get(props.a11yLabel);
      return own === '' ? read.get(context).label : own;
    });
    const accessible = asAccessible();
    accessible.role('list');
    accessible.name(label);
    def.expose.state('count', count);
    return { count };
  },
});

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-combobox-chips',
  setup() {
    asComboboxChips();
    return (r) => r.slot();
  },
});
