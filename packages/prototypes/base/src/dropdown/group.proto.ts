import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { DROPDOWN_AUTHORING_CONTEXT, DROPDOWN_FAMILY, DROPDOWN_GROUP_FAMILY } from './authoring';

export const asDropdownGroup: AsHook<void> = defineAsHook({
  name: 'as-dropdown-group',
  setup(def) {
    def.context.consume(DROPDOWN_AUTHORING_CONTEXT);
    def.anatomy.claim(DROPDOWN_FAMILY, { role: 'group' });
    def.anatomy.claim(DROPDOWN_GROUP_FAMILY, { role: 'root' });
    const props = def.props.define({
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
    });
    const hasLabel = def.state.define<boolean>('hasLabel', {
      initialize: () => false,
    });
    const syncLabel = def.action('syncLabel', (run) => {
      run.set(hasLabel, run.anatomy.order.partsOf(DROPDOWN_GROUP_FAMILY, 'label').length > 0);
    });
    def.anatomy.subscribeParts(DROPDOWN_GROUP_FAMILY, 'label', syncLabel);
    def.lifecycle.onCreated(syncLabel);

    const name = def.derive<string>('groupName', (read) =>
      read.get(hasLabel) ? '' : read.get(props.a11yLabel)
    );
    const accessible = asAccessible();
    accessible.role('group');
    accessible.name(name);
    accessible.relation('labelledBy', {
      target: { kind: 'part', family: DROPDOWN_GROUP_FAMILY, role: 'label', key: 'label' },
    });
  },
});

const dropdownGroup = definePrototype({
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
  name: 'base-dropdown-group',
  setup() {
    asDropdownGroup();
    return (r) => r.slot();
  },
});

export default dropdownGroup;
