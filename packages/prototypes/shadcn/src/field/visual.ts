import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { setupShadcnStyleScope04, setupShadcnStyleSelection04 } from '../style-scope/authoring';

/** Distance and colour of `.cn-field`. Base alone owns validation and the relations. */
export function setupFieldRootVisual(def: Definition, invalid: ReadHandle<boolean>) {
  const scope = setupShadcnStyleScope04(def);
  def.rule({ when: () => true, style: tw('flex w-full min-w-0 text-foreground') });
  const close = def.derive<boolean>('fieldClose', (read) => {
    const style = read.get(scope);
    return style === 'inherit' || style === 'nova' || style === 'lyra' || style === 'mira';
  });
  def.rule({ when: (read) => read.get(close), style: tw('gap-2') });
  def.rule({ when: (read) => !read.get(close), style: tw('gap-3') });
  def.rule({ when: (read) => read.get(invalid), style: tw('text-destructive') });
}

/** The text of `.cn-field-label`. */
export function setupFieldLabelVisual(def: Definition) {
  const style = setupShadcnStyleSelection04(def, 'nova');
  def.rule({
    when: () => true,
    style: tw('break-words flex w-fit items-center gap-2 select-none'),
  });
  def.rule({ when: (read) => read.get(style) === 'lyra', style: tw('text-xs leading-snug') });
  def.rule({
    when: (read) => read.get(style) === 'mira',
    style: tw('text-xs font-medium leading-relaxed'),
  });
  def.rule({
    when: (read) => read.get(style) === 'sera',
    style: tw('text-xs font-semibold uppercase tracking-wide leading-relaxed'),
  });
  def.rule({
    when: (read) =>
      read.get(style) !== 'lyra' && read.get(style) !== 'mira' && read.get(style) !== 'sera',
    style: tw('text-sm font-medium leading-snug'),
  });
}
