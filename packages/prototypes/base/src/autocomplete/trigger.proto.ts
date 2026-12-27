import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupTrigger } from '../search-primitives/authoring';
import { AUTOCOMPLETE_CONTEXT, AUTOCOMPLETE_FAMILY } from '../search-primitives/identities';

export type { SearchTriggerProps as AutocompleteTriggerProps } from '../search-primitives/authoring';

export const asAutocompleteTrigger = defineAsHook({
  name: 'as-autocomplete-trigger',
  setup(def) {
    const button = setupTrigger(def, AUTOCOMPLETE_FAMILY, AUTOCOMPLETE_CONTEXT);
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
    const clear = def.action('clearPointer', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    });
    const release = def.action('release', (run) => run.set(pressed, false));
    def.event.on(
      'pointer.enter',
      def.action('hover', (run) => {
        if (!run.get(button.disabled)) run.set(hovered, true);
      })
    );
    def.event.on(
      'pointer.down',
      def.action('press', (run) => {
        if (!run.get(button.disabled)) run.set(pressed, true);
      })
    );
    def.event.on('pointer.up', release);
    def.event.on('press.commit', release);
    def.event.on('pointer.leave', clear);
    def.event.on('pointer.cancel', clear);
    def.event.on('press.cancel', clear);
    def.lifecycle.onUnmounted(clear);
    def.observe(button.disabled, clear);
    return { ...button, hovered, pressed };
  },
});

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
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
  name: 'base-autocomplete-trigger',
  setup() {
    asAutocompleteTrigger();
    return (r) => r.slot();
  },
});
