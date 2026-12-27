import { definePrototype, tw } from '@proto.ui/core/authoring';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { COMMAND_INPUT_PAINT_04 } from '../command/paint-context';
import { INPUT_SHELL_PAINT_04 } from './paint-context';

export const INPUT_SHELL_PROJECTED_STYLES = SHADCN_STYLE_IDS;

const FOCUS_INDICATOR_OPTIONS = ['ring', 'none'] as const;

const SHELL_PROFILE_RECIPES = [
  [
    'vega',
    'border h-9 rounded-md border-input bg-transparent shadow-xs transition-[color,box-shadow]',
    'border-ring ring-3 ring-ring/50',
    'border-destructive ring-destructive/20 ring-3',
    'border-destructive/50 ring-destructive/40',
    'border h-8 rounded-lg border-input/30 bg-input/30 shadow-none',
  ],
  [
    'nova',
    'border h-8 rounded-lg border-input bg-transparent transition-colors',
    'border-ring ring-3 ring-ring/50',
    'border-destructive ring-destructive/20 ring-3',
    'border-destructive/50 ring-destructive/40',
    'border h-8 rounded-lg border-input/30 bg-input/30 shadow-none',
  ],
  [
    'maia',
    'border h-9 rounded-[var(--pui-radius-4xl)] border-input bg-input/30 transition-colors',
    'border-ring ring-3 ring-ring/50',
    'border-destructive ring-destructive/20 ring-3',
    'border-destructive/50 ring-destructive/40',
    'border h-9 rounded-[var(--pui-radius-4xl)] border-input bg-input/30 transition-colors',
  ],
  [
    'lyra',
    'border h-8 rounded-none border-input bg-transparent transition-colors',
    'border-ring ring-1 ring-ring/50',
    'border-destructive ring-destructive/20 ring-1',
    'border-destructive/50 ring-destructive/40',
    'h-8 rounded-none border-0 border-input/30 bg-input/30 shadow-none',
  ],
  [
    'mira',
    'border h-7 rounded-md border-input bg-input/20 transition-colors',
    'border-ring ring-2 ring-ring/30',
    'border-destructive ring-destructive/20 ring-2',
    'border-destructive/50 ring-destructive/40',
    'border h-8 rounded-md border-input bg-input/20 transition-colors',
  ],
  [
    'luma',
    'border h-9 rounded-[var(--pui-radius-4xl)] border-transparent bg-input/50 transition-[color,box-shadow,background-color]',
    'border-ring ring-3 ring-ring/30',
    'border-destructive ring-destructive/20 ring-3',
    'border-destructive/50 ring-destructive/40',
    'border h-9 rounded-[var(--pui-radius-4xl)] border-transparent bg-input/50 transition-[color,box-shadow,background-color]',
  ],
  [
    'sera',
    'border h-10 rounded-none border-transparent border-b-input bg-transparent transition-[color,border-color]',
    'border-b-ring',
    'border-b-destructive',
    'border-b-destructive/50',
    'border h-10 rounded-none border-transparent border-b-input bg-transparent px-3 transition-[color,border-color]',
  ],
  [
    'rhea',
    'border h-8 rounded-[var(--pui-radius-2xl)] border-transparent bg-input/50 transition-[color,box-shadow] duration-200',
    'border-ring ring-3 ring-ring/30',
    'border-destructive ring-destructive/20 ring-3',
    'border-destructive/50 ring-destructive/40',
    'border h-8 rounded-[var(--pui-radius-2xl)] border-transparent bg-input/50 transition-[color,box-shadow] duration-200',
  ],
  [
    'new-york-v4',
    'border h-9 rounded-md border-input bg-transparent shadow-xs transition-[color,box-shadow]',
    'border-ring ring-3 ring-ring/50',
    'border-destructive ring-destructive/20',
    'ring-destructive/40',
    'h-auto rounded-none border-0 bg-transparent shadow-none',
  ],
] as const;

