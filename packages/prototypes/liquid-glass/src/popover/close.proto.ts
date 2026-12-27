import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverClose } from '@proto.ui/prototypes-base/popover/close/proto';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS } from '../interactive-surface';
import {
  EDGE,
  FILL_DISABLED,
  FILL_FLAT,
  FILL_FLAT_PRESSED,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  PANEL_COMMAND,
  PANEL_COMMAND_FINE,
} from '../overlay-surface';

const popoverClose = definePrototype({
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
  name: 'liquid-glass-popover-close',
  setup(def) {
    const { disabled, pressed, focusVisible } = asPopoverClose();
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const forced = def.meta.preference('preference.forcedColors');
    def.rule({ when: () => true, style: tw(PANEL_COMMAND) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(PANEL_COMMAND_FINE) });
    def.rule({ when: (read) => read.get(props.prominence) === 'regular', style: tw(FILL_FLAT) });
    def.rule({
      when: (read) => read.get(props.prominence) === 'prominent',
      style: tw(FILL_PROMINENT),
    });
    def.rule({
      when: (read) => read.get(props.prominence) === 'prominent' && read.get(contrast) === 'more',
      style: tw(FILL_PROMINENT_STRONG),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forced) === 'active',
      style: tw(EDGE),
    });
    def.rule({
      when: (read) =>
        read.get(props.prominence) === 'regular' && read.get(pressed) && !read.get(disabled),
      style: tw(FILL_FLAT_PRESSED),
    });
    def.rule({
      when: (read) =>
        read.get(props.prominence) === 'prominent' && read.get(pressed) && !read.get(disabled),
      style: tw('bg-primary/80'),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED),
    });
    return (r) => r.slot();
  },
});

export default popoverClose;
