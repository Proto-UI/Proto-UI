import { defineHook, tw, type State } from '@proto.ui/core';
import type {
  DuostrapTableRootExposes,
  DuostrapTableRootProps,
  DuostrapTableRowExposes,
  DuostrapTableRowProps,
  DuostrapTableHeaderCellExposes,
  DuostrapTableHeaderCellProps,
  DuostrapTableCellExposes,
  DuostrapTableCellProps,
} from './types';

export const useTableRootPaint = defineHook<
  DuostrapTableRootProps,
  DuostrapTableRootExposes,
  {},
  void
>({
  name: 'duostrap-table-root-paint',
  setup(def) {
    def.props.define({
      bordered: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ bordered: false });
    // Bootstrap v2.3.2 less/tables.less: baseline .table plus optional .table-bordered frame.
    def.feedback.style.use(
      tw(
        'table w-full max-w-full mb-[20px] border-collapse border-spacing-0 bg-transparent text-[14px] leading-[20px] text-foreground'
      )
    );
    def.rule({
      when: (w) => w.prop('bordered').eq(true),
      intent: (i) => i.feedback.style.use(tw('border border-border rounded-[4px]')),
    });
  },
});

export const useTableRowPaint = defineHook<
  DuostrapTableRowProps,
  DuostrapTableRowExposes,
  {},
  void
>({
  name: 'duostrap-table-row-paint',
  setup(def) {
    def.props.define({
      section: { type: 'enum', options: ['header', 'body', 'footer'], empty: 'fallback' },
      striped: { type: 'boolean', empty: 'fallback' },
      hoverable: { type: 'boolean', empty: 'fallback' },
      tone: { type: 'enum', options: ['default', 'info', 'warning', 'error'], empty: 'fallback' },
    });
    def.props.setDefaults({
      section: 'body',
      striped: false,
      hoverable: false,
      tone: 'default',
    });
    def.feedback.style.use(tw('table-row'));
    def.rule({
      when: (w) => w.prop('section').eq('footer'),
      intent: (i) => i.feedback.style.use(tw('bg-secondary font-bold')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('striped').eq(true),
          w.prop('section').eq('body'),
          w.prop('tone').eq('default')
        ),
      intent: (i) => i.feedback.style.use(tw('bg-secondary')),
    });
    def.rule({
      when: (w) => w.prop('tone').eq('info'),
      intent: (i) => i.feedback.style.use(tw('bg-[#d9edf7] text-[#333]')),
    });
    def.rule({
      when: (w) => w.prop('tone').eq('warning'),
      intent: (i) => i.feedback.style.use(tw('bg-[#fcf8e3] text-[#333]')),
    });
    def.rule({
      when: (w) => w.prop('tone').eq('error'),
      intent: (i) => i.feedback.style.use(tw('bg-destructive/15 text-foreground')),
    });
    // Passive hover observation only: no Trigger, selection, focus or action owner.
    const hovered = def.state.bool('duostrapTableRowHovered', false);
    const clearHover = () => hovered.set(false, 'reason: passive table row hover ends');
    def.event.on('pointer.enter', () =>
      hovered.set(true, 'reason: passive table row pointer enters')
    );
    def.event.on('pointer.leave', clearHover);
    def.event.on('pointer.cancel', clearHover);
    def.lifecycle.onUnmounted(clearHover);
    def.rule({
      when: (w) =>
        w.all(
          w.state(hovered).eq(true),
          w.prop('hoverable').eq(true),
          w.prop('section').eq('body'),
          w.prop('tone').eq('default')
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted')),
    });
  },
});

export const useTableHeaderCellPaint = defineHook<
  DuostrapTableHeaderCellProps,
  DuostrapTableHeaderCellExposes,
  {},
  { row: State<number> }
>({
  name: 'duostrap-table-header-cell-paint',
  setup(def, { row }) {
    def.props.define({
      condensed: { type: 'boolean', empty: 'fallback' },
      bordered: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ condensed: false, bordered: false });
    def.feedback.style.use(tw('table-cell leading-[20px] text-start font-bold border-border'));
    def.rule({
      when: (w) => w.prop('condensed').eq(false),
      intent: (i) => i.feedback.style.use(tw('p-[8px]')),
    });
    def.rule({
      when: (w) => w.prop('condensed').eq(true),
      intent: (i) => i.feedback.style.use(tw('px-[5px] py-[4px]')),
    });
    def.rule({
      when: (w) => w.prop('bordered').eq(true),
      intent: (i) => i.feedback.style.use(tw('border-l')),
    });
    // Base has no thead/tbody owners. Its explicit header kind is the lawful
    // presentation distinction: column headings bottom-align, row headings do not.
    def.rule({
      when: (w) => w.prop('headerKind').eq('column'),
      intent: (i) => i.feedback.style.use(tw('align-bottom')),
    });
    def.rule({
      when: (w) => w.not(w.prop('headerKind').eq('column')),
      intent: (i) => i.feedback.style.use(tw('align-top')),
    });
    // Table Structure publishes one-based coordinates for ARIA. Preserve the
    // first-heading-row border exception without inferring topology from slot text.
    def.rule({
      when: (w) => w.not(w.all(w.prop('headerKind').eq('column'), w.state(row).eq(1))),
      intent: (i) => i.feedback.style.use(tw('border-t')),
    });
  },
});

export const useTableCellPaint = defineHook<
  DuostrapTableCellProps,
  DuostrapTableCellExposes,
  {},
  void
>({
  name: 'duostrap-table-cell-paint',
  setup(def) {
    def.props.define({
      condensed: { type: 'boolean', empty: 'fallback' },
      bordered: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ condensed: false, bordered: false });
    def.feedback.style.use(
      tw('table-cell leading-[20px] align-top font-normal border-t border-border')
    );
    def.rule({
      when: (w) => w.prop('condensed').eq(false),
      intent: (i) => i.feedback.style.use(tw('p-[8px]')),
    });
    def.rule({
      when: (w) => w.prop('condensed').eq(true),
      intent: (i) => i.feedback.style.use(tw('px-[5px] py-[4px]')),
    });
    def.rule({
      when: (w) => w.prop('bordered').eq(true),
      intent: (i) => i.feedback.style.use(tw('border-l')),
    });
  },
});
