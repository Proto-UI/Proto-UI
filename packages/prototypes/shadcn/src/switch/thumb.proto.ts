import { definePrototype, tw, type ActionContext, type Prototype } from '@proto.ui/core/authoring';
import { asSwitchThumb } from '@proto.ui/prototypes-base/switch/thumb/proto';
import { SWITCH_FAMILY } from '@proto.ui/prototypes-base/switch';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import { SHOWN_ON, SWITCH_VISUAL_04 } from './visual';
import type { ShadcnSwitchSize, ShadcnSwitchThumbExposes, ShadcnSwitchThumbProps } from './types';

// `.cn-switch-thumb` in the eight pinned style sheets. Flat profile-size keys
// keep the finite source vocabulary reachable to the public token extractor.
const THUMB_SIZE: Readonly<Record<`${ShadcnStyleId}-${'default' | 'sm'}`, string>> = {
  'new-york-v4-default': 'size-4',
  'new-york-v4-sm': 'size-3',
  'vega-default': 'size-4',
  'vega-sm': 'size-3',
  'nova-default': 'size-4',
  'nova-sm': 'size-3',
  'maia-default': 'size-4',
  'maia-sm': 'size-3',
  'lyra-default': 'size-4',
  'lyra-sm': 'size-3',
  'mira-default': 'size-3.5',
  'mira-sm': 'size-3',
  'luma-default': 'h-4 w-6',
  'luma-sm': 'h-3 w-4',
  'sera-default': 'size-3.5',
  'sera-sm': 'size-2.5',
  'rhea-default': 'size-4',
  'rhea-sm': 'size-3',
};
const THUMB_SURFACE: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'rounded-full',
  vega: 'rounded-full',
  nova: 'rounded-full',
  maia: 'rounded-full',
  lyra: 'rounded-full',
  mira: 'rounded-full',
  luma: 'rounded-full shadow-sm',
  // Sera's recipe has no corner radius; explicitly clear the retained baseline.
  sera: 'rounded-none',
  rhea: 'rounded-[var(--pui-radius-2xl)] shadow-sm',
};
const THUMB_CHECKED_TRANSLATE: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'translate-x-[calc(100%_-_2px)]',
  vega: 'translate-x-[calc(100%_-_2px)]',
  nova: 'translate-x-[calc(100%_-_2px)]',
  maia: 'translate-x-[calc(100%_-_2px)]',
  lyra: 'translate-x-[calc(100%_-_2px)]',
  mira: 'translate-x-[calc(100%_-_2px)]',
  luma: 'translate-x-[calc(100%_-_8px)]',
  sera: 'translate-x-[calc(100%_+_2px)]',
  rhea: 'translate-x-[calc(100%_-_4px)]',
};

/** Mirror each source endpoint from the RTL flex origin inside the track. */
const THUMB_CHECKED_TRANSLATE_RTL: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'translate-x-[calc(2px_-_100%)]',
  vega: 'translate-x-[calc(2px_-_100%)]',
  nova: 'translate-x-[calc(2px_-_100%)]',
  maia: 'translate-x-[calc(2px_-_100%)]',
  lyra: 'translate-x-[calc(2px_-_100%)]',
  mira: 'translate-x-[calc(2px_-_100%)]',
  luma: 'translate-x-[calc(8px_-_100%)]',
  sera: 'translate-x-[calc(-100%_-_2px)]',
  rhea: 'translate-x-[calc(4px_-_100%)]',
};

/*
 * P-SHADCN-SWITCH-THUMB-DIRECTIONAL-PREVIEW: the Base drag projects the inherited percentage through the exposed
 * number.range style channel; no value, input, geometry or event ownership.
 * Travel is each recipe's checked translate expression scaled by
 * var(--pui-percentage)/100. Sera starts at translate-x-0.25 (0.0625rem),
 * so its preview keeps that font-relative base and subtracts it from the
 * checked endpoint. Both drag edges stay continuous when the root font changes.
 */
