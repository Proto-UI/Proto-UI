import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputRoot } from '@proto.ui/prototypes-base/input/root/proto';
import { COMMAND_BLOCKED, COMMAND_FOCUS } from '../interactive-surface';

const MATERIAL_MODES = ['auto', 'opaque'] as const;

const inputRoot = definePrototype({
  name: 'liquid-glass-input-root',
  setup(def) {
    const props = def.props.define({
      material: {
        type: 'enum',
        options: MATERIAL_MODES,
        default: 'auto',
        empty: 'fallback',
      },
    });
    const { disabled, readOnly, focused, focusVisible } = asInputRoot();
    def.rule({
      when: () => true,
      style: tw(
        'block h-11 w-full min-w-0 rounded-2xl border border-border bg-background px-4 py-2 text-base text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground outline-none transition-shadow'
      ),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (r) => r.get(props.material) === 'auto' && !r.get(disabled),
      material: { intent: 'liquid-glass' },
    });
    def.rule({
      when: (r) => r.get(focused) && !r.get(focusVisible),
      style: tw('border-ring ring-2 ring-ring/30'),
    });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw(COMMAND_FOCUS, 'border-ring'),
    });
    def.rule({
      when: (r) => r.get(readOnly),
      style: tw('bg-muted'),
    });
    def.rule({
      when: (r) => r.get(disabled),
      style: tw('bg-muted text-muted-foreground', COMMAND_BLOCKED),
    });
    // Preserve Base's single host-owned physical editor.
    return (r) => r.nativeControl();
  },
});

export default inputRoot;
