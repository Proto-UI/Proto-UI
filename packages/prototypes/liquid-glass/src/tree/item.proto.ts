import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeItem } from '@proto.ui/prototypes-base/tree';
import { DISCLOSURE_HELD, OUTLINE_ROW, OUTLINE_ROW_FINE, ROW_TOP_LINE } from '../disclosure-row';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from '../interactive-surface';

export default definePrototype({
  name: 'liquid-glass-tree-item',
  setup(def) {
    const { selected, branch, hidden, disabled, pressed, focusVisible } = asTreeItem();
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw(OUTLINE_ROW) });
    def.rule({ when: (read) => !read.get(hidden), style: tw('flex') });
    // The arrow of the Toggle stands on the end of the row.
    def.rule({ when: (read) => read.get(branch), style: tw('pe-12') });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(OUTLINE_ROW_FINE) });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled) && read.get(profile) !== 'fine',
      style: tw(DISCLOSURE_HELD),
    });
    def.rule({ when: (read) => read.get(selected), style: tw('bg-fill font-medium') });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('text-muted-foreground', COMMAND_DISABLED_FOCUSABLE),
    });
    return (r) =>
      r.el('div', {}, [
        r.el('div', { style: r.get(profile) === 'fine' ? tw('hidden') : tw(ROW_TOP_LINE) }, []),
        r.slot(),
      ]);
  },
});
