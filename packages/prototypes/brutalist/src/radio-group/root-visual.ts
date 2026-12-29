import { tw, type Definition } from '@proto.ui/core/authoring';

export function setupRadioGroupRootVisual(def: Definition) {
  def.rule({ when: () => true, style: tw('grid w-full gap-2 text-foreground') });
}
