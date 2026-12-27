import { asAccessible, defineAsHook, definePrototype, list } from '@proto.ui/core/authoring';
import { setupInputReturn, setupSearchButton } from '../search-primitives/authoring';
import {
  COMBOBOX_CHIP_CONTEXT,
  COMBOBOX_CONTEXT,
  COMBOBOX_FAMILY,
} from '../search-primitives/identities';

export const asComboboxChipRemove = defineAsHook({
  name: 'as-combobox-chip-remove',
  setup(def) {
    def.anatomy.claim(COMBOBOX_FAMILY, { role: 'chipRemove' });
    const props = def.props.define({
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const context = def.context.consume(COMBOBOX_CONTEXT);
    const chip = def.context.consumeOptional(COMBOBOX_CHIP_CONTEXT);
    const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
    const sync = def.action('syncDisabled', (run) => {
      const owner = run.get(context);
      const item = run.get(chip);
      run.set(
        disabled,
        owner.disabled ||
          owner.readOnly ||
          (item.kind === 'some' && item.value.disabled) ||
          run.get(props.disabled)
      );
    });
    def.observe([context, chip, props.disabled], sync);
    def.lifecycle.onCreated(sync);
    const button = setupSearchButton(def, disabled);
    asAccessible().name(props.a11yLabel);
    const pending = setupInputReturn(def, COMBOBOX_FAMILY);
    def.event.on(
      'press.commit',
      def.action('removeChip', (run) => {
        const item = run.get(chip);
        if (run.get(disabled) || item.kind === 'none' || item.value.value === '') return;
        if (!list.contains(run.get(context).values, item.value.value)) return;
        const roots = run.anatomy.order.partsOf(COMBOBOX_FAMILY, 'root');
        if (roots.length === 0) return;
        roots.at(0).call('removeValue', item.value.value, 'chip-remove');
        run.set(pending, true);
      })
    );
    return button;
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
  name: 'base-combobox-chip-remove',
  setup() {
    asComboboxChipRemove();
    return (r) => r.slot();
  },
});
