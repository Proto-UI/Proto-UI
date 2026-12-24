import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarRoot, type ToolbarRootProps } from '@proto.ui/prototypes-base/toolbar';

export interface LiquidGlassToolbarRootProps extends ToolbarRootProps {
  material?: 'auto' | 'opaque';
}

const MATERIAL_OPTIONS = ['auto', 'opaque'] as const;

const toolbarRoot = definePrototype({
  name: 'liquid-glass-toolbar-root',
  setup(def) {
    const props = def.props.define({
      material: { type: 'enum', options: MATERIAL_OPTIONS, default: 'auto', empty: 'fallback' },
    });

    const { orientation } = asToolbarRoot();
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const forcedColors = def.meta.preference('preference.forcedColors');

    def.rule({
      when: () => true,
      style: tw(
        'border border-border bg-secondary text-secondary-foreground shadow-md p-1.5 flex w-fit min-w-0 gap-1'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row items-center rounded-full'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col items-stretch rounded-2xl'),
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(reducedTransparency) === 'no-preference' &&
        read.get(forcedColors) === 'none',
      style: tw('ring-1 ring-inset ring-foreground/10'),
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'opaque' ||
        read.get(reducedTransparency) !== 'no-preference' ||
        read.get(forcedColors) !== 'none',
      style: tw('shadow-sm'),
    });
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) => read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toolbarRoot;
