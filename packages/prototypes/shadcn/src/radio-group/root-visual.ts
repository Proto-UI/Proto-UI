import { tw, type Definition } from '@proto.ui/core/authoring';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

/** The group lends its style to its items, and sets their distance. */
export function setupRadioGroupRootVisual(def: Definition) {
  const scope = setupShadcnStyleScope04(def);
  def.rule({ when: () => true, style: tw('grid w-full') });
  const close = def.derive<boolean>('radioGroupClose', (read) => {
    const style = read.get(scope);
    return style === 'inherit' || style === 'nova' || style === 'lyra';
  });
  def.rule({ when: (read) => read.get(close), style: tw('gap-2') });
  def.rule({ when: (read) => !read.get(close), style: tw('gap-3') });
}
