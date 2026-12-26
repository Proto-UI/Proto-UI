import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import type { OverlayCommand } from '@proto.ui/prototypes-base/popover/trigger/proto';
import { FINE_SIZES } from '../button-sizes';
import { HELD_GROWTH, moveAsButton, PRESS, RELEASE } from '../held-button';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS } from '../interactive-surface';
import {
  EDGE,
  FILL_DESTRUCTIVE,
  FILL_DESTRUCTIVE_STRONG,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FILL_REGULAR,
  GLASS_COMMAND,
  PANEL_COMMAND,
  PANEL_COMMAND_FINE,
} from '../overlay-surface';

export function setupGlassTrigger(
  def: Definition,
  { disabled, pressed, focusVisible }: OverlayCommand,
  role: ReadHandle<'regular' | 'prominent' | 'destructive'>
) {
  const props = def.props.define({
    material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
  });
  const profile = def.meta.preference('preference.controlProfile');
  const contrast = def.meta.preference('preference.contrast');
  const forced = def.meta.preference('preference.forcedColors');
  def.rule({ when: () => true, style: tw(GLASS_COMMAND, 'shrink-0') });
  def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(FINE_SIZES.lg) });
  def.rule({ when: (read) => read.get(role) === 'regular', style: tw(FILL_REGULAR) });
  def.rule({ when: (read) => read.get(role) === 'prominent', style: tw(FILL_PROMINENT) });
  def.rule({
    when: (read) => read.get(role) === 'prominent' && read.get(contrast) === 'more',
    style: tw(FILL_PROMINENT_STRONG),
  });
  def.rule({ when: (read) => read.get(role) === 'destructive', style: tw(FILL_DESTRUCTIVE) });
  def.rule({
    when: (read) => read.get(role) === 'destructive' && read.get(contrast) === 'more',
    style: tw(FILL_DESTRUCTIVE_STRONG),
  });
  def.rule({
    when: (read) => read.get(contrast) === 'more' || read.get(forced) === 'active',
    style: tw(EDGE),
  });
  def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
  def.rule({
    when: (read) => read.get(disabled),
    style: tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED),
  });
  def.rule({
    when: (read) => read.get(disabled) && read.get(role) === 'regular',
    style: tw(FILL_DISABLED_GLASS),
  });
  def.view.material({ source: { kind: 'in-app-backdrop' } });
  def.rule({
    when: (read) => read.get(props.material) === 'auto' && read.get(role) === 'regular',
    material: { intent: 'liquid-glass', variant: 'regular' },
  });
  def.rule({
    when: (read) =>
      read.get(props.material) === 'auto' && read.get(role) !== 'regular' && !read.get(disabled),
    material: { intent: 'liquid-glass', variant: 'regular', tint: 'style-fill' },
  });
  const held = def.derive('held', (read) => read.get(pressed) && !read.get(disabled));
  moveAsButton(def, held);
}

/** 面板内的操作沿用 Base 的 pressed 和 disabled 状态，面板继续独立处理整体微膨。 */
export function setupPanelCommand04(
  def: Definition,
  { disabled, pressed, focusVisible }: OverlayCommand,
  role: ReadHandle<'regular' | 'prominent' | 'destructive'>
) {
  const profile = def.meta.preference('preference.controlProfile');
  const contrast = def.meta.preference('preference.contrast');
  const forced = def.meta.preference('preference.forcedColors');
  const reduced = def.meta.preference('preference.reducedMotion');
  const held = def.derive('held', (read) => read.get(pressed) && !read.get(disabled));
  const outlined = def.derive(
    'outlined',
    (read) => read.get(contrast) === 'more' || read.get(forced) === 'active'
  );
  const lit = def.derive('lit', (read) => !read.get(disabled) && !read.get(outlined));
  def.rule({ when: () => true, style: tw(PANEL_COMMAND) });
  def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(PANEL_COMMAND_FINE) });
  def.rule({
    when: (read) => read.get(role) === 'regular',
    style: tw('bg-border text-foreground'),
  });
  def.rule({ when: (read) => read.get(role) === 'prominent', style: tw('bg-primary text-black') });
  def.rule({
    when: (read) => read.get(role) === 'prominent' && read.get(contrast) === 'more',
    style: tw(FILL_PROMINENT_STRONG),
  });
  def.rule({
    when: (read) => read.get(role) === 'destructive',
    style: tw('bg-destructive text-black'),
  });
  def.rule({
    when: (read) => read.get(role) === 'destructive' && read.get(contrast) === 'more',
    style: tw(FILL_DESTRUCTIVE_STRONG),
  });
  def.rule({ when: (read) => read.get(outlined), style: tw(EDGE) });
  def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
  def.rule({
    when: (read) => read.get(disabled),
    style: tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED),
  });
  def.view.material({ source: { kind: 'in-app-backdrop' } });
  def.rule({
    when: (read) => !read.get(disabled) && !read.get(pressed),
    material: {
      intent: 'liquid-glass',
      variant: 'regular',
      tint: 'style-fill',
      deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
    },
  });
  def.rule({
    when: (read) => read.get(held),
    material: {
      intent: 'liquid-glass',
      variant: 'regular',
      tint: 'style-fill',
      deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
    },
  });
  def.view.motion({
    grow: def.derive('grow', (read) =>
      read.get(held) && read.get(reduced) === 'no-preference' ? HELD_GROWTH : 0
    ),
    response: def.derive('response', (read) =>
      read.get(held) ? PRESS.response : RELEASE.response
    ),
    damping: def.derive('damping', (read) => (read.get(held) ? PRESS.damping : RELEASE.damping)),
    pull: def.derive('pull', (read) => (read.get(held) ? 1 : 0)),
    light: def.derive('light', (read) => (read.get(lit) && read.get(held) ? 0.7 : 0)),
    hoverLight: def.derive('hoverLight', (read) => (read.get(lit) ? 0.4 : 0)),
  });
}