export const inputShell = definePrototype({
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
  name: 'shadcn-input-shell',
  setup(def) {
    def.context.provide(INPUT_SHELL_PAINT_04, () => ({ grouped: true }));
    const scope = setupShadcnStyleScope04(def);
    const props = def.props.define({
      focusVisible: { type: 'boolean', default: false },
      disabled: { type: 'boolean', default: false },
      invalid: { type: 'boolean', default: false },
      focusIndicator: {
        type: 'enum',
        options: FOCUS_INDICATOR_OPTIONS,
        empty: 'fallback',
        default: 'ring',
      },
    });
    const style = def.derive<ShadcnStyleId>('inputShellStyle', (read) => {
      const next = read.get(scope);
      return next === 'inherit' ? 'new-york-v4' : next;
    });
    const commandPaint = def.context.consumeOptional(COMMAND_INPUT_PAINT_04);
    const command = def.derive<boolean>('commandInputPaint', (read) => {
      const paint = read.get(commandPaint);
      return paint.kind === 'some' && paint.value.command === true;
    });
    const menu = def.derive<boolean>('commandMenuInputPaint', (read) => {
      const paint = read.get(commandPaint);
      return (
        paint.kind === 'some' && paint.value.command === true && paint.value.presentation === 'menu'
      );
    });
    const colorScheme = def.meta.preference('preference.colorScheme');

    def.rule({
      when: () => true,
      style: tw('relative flex w-full min-w-0 items-center outline-none'),
    });
    for (let i = 0; i < SHELL_PROFILE_RECIPES.length; i++) {
      const recipe = SHELL_PROFILE_RECIPES[i]!;
      const id = recipe[0];
      const shellTokens = recipe[1];
      const focusTokens = recipe[2];
      const invalidTokens = recipe[3];
      const darkInvalidTokens = recipe[4];
      const commandTokens = recipe[5];
      def.rule({
        when: (read) => read.get(style) === id && !read.get(command),
        style: tw(shellTokens),
      });
      def.rule({
        when: (read) => read.get(style) === id && read.get(command) && !read.get(menu),
        style: tw(commandTokens),
      });
      def.rule({
        when: (read) =>
          read.get(style) === id &&
          !read.get(command) &&
          !read.get(props.invalid) &&
          read.get(props.focusVisible) &&
          read.get(props.focusIndicator) === 'ring',
        style: tw(focusTokens),
      });
      def.rule({
        when: (read) => read.get(style) === id && !read.get(command) && read.get(props.invalid),
        style: tw(invalidTokens),
      });
      def.rule({
        when: (read) =>
          read.get(style) === id &&
          !read.get(command) &&
          read.get(props.invalid) &&
          read.get(colorScheme) === 'dark',
        style: tw(darkInvalidTokens),
      });
    }
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        !read.get(command) &&
        read.get(props.invalid) &&
        read.get(props.focusVisible) &&
        read.get(props.focusIndicator) === 'ring',
      style: tw('ring-3'),
    });
    // Border/inset belong to the opted-in Command wrapper. This still wraps
    // exactly one editor; no addon or additional focus/interaction owner.
    def.rule({
      when: (read) => read.get(menu),
      style: tw('h-9 flex-1 rounded-none border-0 bg-transparent shadow-none'),
    });
    def.rule({
      when: (read) => {
        const id = read.get(style);
        return (
          (id === 'vega' ||
            id === 'nova' ||
            id === 'lyra' ||
            id === 'mira' ||
            id === 'new-york-v4') &&
          !read.get(command) &&
          read.get(colorScheme) === 'dark'
        );
      },
      style: tw('bg-input/30'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'mira' &&
        read.get(command) &&
        !read.get(menu) &&
        read.get(colorScheme) === 'dark',
      style: tw('bg-input/30'),
    });
    // The actual editor remains the sole opacity/disabled/focus owner.
    def.rule({
      when: (read) => !read.get(command) && read.get(props.disabled),
      style: tw('cursor-not-allowed'),
    });
    def.rule({
      when: (read) => {
        const id = read.get(style);
        return (id === 'nova' || id === 'lyra') && !read.get(command) && read.get(props.disabled);
      },
      style: tw('bg-input/50'),
    });
    def.rule({
      when: (read) => {
        const id = read.get(style);
        return (
          (id === 'nova' || id === 'lyra') &&
          !read.get(command) &&
          read.get(props.disabled) &&
          read.get(colorScheme) === 'dark'
        );
      },
      style: tw('bg-input/80'),
    });
    return (r) => r.slot();
  },
});

export default inputShell;
