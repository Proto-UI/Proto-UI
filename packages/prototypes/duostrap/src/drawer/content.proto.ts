import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDrawerContent,
  type DrawerContentProps,
  type DrawerContentExposes,
} from '@proto.ui/prototypes-base/drawer';
import { useDrawerMotion } from './presentation';

export default definePrototype({
  name: 'duostrap-drawer-content',
  setup(def) {
    const behavior = asDrawerContent();
    // Base 负责尺寸、边缘、滚动与输入，Duostrap 沿用模态面板的外观。
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 flex flex-col border border-border bg-background bg-clip-padding text-foreground text-[14px] leading-[20px] shadow-[0_3px_7px_rgb(0_0_0/30%)] outline-none'
      ),
    });
    behavior.asTransition.configure({
      enterDuration: 300,
      leaveDuration: 300,
      completion: { kind: 'presentation', timeoutMs: 600 },
    });
    useDrawerMotion(behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DrawerContentProps, DrawerContentExposes>;
