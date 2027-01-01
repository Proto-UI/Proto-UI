import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDrawerContent } from '@proto.ui/prototypes-base/drawer/content/proto';

const drawerContent = definePrototype({
  name: 'duostrap-drawer-content',
  setup(def) {
    const { side } = setupDrawerContent(def, {
      timing: { enterDuration: 300, leaveDuration: 300 },
      easing: [0.25, 0.1, 0.25, 1],
    });
    // A Proto extension using modal box vocabulary, not a Bootstrap Drawer or
    // jQuery component. Base retains extent, edge, scroll and input ownership.
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 flex flex-col border border-border bg-background bg-clip-padding text-foreground text-[14px] leading-[20px] shadow-[0_3px_7px_rgb(0_0_0/30%)] outline-none'
      ),
    });
    def.rule({ when: (read) => read.get(side) === 'bottom', style: tw('rounded-t-[6px]') });
    def.rule({ when: (read) => read.get(side) === 'top', style: tw('rounded-b-[6px]') });
    def.rule({ when: (read) => read.get(side) === 'left', style: tw('rounded-r-[6px]') });
    def.rule({ when: (read) => read.get(side) === 'right', style: tw('rounded-l-[6px]') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerContent;
