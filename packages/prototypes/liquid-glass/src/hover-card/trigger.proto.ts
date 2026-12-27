import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asHoverCardTrigger } from '@proto.ui/prototypes-base/hover-card/trigger/proto';
import { COMMAND_BLOCKED, COMMAND_FOCUS } from '../interactive-surface';

const hoverCardTrigger = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-hover-card-trigger',
  setup(def) {
    const behavior = asHoverCardTrigger();
    const { disabled, hovered, focusVisible } = behavior;
    // Hover-card triggers are navigational/link-like owners, never stacked glass surfaces;
    // keep a clear link affordance, pointer cursor, and forced-colors-safe focus ring.
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex items-center rounded-md text-sm font-medium text-primary-ink underline-offset-4 cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled),
      style: tw('underline'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(`${COMMAND_BLOCKED} text-muted-foreground no-underline`),
    });
    return (r) => r.slot();
  },
});

export default hoverCardTrigger;
