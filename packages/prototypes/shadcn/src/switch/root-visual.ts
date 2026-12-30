import { tw, type DefHandle, type RunHandle, type State } from '@proto.ui/core';
import { asHitParticipation } from '@proto.ui/hooks';
import { SWITCH_FAMILY, type SwitchRootStateHandles } from '@proto.ui/prototypes-base/switch';
import {
  setupShadcnStyleSelection,
  SHADCN_STYLE_SCOPE,
} from '../style-scope';
import { SWITCH_VISUAL, normalizeSwitchSize } from './visual';
import { createSwitchHitLease } from './hit-lease';
import {
  PROFILE_CHECKED_BORDER,
  PROFILE_FOCUS,
  PROFILE_INVALID_RING,
  PROFILE_SIZE,
  PROFILE_SURFACE,
  PROFILE_UNCHECKED_BG,
  PROFILE_UNCHECKED_BORDER,
  PROFILE_UNCHECKED_DARK_BG,
  SWITCH_HIT_REGION,
  SWITCH_PROJECTED_STYLES,
} from './profiles';
import type { ShadcnSwitchRootProps } from './types';

export { SWITCH_PROJECTED_STYLES };

/** Paint and hit projection only; checked, activation and Field validity retain their Base owners. */
export function setupSwitchRootVisual(
  def: DefHandle<ShadcnSwitchRootProps>,
  state: SwitchRootStateHandles,
  invalid?: State<boolean>
) {
  const style = setupShadcnStyleSelection(def, 'new-york-v4', {
    supportedStyles: SWITCH_PROJECTED_STYLES,
  });
  const hit = asHitParticipation();
  def.props.define({ size: { type: 'enum', options: ['default', 'sm'], empty: 'fallback' } });
  def.props.setDefaults({ size: 'default' });
  const size = def.state.enum('switchVisualSize', 'default', { options: ['default', 'sm'] });
  def.expose.method('getVisualSize', () => size.get());
  def.expose.method('getVisualStyle', () => style.get());
  def.context.provide(SWITCH_VISUAL, { size: 'default', style: 'new-york-v4', rootId: '' });
  let mounted = false;
  // The bounded hit lease stays a Rhea-only acquisition: it compensates the
  // compact h-5/w-8 (sm h-4/w-6) track and remains the only measured
  // owner-relative self-region extension for this family. Other profiles keep
  // their border-box hit region; widening the lease is a separate acceptance.
  const hitLease = createSwitchHitLease(
    () => mounted && style.get() === 'rhea',
    () => hit.registerSelfRegion(SWITCH_HIT_REGION)
  );
  const sync = (run: RunHandle<ShadcnSwitchRootProps>) => {
    const nextSize = normalizeSwitchSize(run.props.get().size);
    size.set(nextSize, 'reason: Switch Root visual size');
    const rootIndex = run.anatomy.order.indexOfSelf(SWITCH_FAMILY, 'root');
    const roots = run.anatomy.order.partsOf(SWITCH_FAMILY, 'root');
    const ownRoot = rootIndex >= 0 && rootIndex < roots.length ? roots[rootIndex] : undefined;
    run.context.update(SWITCH_VISUAL, {
      size: nextSize,
      style: style.get(),
      rootId: ownRoot?.id ?? '',
    });
    hitLease.sync();
  };
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted((run) => {
    mounted = true;
    sync(run);
  });
  def.lifecycle.onUnmounted(() => {
    mounted = false;
    hitLease.release();
  });
  def.lifecycle.onBeforeDispose(() => {
    mounted = false;
    hitLease.release();
  });
  def.props.watch(['size'], sync);
  // Observe the public selector inputs after the shared resolver, never watch
  // owned style state or duplicate the explicit/ancestor precedence algorithm.
  def.context.trySubscribe(SHADCN_STYLE_SCOPE, sync);
  def.props.watchRaw(['styleProfile'], sync);
  def.lifecycle.onUpdated(sync);
  def.feedback.style.use(
    tw(
      'peer relative inline-flex shrink-0 items-center p-0 outline-none select-none transition-all duration-150 ease-in-out'
    )
  );
  def.rule({
    when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
    intent: (i) => i.feedback.style.use(tw('transition-none')),
  });
  // Ordinary and draggable paint share the Base Root's canonical direction.
  // Fix the flex origin explicitly so document direction cannot reverse it again.
  def.rule({
    when: (w) => w.state(state.direction).eq('ltr'),
    intent: (i) => i.feedback.style.use(tw('direction-ltr')),
  });
  def.rule({
    when: (w) => w.state(state.direction).eq('rtl'),
    intent: (i) => i.feedback.style.use(tw('direction-rtl')),
  });
  for (const profile of SWITCH_PROJECTED_STYLES) {
    def.rule({
      when: (w) => w.state(style).eq(profile),
      intent: (i) => i.feedback.style.use(tw(PROFILE_SURFACE[profile])),
    });
    for (const named of ['default', 'sm'] as const) {
      def.rule({
        when: (w) => w.all(w.state(style).eq(profile), w.state(size).eq(named)),
        intent: (i) => i.feedback.style.use(tw(PROFILE_SIZE[`${profile}-${named}`])),
      });
    }
    // Unchecked track tint; guards mirror the upstream data-unchecked variant so
    // the checked fill always wins the same semantic group.
    def.rule({
      when: (w) =>
        w.all(
          w.state(style).eq(profile),
          w.state(state.checked).eq(false),
          w.not(w.meta('colorScheme').eq('dark'))
        ),
      intent: (i) => i.feedback.style.use(tw(PROFILE_UNCHECKED_BG[profile])),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(style).eq(profile),
          w.meta('colorScheme').eq('dark'),
          w.state(state.checked).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw(PROFILE_UNCHECKED_DARK_BG[profile])),
    });
    const uncheckedBorder = PROFILE_UNCHECKED_BORDER[profile];
    if (uncheckedBorder) {
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.state(state.checked).eq(false),
            ...(invalid ? [w.state(invalid).eq(false)] : [])
          ),
        intent: (i) => i.feedback.style.use(tw(uncheckedBorder)),
      });
    }
    def.rule({
      when: (w) => w.all(w.state(style).eq(profile), w.state(state.checked).eq(true)),
      intent: (i) => i.feedback.style.use(tw('bg-primary')),
    });
    if (PROFILE_CHECKED_BORDER[profile]) {
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.state(state.checked).eq(true),
            w.state(state.focusVisible).eq(false),
            ...(invalid ? [w.state(invalid).eq(false)] : [])
          ),
        intent: (i) => i.feedback.style.use(tw('border-primary')),
      });
    }
    // Disabled affordance is the shared component-level treatment carried by
    // the retained baseline; the modern recipes state no disabled tokens.
    def.rule({
      when: (w) => w.all(w.state(style).eq(profile), w.state(state.disabled).eq(true)),
      intent: (i) => i.feedback.style.use(tw('cursor-not-allowed opacity-50')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(style).eq(profile),
          w.state(state.focusVisible).eq(true),
          ...(invalid && profile !== 'new-york-v4' ? [w.state(invalid).eq(false)] : [])
        ),
      intent: (i) => i.feedback.style.use(tw(PROFILE_FOCUS[profile])),
    });
    if (invalid && profile !== 'new-york-v4') {
      const ring = PROFILE_INVALID_RING[profile];
      // aria-invalid:border-destructive + ring tokens; upstream also keeps the
      // checked border transparent under invalid, so invalid paint wins.
      def.rule({
        when: (w) => w.all(w.state(style).eq(profile), w.state(invalid).eq(true)),
        intent: (i) => i.feedback.style.use(tw('border-destructive ring-destructive/20'), tw(ring)),
      });
      def.rule({
        when: (w) =>
          w.all(
            w.state(style).eq(profile),
            w.state(invalid).eq(true),
            w.meta('colorScheme').eq('dark')
          ),
        intent: (i) => i.feedback.style.use(tw('border-destructive/50 ring-destructive/40')),
      });
    }
  }
  // The retained New York baseline alone suppresses pointer events while
  // disabled; other profiles keep the recipe surface without it.
  def.rule({
    when: (w) => w.all(w.state(style).eq('new-york-v4'), w.state(state.disabled).eq(true)),
    intent: (i) => i.feedback.style.use(tw('pointer-events-none')),
  });
  // Retained gaps: upstream group-has-[:focus-visible]/field-label ring/border
  // clears inside a wrapping FieldLabel composition have no Proto host-ancestor
  // selector; the wrapped-label ring contract remains an acceptance gap.
  // New York intentionally keeps no invalid paint, matching the established
  // fieldSwitch parity boundary.
}
