import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';

export function setupSearchEmptyPaint(def: Definition, visible: ReadHandle<boolean>) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  def.rule({
    when: () => true,
    style: tw('w-full justify-center py-2 text-center text-muted-foreground'),
  });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const id = SHADCN_STYLE_IDS[i]!;
    def.rule({
      when: (read) => read.get(style) === id,
      style: tw(id === 'lyra' ? 'text-xs' : id === 'mira' ? 'text-xs leading-relaxed' : 'text-sm'),
    });
  }
  def.rule({ when: (read) => read.get(visible), style: tw('flex') });
}
