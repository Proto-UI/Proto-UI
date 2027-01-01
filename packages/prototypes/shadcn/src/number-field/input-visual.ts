import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';

/** What the number editors add to the paint of the Input. */
export function setupNumberInputVisual(
  def: Definition,
  state: { readonly disabled: ReadHandle<boolean>; readonly readOnly: ReadHandle<boolean> }
) {
  def.rule({ when: () => true, style: tw('block flex-1 tabular-nums') });
  def.rule({
    when: (read) => read.get(state.readOnly) && !read.get(state.disabled),
    style: tw('bg-muted/50 text-muted-foreground'),
  });
}
