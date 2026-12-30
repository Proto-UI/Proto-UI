import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeRoot } from '@proto.ui/prototypes-base/tree';

// Bootstrap has no Tree. The content follows less/navs.less .nav-list inside a .well frame, and the
// Toggle follows .btn-mini.
export default definePrototype({
  name: 'duostrap-tree-root',
  setup(def) {
    asTreeRoot();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 max-w-full m-0 px-[12px] py-[8px] list-none rounded-[4px] border border-[#e5e5e5] bg-[#f5f5f5] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)] font-sans text-[14px] leading-[20px] text-[#333]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
