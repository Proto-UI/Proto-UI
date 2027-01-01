import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

/** Paint only: Base owns the value and the Field owns what is known about it. */
export function setupCheckboxRootVisual04(
  def: Definition,
  state: {
    readonly checked: ReadHandle<boolean>;
    readonly indeterminate: ReadHandle<boolean>;
    readonly disabled: ReadHandle<boolean>;
    readonly focusVisible: ReadHandle<boolean>;
  },
  invalid:
    | { readonly kind: 'none' }
    | { readonly kind: 'some'; readonly value: ReadHandle<boolean> } = { kind: 'none' }
) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const colorScheme = def.meta.preference('preference.colorScheme');
  // The ring has one colour: what is wrong shows before where the focus is.
  const calmFocus =
    invalid.kind === 'some'
      ? def.derive<boolean>(
          'checkboxCalmFocus',
          (read) => read.get(state.focusVisible) && !read.get(invalid.value)
        )
      : state.focusVisible;
  def.rule({ when: () => true, style: tw('shrink-0 outline-none select-none') });
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4',
    style: tw(
      'flex size-4 items-center justify-center rounded-[4px] border border-input bg-transparent shadow-xs'
    ),
  });
  def.rule({
    when: (read) => read.get(style) === 'vega',
    style: tw(
      'flex size-4 items-center justify-center rounded-[4px] border border-input shadow-xs transition-shadow'
    ),
  });
  def.rule({
    when: (read) => read.get(style) === 'nova',
    style: tw(
      'flex size-4 items-center justify-center rounded-[4px] border border-input transition-colors'
    ),
  });
  def.rule({
    when: (read) => read.get(style) === 'maia',
    style: tw(
      'flex size-4 items-center justify-center rounded-[6px] border border-input transition-shadow'
    ),
  });
  def.rule({
    when: (read) => read.get(style) === 'lyra',
    style: tw(
      'flex size-4 items-center justify-center rounded-none border border-input transition-colors'
    ),
  });
  def.rule({
    when: (read) => read.get(style) === 'mira',
    style: tw(
      'flex size-4 items-center justify-center rounded-[4px] border border-input transition-shadow'
    ),
  });
  def.rule({
    when: (read) => read.get(style) === 'luma' || read.get(style) === 'rhea',
    style: tw(
      'flex size-4 items-center justify-center rounded-[5px] border border-transparent bg-input/90 transition-shadow'
    ),
  });
  def.rule({
    when: (read) => read.get(style) === 'sera',
    style: tw(
      'flex size-4.5 items-center justify-center rounded-none border border-input bg-transparent transition-shadow'
    ),
  });
  def.rule({
    when: (read) =>
      read.get(colorScheme) === 'dark' &&
      !read.get(state.checked) &&
      !read.get(state.indeterminate) &&
      (read.get(style) === 'new-york-v4' ||
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'maia' ||
        read.get(style) === 'lyra' ||
        read.get(style) === 'mira' ||
        read.get(style) === 'sera'),
    style: tw('bg-input/30'),
  });
  def.rule({
    when: (read) =>
      read.get(colorScheme) === 'dark' &&
      !read.get(state.checked) &&
      !read.get(state.indeterminate) &&
      (read.get(style) === 'luma' || read.get(style) === 'rhea'),
    style: tw('bg-input/50 border-input/50'),
  });
  def.rule({
    when: (read) => read.get(state.checked) || read.get(state.indeterminate),
    style: tw('bg-primary text-primary-foreground border-primary'),
  });
  def.rule({
    when: (read) =>
      read.get(state.focusVisible) &&
      (read.get(style) === 'new-york-v4' ||
        read.get(style) === 'vega' ||
        read.get(style) === 'nova'),
    style: tw('border-ring ring-3'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible) && read.get(style) === 'maia',
    style: tw('border-ring ring-[3px]'),
  });
  def.rule({
    when: (read) => read.get(state.focusVisible) && read.get(style) === 'lyra',
    style: tw('border-ring ring-1'),
  });
  def.rule({
    when: (read) =>
      read.get(state.focusVisible) && (read.get(style) === 'mira' || read.get(style) === 'sera'),
    style: tw('border-ring ring-2'),
  });
  def.rule({
    when: (read) =>
      read.get(state.focusVisible) && (read.get(style) === 'luma' || read.get(style) === 'rhea'),
    style: tw('border-ring ring-3'),
  });
  const paleRing = def.derive<boolean>(
    'checkboxPaleRing',
    (read) =>
      read.get(style) === 'mira' ||
      read.get(style) === 'sera' ||
      read.get(style) === 'luma' ||
      read.get(style) === 'rhea'
  );
  def.rule({
    when: (read) => read.get(calmFocus) && read.get(paleRing),
    style: tw('ring-ring/30'),
  });
  def.rule({
    when: (read) => read.get(calmFocus) && !read.get(paleRing),
    style: tw('ring-ring/50'),
  });
  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw('cursor-not-allowed opacity-50'),
  });
  if (invalid.kind === 'some') {
    const invalidState = invalid.value;
    def.rule({
      when: (read) => read.get(invalidState),
      style: tw('border-destructive'),
    });
    def.rule({
      when: (read) => read.get(invalidState) && read.get(colorScheme) !== 'dark',
      style: tw('ring-destructive/20'),
    });
    def.rule({
      when: (read) =>
        read.get(invalidState) && !read.get(state.checked) && !read.get(state.indeterminate),
      style: tw('text-destructive'),
    });
    def.rule({
      when: (read) => read.get(invalidState) && read.get(colorScheme) === 'dark',
      style: tw('ring-destructive/40'),
    });
  }
}
