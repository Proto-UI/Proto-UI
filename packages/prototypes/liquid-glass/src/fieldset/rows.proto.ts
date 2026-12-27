import { definePrototype, tw } from '@proto.ui/core/authoring';
import { GROUP } from '../content-surface';
import { FIELDSET_ROWS } from './rows-context';

/** The card of a form. It cuts off the line that the first row draws above itself. */
export default definePrototype({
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
  name: 'liquid-glass-fieldset-rows',
  setup(def) {
    const contrast = def.meta.preference('preference.contrast');
    const transparency = def.meta.preference('preference.reducedTransparency');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const { translucent } = def.props.define({ translucent: { type: 'boolean', default: false } });
    def.context.provide(FIELDSET_ROWS, () => ({ rows: true }));
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col overflow-hidden', GROUP),
    });
    // 单层半透明底色允许编辑器采样，避免在玻璃上嵌套玻璃。
    def.rule({
      when: (read) =>
        read.get(translucent) &&
        read.get(contrast) !== 'more' &&
        read.get(transparency) !== 'reduce' &&
        read.get(forcedColors) !== 'active',
      style: tw('bg-secondary/65'),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more',
      style: tw('border-muted-foreground'),
    });
    return (r) => r.slot();
  },
});
