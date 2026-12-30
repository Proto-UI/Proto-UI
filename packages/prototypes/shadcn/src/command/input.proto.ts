import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from '../combobox/base-facts';
import { asCommandInput, type CommandInputExposes } from '@proto.ui/prototypes-base/command';
import type { CommandInputProps } from './types';
import { inputGrouped } from '../combobox/visual';
import { setupCommandPartPaint } from './visual';
const editor = definePrototype({
  name: 'shadcn-command-input',
  setup(def) {
    const behavior = asCommandInput();
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const { style, presentation } = setupCommandPartPaint(def, 'input');
    const grouped = inputGrouped(def);
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 w-full grow border-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground'
      ),
    });
    // The bounded InputShell contract currently excludes addons. Adopt the
    // same profile's ordinary Input inset for this icon-free editor; upstream
    // Command otherwise gets its leading space from a real Search addon.
    // MIT shadcn-ui/ui@24a1642, style-*.css .cn-input. Keep NY wrapper px-3
    // and Sera's existing input/shell inset unchanged; no standalone override.
    const noAddonInsets = [
      ['vega', 'px-2.5'],
      ['nova', 'px-2.5'],
      ['maia', 'px-3'],
      ['lyra', 'px-2.5'],
      ['mira', 'px-2'],
      ['luma', 'px-3'],
      ['rhea', 'px-2.5'],
    ] as const;
    for (const [profile, inset] of noAddonInsets) {
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(grouped) && read.get(presentation) === 'default',
        style: tw(inset),
      });
    }
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && !read.get(grouped),
      style: tw('rounded-md'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4' || read.get(grouped),
      style: tw('rounded-none'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    return () => null;
  },
}) as Prototype<CommandInputProps, CommandInputExposes>;
editor.modules = asCommandInput.modules;
export default editor;
