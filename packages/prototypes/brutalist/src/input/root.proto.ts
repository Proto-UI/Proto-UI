import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputRoot } from '@proto.ui/prototypes-base/input/root/proto';

/** Neo input.tsx at 3306a802; Base remains the only editor and value owner. */
const inputRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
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
  name: 'brutalist-input-root',
  setup(def) {
    const { disabled, readOnly, focusVisible } = asInputRoot();
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.rule({
      when: () => true,
      style: tw(
        'flex h-10 w-full rounded-base border-2 border-border bg-secondary-background px-3 py-2 text-sm font-sans font-medium text-foreground placeholder:text-muted-foreground selection:bg-main selection:text-main-foreground'
      ),
    });
    def.rule({
      when: (r) => r.get(focusVisible),
      style: tw(
        'outline-none forced-colors-focus-outline ring-2 ring-offset-2 ring-offset-background'
      ),
    });
    // Light mode keeps literal #000000 (`ring-black`) even under customized `--ring`;
    // dark mode switches exclusively to `ring-ring` (#f5f5f5) without colliding in cascade.
    def.rule({
      when: (r) => r.get(focusVisible) && r.get(colorScheme) !== 'dark',
      style: tw('ring-black'),
    });
    def.rule({
      when: (r) => r.get(focusVisible) && r.get(colorScheme) === 'dark',
      style: tw('ring-ring'),
    });
    def.rule({
      when: (r) => r.get(readOnly),
      style: tw('bg-muted'),
    });
    def.rule({
      when: (r) => r.get(disabled),
      style: tw('cursor-not-allowed opacity-50'),
    });
    return () => null;
  },
});

export default inputRoot;