const THUMB_DRAG_PREVIEW_LTR: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'translate-x-[calc((100%_-_2px)*var(--pui-percentage)/100)]',
  vega: 'translate-x-[calc((100%_-_2px)*var(--pui-percentage)/100)]',
  nova: 'translate-x-[calc((100%_-_2px)*var(--pui-percentage)/100)]',
  maia: 'translate-x-[calc((100%_-_2px)*var(--pui-percentage)/100)]',
  lyra: 'translate-x-[calc((100%_-_2px)*var(--pui-percentage)/100)]',
  mira: 'translate-x-[calc((100%_-_2px)*var(--pui-percentage)/100)]',
  luma: 'translate-x-[calc((100%_-_8px)*var(--pui-percentage)/100)]',
  sera: 'translate-x-[calc(0.0625rem_+_(100%_+_2px_-_0.0625rem)*var(--pui-percentage)/100)]',
  rhea: 'translate-x-[calc((100%_-_4px)*var(--pui-percentage)/100)]',
};

/** For explicit RTL the Root starts the Thumb at the opposite edge and travel reverses once. */
const THUMB_DRAG_PREVIEW_RTL: Readonly<Record<ShadcnStyleId, string>> = {
  'new-york-v4': 'translate-x-[calc((2px_-_100%)*var(--pui-percentage)/100)]',
  vega: 'translate-x-[calc((2px_-_100%)*var(--pui-percentage)/100)]',
  nova: 'translate-x-[calc((2px_-_100%)*var(--pui-percentage)/100)]',
  maia: 'translate-x-[calc((2px_-_100%)*var(--pui-percentage)/100)]',
  lyra: 'translate-x-[calc((2px_-_100%)*var(--pui-percentage)/100)]',
  mira: 'translate-x-[calc((2px_-_100%)*var(--pui-percentage)/100)]',
  luma: 'translate-x-[calc((8px_-_100%)*var(--pui-percentage)/100)]',
  sera: 'translate-x-[calc(-0.0625rem_-_(100%_+_2px_-_0.0625rem)*var(--pui-percentage)/100)]',
  rhea: 'translate-x-[calc((4px_-_100%)*var(--pui-percentage)/100)]',
};

/** Structural view of the actual Switch-domain Root parts, without role generics. */
type RootPartList = {
  readonly length: number;
  at(index: number): { id(): string };
};

