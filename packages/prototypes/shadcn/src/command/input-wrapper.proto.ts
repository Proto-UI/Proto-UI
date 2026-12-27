import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { type ShadcnStyleId } from '../style-scope/ids';
import {
  COMMAND_INPUT_PAINT,
  COMMAND_INPUT_PAINT_04,
  type CommandInputPaint04,
  type LegacyCommandInputPaint,
} from './paint-context';

const WRAPPER_RECIPES: readonly (readonly [ShadcnStyleId, string])[] = [
  ['vega', 'p-1 pb-0'],
  ['nova', 'p-1 pb-0'],
  ['maia', 'p-1 pb-0'],
  ['lyra', 'border-b pb-0'],
  ['mira', 'p-1 pb-0'],
  ['luma', 'p-1 pb-0'],
  ['sera', 'p-1'],
  ['rhea', 'p-1 pb-0'],
  ['new-york-v4', 'flex h-9 items-center gap-2 border-b px-3'],
];

/** Passive source padding only; compose InputShell and CommandInput beneath it. */
export const commandInputWrapper = definePrototype({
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
  name: 'shadcn-command-input-wrapper',
  setup(def) {
    const props = def.props.define({
      presentation: {
        type: 'enum',
        options: ['default', 'menu'] as const,
        default: 'default',
        empty: 'fallback',
      },
    });
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');

    def.context.provide(
      COMMAND_INPUT_PAINT,
      (read): LegacyCommandInputPaint => ({
        command: true,
        presentation: read.get(props.presentation) === 'menu' ? 'menu' : 'default',
        legacy: true,
      })
    );
    def.context.provide(
      COMMAND_INPUT_PAINT_04,
      (read): CommandInputPaint04 => ({
        command: true,
        presentation: read.get(props.presentation) === 'menu' ? 'menu' : 'default',
      })
    );

    def.rule({
      when: () => true,
      style: tw('min-w-0 w-full'),
    });
    // Presentation only. A caller may slot an aria-hidden decorative glyph next
    // to the single-control InputShell; this is not an actionable input prefix.
    def.rule({
      when: (read) => read.get(props.presentation) === 'menu',
      style: tw(
        'flex h-9 shrink-0 items-center gap-2 rounded-md border border-input bg-input/50 px-3'
      ),
    });
    for (let i = 0; i < WRAPPER_RECIPES.length; i++) {
      const recipe = WRAPPER_RECIPES[i]!;
      const id = recipe[0];
      const tokens = recipe[1];
      def.rule({
        when: (read) => read.get(props.presentation) === 'default' && read.get(style) === id,
        style: tw(tokens),
      });
    }
    return (r) => r.slot();
  },
});

export default commandInputWrapper;
