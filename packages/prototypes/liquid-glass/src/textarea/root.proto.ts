import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTextareaRoot } from '@proto.ui/prototypes-base/textarea/root/proto';
import { COMMAND_FOCUS } from '../interactive-surface';

const MATERIAL_MODES = ['auto', 'opaque'] as const;

const textareaRoot = definePrototype({
  name: 'liquid-glass-textarea-root',
  setup(def) {
    const props = def.props.define({
      material: {
        type: 'enum',
        options: MATERIAL_MODES,
        default: 'auto',
        empty: 'fallback',
      },
    });
    const { disabled, focusVisible } = asTextareaRoot();
    def.rule({
      when: () => true,
      style: tw(
        'block min-h-24 w-full min-w-0 resize-y rounded-2xl border border-border bg-background px-4 py-3 text-base text-foreground placeholder:text-muted-foreground outline-none transition-shadow'
      ),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (r) => r.get(props.material) === 'auto' && !r.get(disabled),
      material: { intent: 'liquid-glass' },
    });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (r) => r.get(disabled),
      style: tw('bg-muted text-muted-foreground cursor-not-allowed shadow-none'),
    });
    // Preserve Base's one multiline host-owned editor.
    return (r) => r.nativeControl();
  },
});

export default textareaRoot;
