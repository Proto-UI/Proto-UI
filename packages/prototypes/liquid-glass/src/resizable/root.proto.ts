import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asResizableRoot } from '@proto.ui/prototypes-base/resizable/root/proto';

export default definePrototype({
  name: 'liquid-glass-resizable-root',
  setup(def) {
    asResizableRoot();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['default', 'nested'],
        default: 'default',
        empty: 'fallback',
      },
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    const transparency = def.meta.preference('preference.reducedTransparency');
    const colors = def.meta.preference('preference.forcedColors');
    def.rule({
      when: () => true,
      style: tw(
        'h-full w-full min-w-0 min-h-0 max-w-full overflow-hidden font-sans text-foreground'
      ),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'default',
      style: tw('rounded-2xl border border-border bg-secondary shadow-sm'),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'default' &&
        read.get(props.material) === 'auto' &&
        read.get(transparency) === 'no-preference' &&
        read.get(colors) === 'none',
      style: tw('bg-secondary/80 ring-1 ring-inset ring-border'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
