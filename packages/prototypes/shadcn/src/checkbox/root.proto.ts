import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox/root/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
const checkboxRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-checkbox-root',
  setup(def) {
    const { checked, indeterminate, disabled, focusVisible } = asCheckboxRoot();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.rule({ when: () => true, style: tw('shrink-0 outline-none select-none') });
    def.rule({
      when: (r) => r.get(style) === 'new-york-v4',
      style: tw(
        'flex size-4 items-center justify-center rounded-[4px] border border-input bg-transparent shadow-xs'
      ),
    });
    def.rule({
      when: (r) => r.get(style) === 'vega',
      style: tw(
        'flex size-4 items-center justify-center rounded-[4px] border border-input shadow-xs transition-shadow'
      ),
    });
    def.rule({
      when: (r) => r.get(style) === 'nova',
      style: tw(
        'flex size-4 items-center justify-center rounded-[4px] border border-input transition-colors'
      ),
    });
    def.rule({
      when: (r) => r.get(style) === 'maia',
      style: tw(
        'flex size-4 items-center justify-center rounded-[6px] border border-input transition-shadow'
      ),
    });
    def.rule({
      when: (r) => r.get(style) === 'lyra',
      style: tw(
        'flex size-4 items-center justify-center rounded-none border border-input transition-colors'
      ),
    });
    def.rule({
      when: (r) => r.get(style) === 'mira',
      style: tw(
        'flex size-4 items-center justify-center rounded-[4px] border border-input transition-shadow'
      ),
    });
    def.rule({
      when: (r) => r.get(style) === 'luma' || r.get(style) === 'rhea',
      style: tw(
        'flex size-4 items-center justify-center rounded-[5px] border border-transparent bg-input/90 transition-shadow'
      ),
    });
    def.rule({
      when: (r) => r.get(style) === 'sera',
      style: tw(
        'flex size-4.5 items-center justify-center rounded-none border border-input bg-transparent transition-shadow'
      ),
    });
    def.rule({
      when: (r) =>
        r.get(colorScheme) === 'dark' &&
        !r.get(checked) &&
        !r.get(indeterminate) &&
        (r.get(style) === 'new-york-v4' ||
          r.get(style) === 'vega' ||
          r.get(style) === 'nova' ||
          r.get(style) === 'maia' ||
          r.get(style) === 'lyra' ||
          r.get(style) === 'mira' ||
          r.get(style) === 'sera'),
      style: tw('bg-input/30'),
    });
    def.rule({
      when: (r) =>
        r.get(colorScheme) === 'dark' &&
        !r.get(checked) &&
        !r.get(indeterminate) &&
        (r.get(style) === 'luma' || r.get(style) === 'rhea'),
      style: tw('bg-input/50 border-input/50'),
    });
    def.rule({
      when: (r) => r.get(checked) || r.get(indeterminate),
      style: tw('bg-primary text-primary-foreground border-primary'),
    });
    def.rule({
      when: (r) =>
        r.get(focusVisible) &&
        (r.get(style) === 'new-york-v4' || r.get(style) === 'vega' || r.get(style) === 'nova'),
      style: tw('border-ring ring-ring/50 ring-3'),
    });
    def.rule({
      when: (r) => r.get(focusVisible) && r.get(style) === 'maia',
      style: tw('border-ring ring-ring/50 ring-[3px]'),
    });
    def.rule({
      when: (r) => r.get(focusVisible) && r.get(style) === 'lyra',
      style: tw('border-ring ring-ring/50 ring-1'),
    });
    def.rule({
      when: (r) => r.get(focusVisible) && (r.get(style) === 'mira' || r.get(style) === 'sera'),
      style: tw('border-ring ring-ring/30 ring-2'),
    });
    def.rule({
      when: (r) => r.get(focusVisible) && (r.get(style) === 'luma' || r.get(style) === 'rhea'),
      style: tw('border-ring ring-ring/30 ring-3'),
    });
    def.rule({ when: (r) => r.get(disabled), style: tw('cursor-not-allowed opacity-50') });
    return (r) => r.slot();
  },
});
export default checkboxRoot;