const switchThumb = definePrototype({
  name: 'shadcn-switch-thumb',
  setup(def) {
    // P-SHADCN-SWITCH-THUMB-BASE-INHERITANCE: exactly one borrowed Base indicator.
    const { checked, percentage, draggable, dragging, direction } = asSwitchThumb();
    // P-SHADCN-SWITCH-THUMB-VISUAL-SIZE: Context invalidates, but only this
    // Thumb's actual Switch-domain Root decides style and size. No second
    // style selector or value owner is added.
    const visual = def.context.consumeOptional(SWITCH_VISUAL_04);
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const colorScheme = def.meta.preference('preference.colorScheme');
    const size = def.state.define<ShadcnSwitchSize>('switchVisualSize', {
      initialize: () => 'default',
    });
    const style = def.state.define<ShadcnStyleId>('switchVisualStyle', {
      initialize: () => 'new-york-v4',
    });
    const mounted = def.state.define<boolean>('switchVisualMounted', { initialize: () => false });
    const rootAvailable = def.state.define<boolean>('switchVisualRootAvailable', {
      initialize: () => false,
    });

    const syncParts = (run: ActionContext, parts: RootPartList) => {
      const count = parts.length;
      run.set(rootAvailable, count === 1);
      if (count === 0) {
        run.set(size, 'default');
        run.set(style, 'new-york-v4');
        return;
      }
      // Only the Root that owns this Thumb in the anatomy domain may supply
      // paint: an outer Shadcn Root's context (or an intervening Base Root)
      // never matches this Thumb's actual Root part id.
      const rootId = parts.at(0).id();
      const consumed = run.get(visual);
      if (consumed.kind === 'some' && rootId !== '' && consumed.value.rootId === rootId) {
        run.set(size, consumed.value.size);
        run.set(style, consumed.value.style);
        return;
      }
      run.set(size, 'default');
      run.set(style, 'new-york-v4');
    };
    const syncCurrentRoot = def.action('syncCurrentRoot', (run) => {
      if (run.get(mounted) && run.get(rootAvailable))
        syncParts(run, run.anatomy.order.partsOf(SWITCH_FAMILY, 'root'));
    });

    def.anatomy.subscribeParts(SWITCH_FAMILY, 'root', (run, parts) => {
      // Structural revocation supplies [] without weakening strict author queries.
      if (run.get(mounted)) syncParts(run, parts);
    });
    def.observe(visual, syncCurrentRoot);
    def.lifecycle.onMounted(
      def.action('mountSwitchThumb', (run) => {
        run.set(mounted, true);
        syncParts(run, run.anatomy.order.partsOf(SWITCH_FAMILY, 'root'));
      })
    );
    def.lifecycle.onUpdated(syncCurrentRoot);
    def.lifecycle.onUnmounted(
      def.action('unmountSwitchThumb', (run) => {
        run.set(mounted, false);
        run.set(rootAvailable, false);
        run.set(size, 'default');
        run.set(style, 'new-york-v4');
      })
    );

    def.rule({
      when: () => true,
      style: tw(
        'pointer-events-none block bg-background ring-0 ring-offset-0 transition-transform duration-150 ease-in-out'
      ),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({ when: (read) => read.get(style) === profile, style: tw(THUMB_SURFACE[profile]) });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(size) === 'default',
        style: tw(THUMB_SIZE[`${profile}-default`]),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(size) === 'sm',
        style: tw(THUMB_SIZE[`${profile}-sm`]),
      });
      def.rule({
        // Ordinary endpoints use the same direction and insets as drag preview.
        when: (read) =>
          read.get(style) === profile &&
          !read.get(checked) &&
          !read.get(draggable) &&
          read.get(direction) === 'ltr',
        style: tw(profile === 'sera' ? 'translate-x-0.25' : 'translate-x-0'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          !read.get(checked) &&
          !read.get(draggable) &&
          read.get(direction) === 'rtl',
        style: tw(profile === 'sera' ? 'translate-x-[-0.0625rem]' : 'translate-x-0'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(checked) &&
          !read.get(draggable) &&
          read.get(direction) === 'ltr',
        style: tw(THUMB_CHECKED_TRANSLATE[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(checked) &&
          !read.get(draggable) &&
          read.get(direction) === 'rtl',
        style: tw(THUMB_CHECKED_TRANSLATE_RTL[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(draggable) && read.get(direction) === 'ltr',
        style: tw(THUMB_DRAG_PREVIEW_LTR[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(draggable) && read.get(direction) === 'rtl',
        style: tw(THUMB_DRAG_PREVIEW_RTL[profile]),
      });
    }
    // Direct manipulation follows its owner without a trailing CSS animation.
    // Withdrawal restores the source transition for settled value changes.
    def.rule({ when: (read) => read.get(dragging), style: tw('transition-none') });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      if (profile !== 'luma' && profile !== 'rhea') continue;
      def.rule({
        when: (read) => read.get(style) === profile && read.get(colorScheme) !== 'dark',
        style: tw('bg-clip-padding'),
      });
    }
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark' && read.get(percentage) < SHOWN_ON,
      style: tw('bg-foreground'),
    });
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark' && read.get(percentage) >= SHOWN_ON,
      style: tw('bg-primary-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnSwitchThumbProps, ShadcnSwitchThumbExposes>;

export default switchThumb;
