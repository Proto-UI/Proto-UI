import { CHOICE_DISABLED } from '../choice-paint';
import { checkboxGroupGlyph } from './indicator-paint';
import type {
  CheckboxGroupItemProps,
  CheckboxGroupItemExposes,
} from '@proto.ui/prototypes-base/checkbox-group';
import { definePrototype, tw } from '@proto.ui/core';
import { asCheckboxGroupItem } from '@proto.ui/prototypes-base/checkbox-group';
export default definePrototype<CheckboxGroupItemProps, CheckboxGroupItemExposes>({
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
  name: 'liquid-glass-checkbox-group-item',
  setup(def) {
    const inherited = asCheckboxGroupItem();
    // Content-layer checkbox rows stay compact and neutral (no glass-on-glass card slabs).
    def.feedback.style.use(
      tw(
        'inline-flex min-h-6 min-w-0 items-center gap-1.5 text-sm font-medium leading-5 text-foreground select-none cursor-pointer outline-none'
      )
    );
    const state = inherited.stateHandles!;
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(CHOICE_DISABLED)),
    });
    def.rule({
      when: (w) => w.all(w.state(state.readOnly).eq(true), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('cursor-default')),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw('forced-colors-focus-outline')),
    });
    const glyph = checkboxGroupGlyph(def, state);
    const render = inherited.render;
    if (!render) throw new Error('[liquid-glass-checkbox-group-item] Missing Base renderer.');
    return (renderer) => {
      const content = render(renderer);
      return [
        glyph(renderer),
        renderer.el(
          'span',
          { style: tw('min-w-0 whitespace-normal break-words') },
          ...(Array.isArray(content) ? content : [content])
        ),
      ];
    };
  },
});
