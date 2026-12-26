import {
  tw,
  type Definition,
  type PropHandle,
  type StateHandle,
  type Focusable,
} from '@proto.ui/core/authoring';
import { FINE_SIZES } from '../button-sizes';
import { moveAsButton } from '../held-button';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS } from '../interactive-surface';
import {
  EDGE,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FILL_REGULAR,
  GLASS_COMMAND,
} from '../overlay-surface';

export function setupSearchGlass(
  def: Definition,
  {
    disabled,
    focusVisible,
  }: { disabled: StateHandle<boolean>; focusVisible: Focusable['focusVisible'] },
  role: PropHandle<'regular' | 'prominent'>
) {
  const props = def.props.define({
    material: {
      type: 'enum',
      options: ['auto', 'opaque'] as const,
      default: 'auto',
      empty: 'fallback',
    },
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
      read.get(props.material) === 'auto' && read.get(role) === 'prominent' && !read.get(disabled),
    material: { intent: 'liquid-glass', variant: 'regular', tint: 'style-fill' },
  });
  const pressed = def.state.define<boolean>('glassPressed', { initialize: () => false });
  const release = def.action('releaseGlass', (run) => run.set(pressed, false));
  def.event.on(
    'pointer.down',
    def.action('holdGlass', (run) => run.set(pressed, !run.get(disabled)))
  );
  def.event.on('pointer.up', release);
  def.event.on('pointer.leave', release);
  def.event.on('pointer.cancel', release);
  def.event.on('press.cancel', release);
  def.lifecycle.onUnmounted(release);
  def.observe(disabled, release);
  moveAsButton(
    def,
    def.derive('held', (read) => read.get(pressed) && !read.get(disabled))
  );
}
