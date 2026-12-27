import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTextareaRoot } from '@proto.ui/prototypes-base/textarea/root/proto';
import { FIELD, FIELD_DISABLED, FIELD_FOCUS, FIELD_STRONG } from '../content-surface';

const textareaRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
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
  name: 'liquid-glass-textarea-root',
  setup(def) {
    const { disabled, focusVisible } = asTextareaRoot();
    const contrast = def.meta.preference('preference.contrast');
    def.rule({
      when: () => true,
      style: tw('block min-h-24 w-full min-w-0 resize-y', FIELD),
    });
    def.rule({ when: (r) => r.get(contrast) === 'more', style: tw(FIELD_STRONG) });
    def.rule({ when: (r) => r.get(focusVisible), style: tw(FIELD_FOCUS) });
    def.rule({ when: (r) => r.get(disabled), style: tw(FIELD_DISABLED) });
    // Preserve Base's one multiline host-owned editor.
    return () => null;
  },
});

export default textareaRoot;
