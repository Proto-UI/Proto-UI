import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputRoot } from '@proto.ui/prototypes-base/input/root/proto';
import { FIELD, EDITOR_DISABLED, FIELD_FOCUS, FIELD_STRONG } from '../content-surface';

const inputRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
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
  name: 'liquid-glass-input-root',
  setup(def) {
    const { disabled, focusVisible } = asInputRoot();
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const transparency = def.meta.preference('preference.reducedTransparency');
    const props = def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (r) =>
        r.get(props.material) === 'auto' &&
        !r.get(disabled) &&
        r.get(contrast) !== 'more' &&
        r.get(forcedColors) !== 'active' &&
        r.get(transparency) !== 'reduce',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    def.rule({
      when: () => true,
      style: tw('block h-12 w-full min-w-0', FIELD, 'bg-secondary'),
    });
    def.rule({ when: (r) => r.get(contrast) === 'more', style: tw(FIELD_STRONG) });
    def.rule({ when: (r) => r.get(focusVisible), style: tw(FIELD_FOCUS) });
    def.rule({ when: (r) => r.get(disabled), style: tw(EDITOR_DISABLED) });
    // Preserve Base's single host-owned physical editor.
    return () => null;
  },
});

export default inputRoot;
