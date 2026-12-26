import { tw, type Definition } from '@proto.ui/core/authoring';
import type { FormActionHookResult } from '@proto.ui/prototypes-base/form/submit/proto';
import { FIELD_FOCUS } from './content-surface';
import { TYPE_BODY } from './type-scale';

export type ContentActionVariant = 'regular' | 'prominent' | 'destructive';
export const FORM_ACTION_VARIANTS = ['regular', 'prominent', 'destructive'] as const;

const FILLS: Record<ContentActionVariant, { rest: string; pressed: string; strong: string }> = {
  regular: { rest: 'bg-muted text-foreground', pressed: 'bg-border', strong: 'bg-muted' },
  prominent: {
    rest: 'bg-primary text-primary-foreground',
    pressed: 'bg-primary/80',
    strong: 'bg-primary-strong text-strong-foreground',
  },
  destructive: {
    rest: 'bg-destructive text-destructive-foreground',
    pressed: 'bg-destructive/80',
    strong: 'bg-destructive-strong text-strong-foreground',
  },
};

/** A flat capsule in the content, not a floating control; the Base part owns the action. */
export function setupContentActionVisual04(
  def: Definition,
  state: FormActionHookResult,
  variants: readonly [ContentActionVariant, ...ContentActionVariant[]],
  defaultVariant: ContentActionVariant = 'prominent'
) {
  const { disabled, focusVisible, pressed } = state;
  const props = def.props.define({
    variant: {
      type: 'enum',
      options: [...variants],
      default: defaultVariant,
      empty: 'fallback',
    },
  });
  const contrast = def.meta.preference('preference.contrast');
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-transparent px-5 py-2 font-semibold whitespace-nowrap select-none cursor-pointer',
      TYPE_BODY
    ),
  });
  for (const name of variants) {
    def.rule({
      when: (read) => read.get(props.variant) === name && read.get(disabled) === false,
      style: tw(FILLS[name].rest),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === name &&
        read.get(disabled) === false &&
        read.get(pressed) === true,
      style: tw(FILLS[name].pressed),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === name &&
        read.get(disabled) === false &&
        read.get(contrast) === 'more',
      style: tw(FILLS[name].strong),
    });
  }
  def.rule({
    when: (read) => read.get(focusVisible) === true,
    style: tw(FIELD_FOCUS, 'ring-offset-2 ring-offset-background'),
  });
  def.rule({
    when: (read) => read.get(disabled) === true,
    style: tw('bg-disabled-fill text-disabled-fill-foreground pointer-events-none cursor-default'),
  });
}
