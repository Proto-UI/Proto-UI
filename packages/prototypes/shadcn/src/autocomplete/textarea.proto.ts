import { definePrototype, tw } from '@proto.ui/core';
import {
  asAutocompleteTextarea,
  type AutocompleteTextareaExposes,
  type AutocompleteTextareaProps as BaseAutocompleteTextareaProps,
} from '@proto.ui/prototypes-base/autocomplete';
import { type ShadcnStyleProps } from '../style-scope';
import { setupSearchInputPaint } from '../combobox/visual';

export type AutocompleteTextareaProps = BaseAutocompleteTextareaProps &
  ShadcnStyleProps & { invalid?: boolean };
export type { AutocompleteTextareaExposes };

export default definePrototype<AutocompleteTextareaProps, AutocompleteTextareaExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-autocomplete-textarea',
  modules: asAutocompleteTextarea.modules,
  setup(def) {
    const behavior = asAutocompleteTextarea();
    const disabled = behavior.getState!('disabled')!;
    const focusVisible = behavior.getState!('focusVisible')!;
    def.props.define({ invalid: { type: 'boolean', empty: 'fallback' } });
    def.props.setDefaults({ invalid: false });
    setupSearchInputPaint(def, { disabled, focusVisible });
    def.rule({
      when: (w) => w.t(),
      intent: (i) => i.feedback.style.use(tw('h-auto min-h-16 py-2 flex-1 resize-y')),
    });
    def.rule({
      when: (w) => w.prop('invalid').eq(true),
      intent: (i) => i.feedback.style.use(tw('border-destructive ring-destructive/20')),
    });
    def.rule({
      when: (w) => w.all(w.prop('invalid').eq(true), w.state(focusVisible).eq(true)),
      intent: (i) => i.feedback.style.use(tw('border-destructive ring-3 ring-destructive/30')),
    });
    def.rule({
      when: (w) => w.not(w.meta('preference.reducedMotion').eq('no-preference')),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    return () => null;
  },
});
