import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import {
  FIELD,
  FIELD_FOCUS,
  FIELD_INVALID,
  FIELD_INVALID_FOCUS,
  FIELD_STRONG,
  ROW_FIELD_INVALID,
} from '../content-surface';
import { FIELDSET_ROWS } from '../fieldset/rows-context';

export function setupFieldPaint04(
  def: Definition,
  focus: ReadHandle<boolean>,
  disabled: ReadHandle<boolean>,
  invalid: ReadHandle<boolean>,
  size: string,
  override: string,
  rowStyle: string,
  disabledStyle: string,
  respondToRow: boolean
) {
  const row = def.context.consumeOptional(FIELDSET_ROWS);
  const inRow = def.derive('liquidGlassRow', (r) => respondToRow && r.get(row).kind === 'some');
  const contrast = def.meta.preference('preference.contrast');
  def.rule({ when: () => true, style: tw(size, FIELD, override) });
  def.rule({ when: (r) => r.get(inRow), style: tw(rowStyle) });
  def.rule({ when: (r) => r.get(contrast) === 'more', style: tw(FIELD_STRONG) });
  def.rule({ when: (r) => r.get(focus) && !r.get(invalid), style: tw(FIELD_FOCUS) });
  def.rule({ when: (r) => !r.get(focus) && r.get(invalid), style: tw(FIELD_INVALID) });
  def.rule({ when: (r) => r.get(focus) && r.get(invalid), style: tw(FIELD_INVALID_FOCUS) });
  def.rule({ when: (r) => r.get(inRow) && r.get(invalid), style: tw(ROW_FIELD_INVALID) });
  def.rule({ when: (r) => r.get(disabled) && !r.get(inRow), style: tw(disabledStyle) });
  def.rule({
    when: (r) => r.get(disabled) && r.get(inRow),
    style: tw('text-muted-foreground cursor-not-allowed'),
  });
}
