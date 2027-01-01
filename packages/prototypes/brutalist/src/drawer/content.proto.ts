import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDrawerContent } from '@proto.ui/prototypes-base/drawer/content/proto';

const drawerContent = definePrototype({
  name: 'brutalist-drawer-content',
  setup(def) {
    const { side } = setupDrawerContent(def, {
      timing: { enterDuration: 200, leaveDuration: 200 },
      easing: [0.32, 0.72, 0, 1],
      maximum: { unit: 'available-minus-root-text', value: 6 },
    });
    def.rule({
      when: () => true,
      style: tw(
        'border-2 border-black bg-background text-foreground font-sans font-medium shadow-[4px_4px_0_0_#000] p-4 flex flex-col gap-4 outline-none'
      ),
    });
    // BRUTALIST_THEME maps --pui-radius-lg to 5px (rounded-base); round only the exposed edges.
    def.rule({ when: (read) => read.get(side) === 'bottom', style: tw('rounded-t-lg') });
    def.rule({ when: (read) => read.get(side) === 'top', style: tw('rounded-b-lg') });
    def.rule({ when: (read) => read.get(side) === 'left', style: tw('rounded-r-lg') });
    def.rule({ when: (read) => read.get(side) === 'right', style: tw('rounded-l-lg') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerContent;
