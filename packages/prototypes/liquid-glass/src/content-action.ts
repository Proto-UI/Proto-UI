import { tw, type Definition } from '@proto.ui/core/authoring';
import type { FormActionHookResult } from '@proto.ui/prototypes-base/form/submit/proto';
import { moveAsButton } from './held-button';
import { FIELD_FOCUS } from './content-surface';
import { TYPE_BODY } from './type-scale';

export type ContentActionVariant = 'regular' | 'prominent' | 'destructive';
export const FORM_ACTION_VARIANTS = ['regular', 'prominent', 'destructive'] as const;

const FILLS: Record<ContentActionVariant, { rest: string; pressed: string; strong: string }> = {
  regular: { rest: 'bg-muted text-foreground', pressed: 'bg-fill-pressed', strong: 'bg-muted' },
  prominent: {
    rest: 'bg-primary text-primary-foreground',
    pressed: 'bg-primary-strong',
    strong: 'bg-primary-strong text-strong-foreground',
  },
  destructive: {
    rest: 'bg-destructive text-destructive-foreground',
    pressed: 'bg-destructive-strong',
    strong: 'bg-destructive-strong text-strong-foreground',
  },
};

/** 表单动作沿用 Button 的按压与回弹，提交和重置仍由 Base 处理。 */
export function setupContentActionVisual04(
  def: Definition,
  state: FormActionHookResult,
  variants: readonly [ContentActionVariant, ...ContentActionVariant[]],
  defaultVariant: ContentActionVariant = 'prominent'
) {
  const { disabled, focusVisible, pressed } = state;
  const props = def.props.define({
    material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    variant: {
      type: 'enum',
      options: [...variants],
      default: defaultVariant,
      empty: 'fallback',
    },
  });
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  const contrast = def.meta.preference('preference.contrast');
  const forcedColors = def.meta.preference('preference.forcedColors');
  const transparency = def.meta.preference('preference.reducedTransparency');
  def.rule({
    when: () => true,
    style: tw(
      'inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-transparent px-5 py-2 font-semibold whitespace-nowrap select-none cursor-pointer',
      TYPE_BODY
    ),
  });
  const opaque = def.derive(
    'opaque',
    (read) =>
      read.get(props.material) === 'opaque' ||
      read.get(contrast) === 'more' ||
      read.get(forcedColors) === 'active' ||
      read.get(transparency) === 'reduce'
  );
  const held = def.derive('held', (read) => read.get(pressed) && !read.get(disabled));
  moveAsButton(def, held);
  def.view.material({ source: { kind: 'in-app-backdrop' } });
  for (const name of variants) {
    const glass =
      name === 'regular'
        ? { intent: 'liquid-glass' as const, variant: 'regular' as const }
        : {
            intent: 'liquid-glass' as const,
            variant: 'regular' as const,
            tint: 'style-fill' as const,
          };
    def.rule({
      when: (read) => read.get(props.variant) === name && !read.get(opaque) && !read.get(disabled),
      material: glass,
    });
    def.rule({
      when: (read) => read.get(props.variant) === name && read.get(disabled) === false,
      style: tw(FILLS[name].rest),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === name &&
        read.get(disabled) === false &&
        read.get(pressed) === true &&
        read.get(reducedMotion) !== 'no-preference',
      style: tw(FILLS[name].pressed),
    });
    def.rule({
      when: (read) =>
        read.get(props.variant) === name && read.get(disabled) === false && read.get(opaque),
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
