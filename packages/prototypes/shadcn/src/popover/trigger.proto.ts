import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverTrigger } from '@proto.ui/prototypes-base/popover/trigger/proto';
import { NEW_YORK_BASE, NEW_YORK_SIZES, NEW_YORK_VARIANTS } from '../button/new-york';
import {
  SHADCN_ACTION_BASE,
  SHADCN_ACTION_FOCUS,
  SHADCN_ACTION_RADIUS,
  SHADCN_ACTION_SIZES,
  SHADCN_ACTION_TEXT,
  SHADCN_MODERN_ACTION_STYLES,
  SHADCN_SECONDARY_HOVER,
} from '../button/profiles';
import { setupPopoverCommandPaint } from './command-paint';

export default definePrototype({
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
  name: 'shadcn-popover-trigger',
  setup(def) {
    const command = asPopoverTrigger();
    const { disabled, hovered, focusVisible } = command;
    const props = def.props.define({
      presentation: {
        type: 'enum',
        options: ['default', 'navigation'],
        default: 'default',
        empty: 'fallback',
      },
    });
    const outlined = def.derive<boolean>(
      'outlined',
      (read) => read.get(props.presentation) === 'default'
    );
    const style = setupPopoverCommandPaint(def, command, outlined);

    def.rule({
      when: (read) => !read.get(outlined) && read.get(style) === 'new-york-v4',
      style: tw(NEW_YORK_BASE, NEW_YORK_VARIANTS.secondary, NEW_YORK_SIZES.icon),
    });
    def.rule({
      when: (read) =>
        !read.get(outlined) &&
        read.get(style) === 'new-york-v4' &&
        read.get(hovered) &&
        !read.get(disabled),
      style: tw('bg-secondary/80'),
    });
    def.rule({
      when: (read) =>
        !read.get(outlined) && read.get(style) === 'new-york-v4' && read.get(focusVisible),
      style: tw(SHADCN_ACTION_FOCUS['new-york-v4']),
    });
    for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
      const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
      def.rule({
        when: (read) => !read.get(outlined) && read.get(style) === profile,
        style: tw(
          SHADCN_ACTION_BASE,
          SHADCN_ACTION_TEXT[profile],
          SHADCN_ACTION_RADIUS[profile],
          SHADCN_ACTION_SIZES[`${profile}-icon`],
          NEW_YORK_VARIANTS.secondary
        ),
      });
      def.rule({
        when: (read) =>
          !read.get(outlined) &&
          read.get(style) === profile &&
          read.get(hovered) &&
          !read.get(disabled),
        style: tw(SHADCN_SECONDARY_HOVER),
      });
      def.rule({
        when: (read) =>
          !read.get(outlined) && read.get(style) === profile && read.get(focusVisible),
        style: tw(SHADCN_ACTION_FOCUS[profile]),
      });
    }
    return (r) => r.slot();
  },
});
