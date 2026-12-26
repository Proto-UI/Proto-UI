import { tw, type DefHandle, type State } from '@proto.ui/core';
import {
  FIELD,
  FIELD_DISABLED,
  FIELD_FOCUS,
  FIELD_INVALID,
  FIELD_INVALID_FOCUS,
  FIELD_STRONG,
  ROW_FIELD,
  ROW_FIELD_INVALID,
} from './content-surface';
import { FIELDSET_ROWS } from './fieldset/rows-context';

/** Whether the part stands in a card of rows, where a field has no fill of its own. */
export function fieldsetRow(def: DefHandle<any, any>): State<boolean> {
  const row = def.state.bool('liquidGlassRow', false);
  const sync = (run: { context: { tryRead(key: typeof FIELDSET_ROWS): object | null } }) =>
    row.set(run.context.tryRead(FIELDSET_ROWS) !== null, 'reason: fieldset rows');
  def.context.trySubscribe(FIELDSET_ROWS, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  return row;
}

type FieldPaintState = {
  /** The place of the caret: focus of the field, or the active slot of a code. */
  focus: State<boolean>;
  disabled: State<boolean>;
  invalid?: State<boolean>;
  row?: State<boolean>;
  /** What a row changes, when the field is not one line. */
  rowStyle?: string;
  disabledStyle?: string;
};

/** Fill, focus ring, invalid and disabled look of every text field of the family. */
export function setupFieldPaint(
  def: DefHandle<any, any>,
  {
    focus,
    disabled,
    invalid,
    row,
    rowStyle = ROW_FIELD,
    disabledStyle = FIELD_DISABLED,
  }: FieldPaintState,
  /** The size, then tokens that replace those of the common field. */
  size: string,
  override = ''
) {
  def.feedback.style.use(tw(size, FIELD, override));
  if (row) {
    def.rule({
      when: (w) => w.state(row).eq(true),
      intent: (i) => i.feedback.style.use(tw(rowStyle)),
    });
  }
  def.rule({
    when: (w) => w.meta('preference.contrast').eq('more'),
    intent: (i) => i.feedback.style.use(tw(FIELD_STRONG)),
  });
  def.rule({
    when: (w) =>
      invalid
        ? w.all(w.state(focus).eq(true), w.state(invalid).eq(false))
        : w.state(focus).eq(true),
    intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS)),
  });
  if (invalid) {
    def.rule({
      when: (w) => w.all(w.state(focus).eq(false), w.state(invalid).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FIELD_INVALID)),
    });
    def.rule({
      when: (w) => w.all(w.state(focus).eq(true), w.state(invalid).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FIELD_INVALID_FOCUS)),
    });
    if (row) {
      def.rule({
        when: (w) => w.all(w.state(row).eq(true), w.state(invalid).eq(true)),
        intent: (i) => i.feedback.style.use(tw(ROW_FIELD_INVALID)),
      });
    }
  }
  def.rule({
    when: (w) =>
      row ? w.all(w.state(disabled).eq(true), w.state(row).eq(false)) : w.state(disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw(disabledStyle)),
  });
  if (row) {
    def.rule({
      when: (w) => w.all(w.state(disabled).eq(true), w.state(row).eq(true)),
      intent: (i) => i.feedback.style.use(tw('text-muted-foreground cursor-not-allowed')),
    });
  }
}
