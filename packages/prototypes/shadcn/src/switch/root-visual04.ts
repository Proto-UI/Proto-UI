import {
  tw,
  type ActionContext,
  type Definition,
  type HitParticipationMode,
  type ReadHandle,
} from '@proto.ui/core/authoring';
import { SWITCH_FAMILY } from '@proto.ui/prototypes-base/switch';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { SHOWN_ON, SWITCH_VISUAL_04, normalizeSwitchSize } from './visual';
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
} from './profiles';
import type { ShadcnSwitchSize } from './types';

/** Paint and hit region only: Base owns the value, and the Field what is known about it. */
export function setupSwitchRootVisual04(
  def: Definition,
  state: {
    readonly percentage: ReadHandle<number>;
    readonly disabled: ReadHandle<boolean>;
    readonly focusVisible: ReadHandle<boolean>;
    readonly direction: ReadHandle<'ltr' | 'rtl'>;
  },
  invalid:
    | { readonly kind: 'none' }
    | { readonly kind: 'some'; readonly value: ReadHandle<boolean> } = { kind: 'none' }
) {
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  // The track takes the colour of the half that the knob is in, so it turns during a drag.
  const shownOn = def.derive<boolean>(
    'switchShownOn',
    (read) => read.get(state.percentage) >= SHOWN_ON
  );
  // The New York baseline shows no validity.
  const shownInvalid =
    invalid.kind === 'some'
      ? def.derive<boolean>(
          'switchShownInvalid',
          (read) => read.get(invalid.value) && read.get(style) !== 'new-york-v4'
        )
      : def.derive<boolean>('switchShownInvalid', () => false);
  const rootId = def.state.define<string>('switchVisualRootId', { initialize: () => '' });
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  const colorScheme = def.meta.preference('preference.colorScheme');
  const props = def.props.define({
    // `empty: 'fallback'` keeps the 0.3 contract: an unusable size resolves to
    // the declared default instead of rejecting the host value.
    size: {
      type: 'enum',
      options: ['default', 'sm'],
      default: 'default',
      empty: 'fallback',
    },
  });
  const size = def.derive<ShadcnSwitchSize>('switchVisualSize', (read) =>
    normalizeSwitchSize(read.get(props.size))
  );

  // Family visual capability; consumed only through the actual Switch-domain Root.
  def.expose.action(
    'getVisualSize',
    def.action('readVisualSize', (run) => run.get(size))
  );
  def.expose.action(
    'getVisualStyle',
    def.action('readVisualStyle', (run) => run.get(style))
  );
  def.context.provide(SWITCH_VISUAL_04, (read) => ({
    size: read.get(size),
    style: read.get(style),
    rootId: read.get(rootId),
  }));
  const refreshRootId = (run: ActionContext) => {
    const nextRootId = run.anatomy.order.idOfSelf(SWITCH_FAMILY);
    if (run.get(rootId) !== nextRootId) run.set(rootId, nextRootId);
  };

  // The declared participation is the family default; only Rhea acquires the
  // bounded owner-relative self-region extension on top of it.
  // The installer reads `mode` through the authoring read view, so it has to
  // be a handle; a plain string is a foreign key there.
  const hitMode = def.derive<HitParticipationMode>('switchHitMode', () => 'participating');
  const hit = def.view.hitParticipation({ mode: hitMode, role: 'content' });
  let mounted = false;
  let rheaSelected = false;
  const hitLease = createSwitchHitLease(
    () => mounted && rheaSelected,
    () => hit.registerSelfRegion(SWITCH_HIT_REGION)
  );
  const releaseHitLease = def.action('releaseSwitchHitLease', () => {
    mounted = false;
    hitLease.release();
  });
  const sync = def.action('syncSwitchVisual', (run) => {
    refreshRootId(run);
    rheaSelected = run.get(style) === 'rhea';
    hitLease.sync();
  });
  def.observe([props.size, style], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(
    def.action('acquireSwitchHitLease', (run) => {
      refreshRootId(run);
      mounted = true;
      rheaSelected = run.get(style) === 'rhea';
      hitLease.sync();
    })
  );
  def.lifecycle.onUnmounted(releaseHitLease);
  def.lifecycle.onBeforeDispose(releaseHitLease);
  def.lifecycle.onUpdated(sync);

  def.rule({
    when: () => true,
    style: tw(
      'peer relative inline-flex shrink-0 items-center p-0 outline-none select-none transition-all duration-150 ease-in-out'
    ),
  });
  def.rule({
    when: (read) => read.get(reducedMotion) === 'reduce',
    style: tw('transition-none'),
  });
  // Ordinary and draggable paint share the Base Root's canonical direction.
  // Fix the flex origin explicitly so document direction cannot reverse it again.
  def.rule({
    when: (read) => read.get(state.direction) === 'ltr',
    style: tw('direction-ltr'),
  });
  def.rule({
    when: (read) => read.get(state.direction) === 'rtl',
    style: tw('direction-rtl'),
  });
  for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
    const profile = SHADCN_STYLE_IDS[i]!;
    def.rule({ when: (read) => read.get(style) === profile, style: tw(PROFILE_SURFACE[profile]) });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(size) === 'default',
      style: tw(PROFILE_SIZE[`${profile}-default`]),
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(size) === 'sm',
      style: tw(PROFILE_SIZE[`${profile}-sm`]),
    });
    // Unchecked track tint; guards mirror the upstream data-unchecked variant so
    // the checked fill always wins the same semantic group.
    def.rule({
      when: (read) =>
        read.get(style) === profile && !read.get(shownOn) && read.get(colorScheme) !== 'dark',
      style: tw(PROFILE_UNCHECKED_BG[profile]),
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile && read.get(colorScheme) === 'dark' && !read.get(shownOn),
      style: tw(PROFILE_UNCHECKED_DARK_BG[profile]),
    });
    const uncheckedBorder = PROFILE_UNCHECKED_BORDER[profile];
    if (typeof uncheckedBorder === 'string') {
      def.rule({
        when: (read) =>
          read.get(style) === profile && !read.get(shownOn) && !read.get(shownInvalid),
        style: tw(uncheckedBorder),
      });
    }
    def.rule({
      when: (read) => read.get(style) === profile && read.get(shownOn),
      style: tw('bg-primary'),
    });
    if (PROFILE_CHECKED_BORDER[profile]) {
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(shownOn) &&
          !read.get(state.focusVisible) &&
          !read.get(shownInvalid),
        style: tw('border-primary'),
      });
    }
    // Disabled affordance is the shared component-level treatment carried by
    // the retained baseline; the modern recipes state no disabled tokens.
    def.rule({
      when: (read) => read.get(style) === profile && read.get(state.disabled),
      style: tw('cursor-not-allowed opacity-50'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile && read.get(state.focusVisible) && !read.get(shownInvalid),
      style: tw(PROFILE_FOCUS[profile]),
    });
    if (invalid.kind === 'some' && profile !== 'new-york-v4') {
      def.rule({
        when: (read) => read.get(style) === profile && read.get(shownInvalid),
        style: tw('border-destructive ring-destructive/20 ' + PROFILE_INVALID_RING[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(shownInvalid) && read.get(colorScheme) === 'dark',
        style: tw('border-destructive/50 ring-destructive/40'),
      });
    }
  }
  // The retained New York baseline alone suppresses pointer events while
  // disabled; other profiles keep the recipe surface without it.
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4' && read.get(state.disabled),
    style: tw('pointer-events-none'),
  });
  // Retained gaps: upstream group-has-[:focus-visible]/field-label ring/border
  // clears inside a wrapping FieldLabel composition have no Proto host-ancestor
  // selector; the wrapped-label ring contract remains an acceptance gap.
  return style;
}
