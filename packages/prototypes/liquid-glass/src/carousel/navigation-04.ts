import { tw, type Definition } from '@proto.ui/core/authoring';
import type { CarouselNavigationHookResult } from '@proto.ui/prototypes-base/carousel/previous/proto';
import {
  COMMAND_HOVER,
  COMMAND_PRESS,
  COMMAND_FOCUS,
  COMMAND_DISABLED,
} from '../interactive-surface';
import { setupCarouselAxisDirection04 } from './navigation-context-04';

export interface LiquidGlassCarouselNavigationProps {
  disabled?: boolean;
  variant?: 'regular' | 'prominent';
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
}

export type LiquidGlassCarouselPreviousProps = LiquidGlassCarouselNavigationProps;
export type LiquidGlassCarouselNextProps = LiquidGlassCarouselNavigationProps;

const VARIANT_OPTIONS = ['regular', 'prominent'] as const;
const MATERIAL_OPTIONS = ['auto', 'opaque'] as const;

export function setupLiquidGlassCarouselNavigation04(
  def: Definition,
  states: CarouselNavigationHookResult,
  side: 'previous' | 'next'
): void {
  const props = def.props.define({
    variant: { type: 'enum', options: VARIANT_OPTIONS, default: 'regular', empty: 'fallback' },
    material: { type: 'enum', options: MATERIAL_OPTIONS, default: 'auto', empty: 'fallback' },
  });
  const { axis, direction } = setupCarouselAxisDirection04(def);

  // Floating circular Liquid Glass chrome hovering above solid/media slide content.
  def.rule({
    when: () => true,
    style: tw(
      'absolute z-10 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-border text-sm font-medium whitespace-nowrap select-none cursor-pointer shadow-sm'
    ),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'regular' && !read.get(states.disabled),
    style: tw('bg-secondary text-secondary-foreground'),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'prominent' && !read.get(states.disabled),
    style: tw('bg-primary text-primary-foreground'),
  });

  def.rule({
    when: (read) => read.get(axis) === 'horizontal' && read.get(direction) === 'ltr',
    style:
      side === 'previous'
        ? tw('top-0 bottom-0 left-3 my-auto')
        : tw('top-0 bottom-0 right-3 my-auto'),
  });
  def.rule({
    when: (read) => read.get(axis) === 'horizontal' && read.get(direction) === 'rtl',
    style:
      side === 'previous'
        ? tw('top-0 bottom-0 right-3 my-auto')
        : tw('top-0 bottom-0 left-3 my-auto'),
  });
  def.rule({
    when: (read) => read.get(axis) === 'vertical',
    style:
      side === 'previous'
        ? tw('left-0 right-0 top-3 mx-auto')
        : tw('left-0 right-0 bottom-3 mx-auto'),
  });

  def.rule({
    when: (read) =>
      read.get(states.hovered) &&
      !read.get(states.pressed) &&
      !read.get(states.disabled) &&
      !read.get(states.focusVisible),
    style: tw(COMMAND_HOVER),
  });

  // Explicit Liquid Glass optical intent with opaque fallback and preference-aware degradation.
  def.view.material({ source: { kind: 'in-app-backdrop' } });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'regular' &&
      read.get(props.material) === 'auto' &&
      !read.get(states.disabled) &&
      !read.get(states.pressed),
    material: {
      intent: 'liquid-glass',
      variant: 'regular',
      deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
    },
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'regular' &&
      read.get(props.material) === 'auto' &&
      !read.get(states.disabled) &&
      read.get(states.pressed),
    material: {
      intent: 'liquid-glass',
      variant: 'regular',
      deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
    },
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'prominent' &&
      read.get(props.material) === 'auto' &&
      !read.get(states.disabled) &&
      !read.get(states.pressed),
    material: {
      intent: 'liquid-glass',
      variant: 'regular',
      tint: 'style-fill',
      deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
    },
  });
  def.rule({
    when: (read) =>
      read.get(props.variant) === 'prominent' &&
      read.get(props.material) === 'auto' &&
      !read.get(states.disabled) &&
      read.get(states.pressed),
    material: {
      intent: 'liquid-glass',
      variant: 'regular',
      tint: 'style-fill',
      deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
    },
  });

  def.rule({
    when: (read) => read.get(states.pressed) && !read.get(states.disabled),
    style: tw(COMMAND_PRESS),
  });
  def.rule({
    when: (read) => read.get(states.focusVisible),
    style: tw(COMMAND_FOCUS),
  });
  def.rule({
    when: (read) => read.get(states.disabled),
    style: tw(`${COMMAND_DISABLED} bg-muted text-muted-foreground`),
  });
}
