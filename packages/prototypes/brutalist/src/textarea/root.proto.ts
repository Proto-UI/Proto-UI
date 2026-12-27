import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTextareaRoot } from '@proto.ui/prototypes-base/textarea/root/proto';
import { BRUTALIST_FOCUS_TOKENS } from '../style';

const textareaRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-textarea-root',
  setup(def) {
    const { disabled, focusVisible } = asTextareaRoot();
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.rule({
      when: () => true,
      style: tw(
        'flex min-h-[80px] w-full resize-y rounded-base border-2 border-border bg-secondary-background px-3 py-2 font-sans font-medium text-sm text-foreground placeholder:text-muted-foreground outline-none selection:bg-main selection:text-main-foreground'
      ),
    });
    def.rule({
      when: (r) => r.get(colorScheme) === 'dark',
      style: tw('border-foreground'),
    });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (r) => r.get(disabled),
      style: tw('cursor-not-allowed opacity-50'),
    });
    return () => null;
  },
});

export default textareaRoot;
