import type { Prototype } from '../transition/base-bridge';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { BRUTALIST_FLAT_MOTION_TOKENS } from '../style';
import { asTableRow } from './base';
import type { BrutalistTableRowExposes, BrutalistTableRowProps } from './types';

export const tableRow = definePrototype({
  name: 'brutalist-table-row',
  setup(def) {
    asTableRow();
    // 分区仅决定外观，表格拓扑和无障碍仍由 Base 管理。
    const { section, lastInSection } = def.props.define({
      section: {
        type: 'enum',
        options: ['header', 'body', 'footer'] as const,
        default: 'body',
        empty: 'fallback',
      },
      lastInSection: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({ when: () => true, style: tw('table-row') });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(section) === 'header' || !read.get(lastInSection),
      style: tw('border-b border-black'),
    });
    def.rule({
      when: (read) => read.get(section) !== 'header' && read.get(lastInSection),
      style: tw('border-b-0'),
    });
    def.rule({
      when: (read) => read.get(section) === 'header',
      style: tw('bg-main text-main-foreground'),
    });
    def.rule({
      when: (read) => read.get(section) === 'footer',
      style: tw('border-t-2 border-black bg-secondary-background font-semibold'),
    });

    const hovered = def.state.define('brutalistTableRowHovered', { initialize: () => false });
    const enter = def.action('enterRow', (run) => run.set(hovered, true));
    const clear = def.action('clearRowHover', (run) => run.set(hovered, false));
    def.event.on('pointer.enter', enter);
    def.event.on('pointer.leave', clear);
    def.event.on('pointer.cancel', clear);
    def.lifecycle.onUnmounted(clear);
    def.rule({
      when: (read) => read.get(hovered) && read.get(section) === 'body',
      style: tw('bg-main/20'),
    });
    return (r) => r.slot();
  },
}) as Prototype<BrutalistTableRowProps, BrutalistTableRowExposes>;

export { tableRow as brutalistTableRow };
export default tableRow;
