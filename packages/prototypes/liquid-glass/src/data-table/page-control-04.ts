import { tw, type Definition } from '@proto.ui/core/authoring';
import type { DataTablePageControlHookResult } from '@proto.ui/prototypes-base/data-table/previous/proto';
import {
  COMMAND_DISABLED,
  COMMAND_FOCUS,
  COMMAND_HOVER,
  COMMAND_PRESS,
} from '../interactive-surface';

const VARIANT_OPTIONS = ['regular', 'prominent'] as const;
const MATERIAL_OPTIONS = ['auto', 'opaque'] as const;

export function setupLiquidGlassDataTablePageControl04(
  def: Definition,
  states: DataTablePageControlHookResult
): void {
  const props = def.props.define({
    variant: { type: 'enum', options: VARIANT_OPTIONS, default: 'regular', empty: 'fallback' },
    material: { type: 'enum', options: MATERIAL_OPTIONS, default: 'auto', empty: 'fallback' },
  });

  def.rule({
    when: () => true,
    style: tw(
      'min-w-0 max-w-full inline-flex shrink-0 min-h-9 items-center justify-center gap-2 rounded-full border border-border px-4 py-1.5 text-sm font-medium whitespace-nowrap select-none shadow-sm'
    ),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'regular',
    style: tw('bg-secondary text-secondary-foreground'),
  });
  def.rule({
    when: (read) => read.get(props.variant) === 'prominent',
    style: tw('bg-primary text-primary-foreground'),
  });
  def.rule({
    when: (read) => !read.get(states.disabled),
    style: tw('cursor-pointer'),
  });
  def.rule({
    when: (read) =>
      read.get(states.hovered) &&
      !read.get(states.pressed) &&
      !read.get(states.disabled) &&
      !read.get(states.focusVisible),
    style: tw(COMMAND_HOVER),
  });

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
    style: tw(COMMAND_DISABLED),
  });
}
