import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asHoverCardTrigger } from '@proto.ui/prototypes-base/hover-card/trigger/proto';

// HoverCard is a Proto link-preview extension. Resting ink follows Duostrap @linkColor (#08c). Hover and focus
// use the theme foreground with an underline in both color schemes.
// Base Trigger authors no activation; the app anchor keeps navigation ownership.
// https://github.com/twbs/bootstrap/blob/b4c4072679943773a7582daa63f545ba818fa627/less/scaffolding.less
// https://github.com/twbs/bootstrap/blob/b4c4072679943773a7582daa63f545ba818fa627/less/variables.less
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
  name: 'duostrap-hover-card-trigger',
  setup(def) {
    const behavior = asHoverCardTrigger();
    const { disabled, hovered, focused, focusVisible } = behavior;
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex items-center rounded-sm text-sm leading-5 cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled) || (!read.get(hovered) && !read.get(focused)),
      style: tw('text-[#08c] no-underline'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && (read.get(hovered) || read.get(focused)),
      style: tw('text-foreground underline'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 pointer-events-none cursor-not-allowed no-underline'),
    });
    return (r) => r.slot();
  },
});

export default hoverCardTrigger;
