import { definePrototype, tw } from '@proto.ui/core/authoring';
import { COMMAND_DISABLED, COMMAND_FOCUS, COMMAND_FOCUSED_ELEVATION } from '../interactive-surface';
import { EDGE, FILL_DISABLED, FILL_FLAT, FILL_FLAT_PRESSED } from '../overlay-surface';
import { asToastClose } from '@proto.ui/prototypes-base/toast/close/proto';

const toastClose = definePrototype({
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
  name: 'liquid-glass-toast-close',
  setup(def) {
    const { disabled, focused, focusVisible } = asToastClose();
    const pressed = def.state.define<boolean>('toastClosePressed', { initialize: () => false });
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');

    const pressDown = def.action('toastClosePressDown', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    });
    const pressUp = def.action('toastClosePressUp', (run) => {
      run.set(pressed, false);
    });
    def.event.on('pointer.down', pressDown);
    def.event.on('pointer.up', pressUp);
    def.event.on('pointer.leave', pressUp);
    def.event.on('pointer.cancel', pressUp);
    def.event.on('press.cancel', pressUp);
    def.observe(disabled, pressUp);

    // Borderless Apple translucent capsule on top of the glass notification banner:
    // lets underlying Liquid Glass luminance shine through and brightens on press.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-full font-sans font-medium text-xs leading-4 inline-flex min-w-0 shrink-0 items-center justify-center h-8 px-3.5 whitespace-nowrap select-none cursor-pointer outline-none transition-colors duration-150',
        FILL_FLAT
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(pressed),
      style: tw(FILL_FLAT_PRESSED),
    });
    def.rule({
      when: (read) =>
        !read.get(disabled) &&
        (read.get(reducedTransparency) === 'reduce' ||
          read.get(contrast) === 'more' ||
          read.get(forcedColors) === 'active'),
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(focused),
      style: tw(COMMAND_FOCUSED_ELEVATION),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(FILL_DISABLED, COMMAND_DISABLED),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    return (r) => r.slot();
  },
});

export default toastClose;
