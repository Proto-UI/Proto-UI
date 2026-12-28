import { tw, type Definition } from '@proto.ui/core/authoring';
import type { DrawerCommand } from '@proto.ui/prototypes-base/drawer/trigger/proto';

// Drawer 命令保留平面按钮的密度与换行规则，不添加位移、阴影或扩展命中区域。
export function setupDrawerCommandPaint(
  def: Definition,
  { focusVisible, disabled }: DrawerCommand
) {
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex items-center justify-center rounded-base border-2 border-foreground bg-background min-h-10 px-4 py-2 text-sm font-medium min-w-0 max-w-full whitespace-normal wrap-anywhere text-center outline-none'
    ),
  });
  def.rule({ when: (read) => read.get(focusVisible), style: tw('ring-2 ring-ring ring-offset-2') });
  def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50 cursor-not-allowed') });
}
