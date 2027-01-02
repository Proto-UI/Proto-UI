import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';

/** Both switches use the same checked/hovered/pressed surface. Field alone owns error presentation. */
export function paintSwitchSurface(
  def: Definition,
  percentage: ReadHandle<number>,
  hovered: ReadHandle<boolean>,
  pressed: ReadHandle<boolean>,
  disabled: ReadHandle<boolean>
) {
  def.rule({
    when: () => true,
    style: tw(
      'relative inline-flex h-6 w-10 shrink-0 items-center justify-start border border-[#b3b3b3] overflow-hidden bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x] select-none cursor-pointer rounded-[5px] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
    ),
  });
  def.rule({
    when: (read) => read.get(percentage) < 50 && read.get(hovered) && !read.get(disabled),
    style: tw('bg-[#e6e6e6_none_0_0_repeat-x]'),
  });
  def.rule({
    when: (read) => read.get(percentage) >= 50,
    style: tw('border-primary bg-[#006dcc_linear-gradient(#08c,#04c)_0_0_repeat-x]'),
  });
  def.rule({
    when: (read) => read.get(percentage) >= 50 && read.get(hovered) && !read.get(disabled),
    style: tw('bg-[#04c_linear-gradient(#08c,#04c)_0_-15px_repeat-x]'),
  });
  def.rule({
    when: (read) => read.get(pressed) && !read.get(disabled),
    style: tw('shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'),
  });
}
