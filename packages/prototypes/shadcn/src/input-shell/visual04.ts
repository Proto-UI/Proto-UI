import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { INPUT_SHELL_CONTROL_PROFILES } from './paint';

const CONTROL_BASE =
  'min-w-0 w-full grow rounded-none border-0 bg-transparent shadow-none outline-none ring-0 text-foreground selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground';

export function setupInputShellControlPaint04(def: Definition, disabled: ReadHandle<boolean>) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const viewport = def.meta.preference('preference.viewport');
  def.rule({ when: () => true, style: tw(CONTROL_BASE) });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const id = SHADCN_STYLE_IDS[i]!;
    def.rule({
      when: (r) => r.get(style) === id,
      style: tw(INPUT_SHELL_CONTROL_PROFILES[id]),
    });
    def.rule({
      when: (r) => r.get(style) === id && r.get(viewport) === 'wide',
      style: tw(id === 'lyra' ? 'text-xs' : id === 'mira' ? 'text-xs leading-relaxed' : 'text-sm'),
    });
  }
  def.rule({
    when: (r) => r.get(disabled),
    style: tw('cursor-not-allowed opacity-50'),
  });
}
